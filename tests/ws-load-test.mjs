import WebSocket from '../server/node_modules/ws/index.js';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3001';
const WS_URL = BASE_URL.replace(/^http/, 'ws');
const CLIENT_COUNT = Number(process.env.CLIENTS || 50);
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345';

async function main() {
  console.log(`Connecting ${CLIENT_COUNT} concurrent WebSocket clients to ${WS_URL}/ws?matchId=demo ...`);

  const health = await fetch(`${BASE_URL}/api/health`).then((r) => r.json());
  console.log('Health:', health);

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  const loginBody = await loginRes.json();
  if (!loginRes.ok) {
    throw new Error(`Admin login failed (${loginRes.status}): ${JSON.stringify(loginBody)}`);
  }
  const adminToken = loginBody.token;

  const ballsRes = await fetch(`${BASE_URL}/api/matches/demo/balls?since=0`).then((r) => r.json());
  const startSeq = ballsRes.lastSeq || 0;
  const targetSeq = startSeq + 1;

  const receivedAt = new Map();
  const sockets = [];

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${startSeq}`);
        sockets.push(ws);
        const timer = setTimeout(() => reject(new Error(`Client ${idx} connect timeout`)), 5000);
        ws.on('open', () => {
          clearTimeout(timer);
          resolve();
        });
        ws.on('message', (data) => {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'ball' && msg.seq === targetSeq && !receivedAt.has(idx)) {
            receivedAt.set(idx, performance.now());
          }
        });
        ws.on('error', reject);
      });
    })
  );

  console.log(`All ${CLIENT_COUNT} clients connected. Triggering delivery seq #${targetSeq}...`);
  const triggerAt = performance.now();

  const simRes = await fetch(`${BASE_URL}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ runs: 4 }),
  });
  const simBody = await simRes.json();
  if (!simRes.ok) {
    throw new Error(`Simulate failed: ${JSON.stringify(simBody)}`);
  }

  // Wait up to 2s for all clients to receive targetSeq
  const deadline = performance.now() + 2000;
  while (receivedAt.size < CLIENT_COUNT && performance.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }

  for (const ws of sockets) ws.close();

  const latencies = Array.from(receivedAt.values())
    .map((t) => t - triggerAt)
    .sort((a, b) => a - b);

  const missing = CLIENT_COUNT - latencies.length;
  const max = latencies[latencies.length - 1] ?? Infinity;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? Infinity;
  const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? Infinity;

  console.log({
    clients: CLIENT_COUNT,
    received: latencies.length,
    missing,
    minMs: Number((latencies[0] ?? 0).toFixed(2)),
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    maxMs: Number(max.toFixed(2)),
    passUnder1s: missing === 0 && max < 1000,
  });

  if (missing > 0 || max >= 1000) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
