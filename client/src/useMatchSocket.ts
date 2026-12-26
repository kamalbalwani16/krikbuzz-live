import { useEffect, useRef, useState } from 'react';
import type {
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchScorecard,
  WicketEvent,
} from './types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface UseMatchSocketOptions {
  matchId: string;
  initialSeq: number;
  onBall: (ball: Ball) => void;
  onScorecard: (scorecard: MatchScorecard, viewers?: number) => void;
  onCommentary: (seq: number, commentary: string, source: string) => void;
  onChat: (message: ChatMessage) => void;
  onLeaderboard: (entries: LeaderboardEntry[]) => void;
  onPredictionScored: (event: {
    userId: string;
    innings: number;
    over: number;
    actualRuns: number;
    actualBucket: string;
    points: number;
  }) => void;
  onInningsSummary: (summary: InningsSummary) => void;
  onWicket: (event: WicketEvent) => void;
}

export function useMatchSocket(opts: UseMatchSocketOptions): {
  status: ConnectionState;
  lastSeq: number;
  replayedCount: number;
} {
  const [status, setStatus] = useState<ConnectionState>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
  );
  const [lastSeq, setLastSeq] = useState(opts.initialSeq);
  const [replayedCount, setReplayedCount] = useState(0);

  const lastSeqRef = useRef(opts.initialSeq);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (opts.initialSeq > lastSeqRef.current) {
      lastSeqRef.current = opts.initialSeq;
      setLastSeq(opts.initialSeq);
    }
  }, [opts.initialSeq]);

  useEffect(() => {
    let closedByUser = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    // Reset sequence tracker when switching matches
    lastSeqRef.current = opts.initialSeq;
    setLastSeq(opts.initialSeq);
    setReplayedCount(0);

    const buildWsUrl = (since: number) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
        opts.matchId
      )}&since=${since}`;
    };

    const connect = () => {
      if (closedByUser) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      ws = new WebSocket(buildWsUrl(lastSeqRef.current));

      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string);
          switch (msg.type) {
            case 'connected':
              if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
                lastSeqRef.current = msg.lastSeq;
                setLastSeq(msg.lastSeq);
              }
              break;
            case 'ball': {
              const ball = msg as Ball & { type: 'ball' };
              if (ball.seq > lastSeqRef.current) {
                lastSeqRef.current = ball.seq;
                setLastSeq(ball.seq);
              }
              if (attempt > 0) setReplayedCount((c) => c + 1);
              optsRef.current.onBall(ball);
              break;
            }
            case 'scoreboard':
              optsRef.current.onScorecard(msg.scorecard as MatchScorecard, msg.viewers);
              break;
            case 'commentary':
              optsRef.current.onCommentary(msg.seq, msg.commentary, msg.source);
              break;
            case 'chat':
              optsRef.current.onChat(msg.message as ChatMessage);
              break;
            case 'leaderboard':
              optsRef.current.onLeaderboard(msg.leaderboard as LeaderboardEntry[]);
              break;
            case 'prediction_scored':
              optsRef.current.onPredictionScored(msg);
              break;
            case 'innings_summary':
              optsRef.current.onInningsSummary(msg.summary as InningsSummary);
              break;
            case 'wicket':
              optsRef.current.onWicket(msg as WicketEvent);
              break;
            default:
              break;
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        if (!navigator.onLine) {
          setStatus('offline');
          return;
        }
        attempt += 1;
        setStatus('reconnecting');
        const delay = Math.min(8000, 500 * Math.pow(1.6, attempt));
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      attempt = 0;
      connect();
    };
    const handleOffline = () => {
      setStatus('offline');
      ws?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      closedByUser = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [opts.matchId]);

  return { status, lastSeq, replayedCount };
}
