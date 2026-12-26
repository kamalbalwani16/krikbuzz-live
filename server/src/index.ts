import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from './app.js';
import { hashPassword } from './auth.js';
import { config } from './config.js';
import { createDatabase } from './db/index.js';
import { MatchService } from './service/matchService.js';
import { MatchWebSocketHub } from './ws/hub.js';

async function seedAdmin(db: ReturnType<typeof createDatabase>): Promise<void> {
  const existing = await db.findUserByEmail(config.adminEmail);
  if (!existing) {
    await db.createUser({
      id: crypto.randomUUID(),
      email: config.adminEmail,
      name: config.adminName,
      role: 'admin',
      passwordHash: hashPassword(config.adminPassword),
    });
    console.log(`[auth] seeded admin user: ${config.adminEmail}`);
  }
}

async function main(): Promise<void> {
  const db = createDatabase();
  await db.init();
  console.log(`[db] initialized (${db.driver})`);

  await seedAdmin(db);

  const server = http.createServer();
  const hub = new MatchWebSocketHub(server, db);
  const matchService = new MatchService(db, hub);
  await matchService.seedDefaults();

  const app = createApp({ db, matchService, hub });
  server.on('request', app);

  const host = process.env.HOST || '0.0.0.0';
  server.listen(config.port, host, () => {
    console.log(`[server] Krikbuzz Live listening on http://${host}:${config.port}`);
    matchService.startSimulator();
  });

  const shutdown = async (signal: string) => {
    console.log(`\n[server] received ${signal}, shutting down gracefully...`);
    matchService.stopSimulator();
    await hub.close();
    server.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] fatal startup error:', err);
  process.exit(1);
});
