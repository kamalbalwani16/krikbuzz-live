import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Database } from '../db/index.js';
import type { BallRecord } from '../types.js';

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  lastSentSeq: number;
  replayBuffer: BallRecord[];
  isAlive: boolean;
}

/**
 * High-performance native WebSocket fan-out hub at `/ws?matchId=<id>&since=<seq>`.
 *
 * Replay guarantee (M3):
 *  1. Client connects with `since=<lastSeq>`.
 *  2. Session starts in `replaying = true` and buffers any live balls arriving during DB read.
 *  3. Missed balls (`seq > since`) are read from DB in ASC order and sent first.
 *  4. Buffered live balls with `seq > lastSentSeq` are flushed in ASC order.
 *  5. Session switches to `replaying = false`; future live balls broadcast directly with
 *     single JSON serialization per ball (easily fans out to 50–10,000 clients in milliseconds).
 */
export class MatchWebSocketHub {
  private wss: WebSocketServer;
  private db: Database;
  private rooms = new Map<string, Set<ClientSession>>();
  private pingTimer: NodeJS.Timeout | null = null;

  constructor(server: HttpServer, db: Database) {
    this.db = db;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

    server.on('upgrade', (req, socket, head) => {
      try {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        if (url.pathname !== '/ws') {
          socket.destroy();
          return;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.handleConnection(ws, req, url).catch(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.close(1011, 'Internal server error');
            }
          });
        });
      } catch {
        socket.destroy();
      }
    });

    this.pingTimer = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const session of room) {
          if (!session.isAlive) {
            room.delete(session);
            session.ws.terminate();
            continue;
          }
          session.isAlive = false;
          if (session.ws.readyState === WebSocket.OPEN) {
            session.ws.ping();
          }
        }
      }
    }, 30_000);
    this.pingTimer.unref();
  }

  private getRoom(matchId: string): Set<ClientSession> {
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set<ClientSession>();
      this.rooms.set(matchId, room);
    }
    return room;
  }

  private async handleConnection(ws: WebSocket, _req: IncomingMessage, url: URL): Promise<void> {
    const matchId = (url.searchParams.get('matchId') || '').trim();
    if (!matchId) {
      ws.close(1008, 'matchId query parameter is required');
      return;
    }

    const match = await this.db.getMatch(matchId);
    if (!match) {
      ws.close(1008, `Match '${matchId}' not found`);
      return;
    }

    const sinceRaw = url.searchParams.get('since');
    const hasSince = sinceRaw !== null && sinceRaw !== '';
    const parsedSince = hasSince ? Number(sinceRaw) : match.lastSeq;
    const sinceSeq = Number.isFinite(parsedSince) && parsedSince >= 0 ? Math.floor(parsedSince) : 0;

    const session: ClientSession = {
      ws,
      matchId,
      replaying: true,
      lastSentSeq: sinceSeq,
      replayBuffer: [],
      isAlive: true,
    };

    const room = this.getRoom(matchId);
    room.add(session);

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const text = data.toString();
        const msg = JSON.parse(text) as { type?: string };
        if (msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    ws.on('close', () => {
      room.delete(session);
      if (room.size === 0) {
        this.rooms.delete(matchId);
      }
    });

    ws.on('error', () => {
      room.delete(session);
      if (room.size === 0) {
        this.rooms.delete(matchId);
      }
    });

    // Step 1: Replay all missed deliveries from DB in strict ascending seq order.
    if (hasSince) {
      let cursor = sinceSeq;
      while (ws.readyState === WebSocket.OPEN) {
        const batch = await this.db.getBallsSince(matchId, cursor, 200);
        if (batch.length === 0) break;
        for (const ball of batch) {
          if (ball.seq > session.lastSentSeq && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ball', ...ball }));
            session.lastSentSeq = ball.seq;
          }
          cursor = ball.seq;
        }
        if (batch.length < 200) break;
      }
    }

    // Step 2: Flush any live balls buffered while replaying from DB (strictly deduplicated & ordered).
    const buffered = session.replayBuffer
      .filter((b) => b.seq > session.lastSentSeq)
      .sort((a, b) => a.seq - b.seq);
    session.replayBuffer = [];
    for (const ball of buffered) {
      if (ball.seq > session.lastSentSeq && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ball', ...ball }));
        session.lastSentSeq = ball.seq;
      }
    }

    // Step 3: Transition to live streaming.
    session.replaying = false;

    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'connected',
          matchId,
          since: sinceSeq,
          lastSeq: Math.max(session.lastSentSeq, match.lastSeq),
          viewers: room.size,
        })
      );
    }
  }

  broadcastBall(matchId: string, ball: BallRecord): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    // Serialize ONCE and fan out to every live client
    const payload = JSON.stringify({ type: 'ball', ...ball });
    for (const session of room) {
      if (session.ws.readyState !== WebSocket.OPEN) {
        room.delete(session);
        continue;
      }
      if (session.replaying) {
        session.replayBuffer.push(ball);
        continue;
      }
      if (ball.seq > session.lastSentSeq) {
        session.ws.send(payload);
        session.lastSentSeq = ball.seq;
      }
    }
  }

  broadcastEvent(matchId: string, event: Record<string, unknown>): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const payload = JSON.stringify(event);
    for (const session of room) {
      if (session.ws.readyState !== WebSocket.OPEN) {
        room.delete(session);
        continue;
      }
      session.ws.send(payload);
    }
  }

  getViewerCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  getTotalConnections(): number {
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  async close(): Promise<void> {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const room of this.rooms.values()) {
      for (const session of room) {
        session.ws.close(1001, 'Server shutting down');
      }
    }
    this.rooms.clear();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}
