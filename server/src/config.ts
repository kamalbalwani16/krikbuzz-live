import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export const config = {
  port: Number(process.env.PORT || 3001),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-production-9f8e7d6c5b',
  tokenTtlSeconds: Number(process.env.TOKEN_TTL_SECONDS || 60 * 60 * 24 * 7), // 7 days

  sqlitePath: process.env.SQLITE_PATH || path.resolve(__dirname, '../../data/krikbuzz.db'),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),

  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@12345',
  adminName: process.env.ADMIN_NAME || 'Match Admin',

  simEnabled: (process.env.SIM_ENABLED ?? 'true').toLowerCase() !== 'false',
  simIntervalMs: Math.max(500, Math.min(3000, Number(process.env.SIM_INTERVAL_MS || 2500))),
  demoOvers: Math.max(2, Math.min(20, Number(process.env.DEMO_OVERS || 5))),

  llmProvider: (process.env.LLM_PROVIDER || 'auto').toLowerCase(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
  openRouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
  openRouterModel: process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-001',
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS || 5000),

  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
