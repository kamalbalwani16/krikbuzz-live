import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../app.js';
import { hashPassword } from '../auth.js';
import { createDatabase } from '../db/index.js';
import { MatchService } from '../service/matchService.js';
import { MatchWebSocketHub } from '../ws/hub.js';

let server: http.Server;
let baseUrl = '';
let wsBaseUrl = '';
let db: ReturnType<typeof createDatabase>;
let hub: MatchWebSocketHub;
let matchService: MatchService;
let fanToken = '';
let adminToken = '';

before(async () => {
  db = createDatabase({ sqlitePath: ':memory:', databaseUrl: '' });
  await db.init();
  await db.createUser({
    id: crypto.randomUUID(),
    email: 'admin@test.local',
    name: 'Admin User',
    role: 'admin',
    passwordHash: hashPassword('AdminPass123'),
  });

  server = http.createServer();
  hub = new MatchWebSocketHub(server, db);
  matchService = new MatchService(db, hub);
  await matchService.seedDefaults();

  const app = createApp({ db, matchService, hub });
  server.on('request', app);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
});

after(async () => {
  matchService.stopSimulator();
  await hub.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});

async function apiJson(path: string, init?: RequestInit) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const body = (await res.json()) as Record<string, any>;
  return { status: res.status, body };
}

describe('required API & WebSocket contract', () => {
  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await apiJson('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });

  it('signup always enforces fan role & login returns bearer token', async () => {
    const signup = await apiJson('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: 'fan1@test.local',
        password: 'Password123',
        name: 'Fan One',
        role: 'admin', // attempted privilege escalation must be ignored!
      }),
    });
    assert.equal(signup.status, 201);
    assert.ok(typeof signup.body.token === 'string');
    assert.equal(signup.body.user.role, 'fan');
    fanToken = signup.body.token;

    const adminLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@test.local', password: 'AdminPass123' }),
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.user.role, 'admin');
    adminToken = adminLogin.body.token;
  });

  it('POST /api/matches/:id/simulate enforces admin role (401/403/200)', async () => {
    const noAuth = await apiJson('/api/matches/demo/simulate', { method: 'POST', body: '{}' });
    assert.equal(noAuth.status, 401);

    const fanTry = await apiJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: '{}',
    });
    assert.equal(fanTry.status, 403);

    const adminTry = await apiJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ runs: 4 }),
    });
    assert.equal(adminTry.status, 200);
    assert.equal(adminTry.body.ball.runsOffBat, 4);
  });

  it('GET /api/matches and GET /api/matches/:id/balls?since=<seq> work in order', async () => {
    const list = await apiJson('/api/matches');
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.body.matches));
    assert.ok(list.body.matches.some((m: any) => m.matchId === 'demo'));

    const allBalls = await apiJson('/api/matches/demo/balls?since=0');
    assert.equal(allBalls.status, 200);
    assert.ok(allBalls.body.balls.length >= 5);

    const since2 = await apiJson('/api/matches/demo/balls?since=2');
    assert.equal(since2.status, 200);
    assert.ok(since2.body.balls.every((b: any) => b.seq > 2));
    for (let i = 1; i < since2.body.balls.length; i++) {
      assert.ok(since2.body.balls[i].seq > since2.body.balls[i - 1].seq);
    }
  });

  it('WebSocket /ws?matchId=demo&since=<seq> replays missed balls in order before live ones', async () => {
    const current = await apiJson('/api/matches/demo/balls?since=0');
    const lastSeq = current.body.lastSeq as number;
    const replayFrom = Math.max(0, lastSeq - 3);

    const receivedSeqs: number[] = [];
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=${replayFrom}`);

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('WS timeout')), 4000);
      ws.on('message', (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ball') {
          receivedSeqs.push(msg.seq);
          if (receivedSeqs.length === lastSeq - replayFrom) {
            clearTimeout(timeout);
            resolve();
          }
        }
      });
      ws.on('error', reject);
    });

    // Verify exact missed balls received in order
    assert.deepEqual(
      receivedSeqs,
      Array.from({ length: lastSeq - replayFrom }, (_, i) => replayFrom + i + 1)
    );

    // Trigger a live ball and ensure it arrives in < 1000ms
    const t0 = Date.now();
    const livePromise = new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Live ball timeout')), 1500);
      ws.on('message', (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ball' && msg.seq === lastSeq + 1) {
          clearTimeout(timer);
          resolve(msg.seq);
        }
      });
    });

    await apiJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ runs: 6 }),
    });

    const liveSeq = await livePromise;
    assert.equal(liveSeq, lastSeq + 1);
    assert.ok(Date.now() - t0 < 1000, 'Ball fan-out must be < 1 second');
    ws.close();
  });

  it('predictions enforce locking, no duplicates, scoring, and leaderboard', async () => {
    // Over 1 is already started -> must return 409 locked
    const locked = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(locked.status, 409);

    // Over 2 has not started -> accepted
    const ok = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }),
    });
    assert.equal(ok.status, 201);

    // Duplicate prediction for same over -> 409
    const dup = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }),
    });
    assert.equal(dup.status, 409);

    // Leaderboard endpoint responds with fan present
    const lb = await apiJson('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.ok(lb.body.leaderboard.some((e: any) => e.name === 'Fan One'));
  });

  it('fan chat blocks abuse (422) and enforces rate limit (5 msgs / 10s -> 429)', async () => {
    // Abusive message -> 422
    const blocked = await apiJson('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'you are a fucking idiot' }),
    });
    assert.equal(blocked.status, 422);

    // Fresh user for exact rate limit test
    const signup2 = await apiJson('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: 'spammer@test.local', password: 'Password123', name: 'Chat Fan' }),
    });
    const token2 = signup2.body.token as string;

    for (let i = 1; i <= 5; i++) {
      const ok = await apiJson('/api/matches/demo/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token2}` },
        body: JSON.stringify({ text: `Great shot number ${i}!` }),
      });
      assert.equal(ok.status, 201);
    }

    const rateLimited = await apiJson('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token2}` },
      body: JSON.stringify({ text: 'Message six should be rate limited!' }),
    });
    assert.equal(rateLimited.status, 429);
  });

  it('POST /api/matches/:id/ask answers match stats and refuses unsupported queries', async () => {
    const stat = await apiJson('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(stat.status, 200);
    assert.equal(typeof stat.body.answer, 'string');
    assert.equal(stat.body.refused, false);

    const refusal = await apiJson('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the weather forecast?' }),
    });
    assert.equal(refusal.status, 200);
    assert.equal(refusal.body.refused, true);
  });
});
