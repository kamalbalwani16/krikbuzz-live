import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { askTheMatch } from './ai/ask.js';
import { getActiveLlmProvider } from './ai/llm.js';
import { moderateChatMessage } from './ai/moderation.js';
import { hashPassword, optionalAuth, requireAdmin, requireAuth, signToken, verifyPassword } from './auth.js';
import { config } from './config.js';
import { isOverLocked, isValidBucket } from './cricket/predictions.js';
import type { Database } from './db/index.js';
import type { MatchService } from './service/matchService.js';
import type { MatchWebSocketHub } from './ws/hub.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();
  private maxRequests: number;
  private windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const timestamps = (this.hits.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(1000, this.windowMs - (now - oldest));
      this.hits.set(key, timestamps);
      return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
    }

    timestamps.push(now);
    this.hits.set(key, timestamps);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

const signupSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(160),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  name: z.string().trim().min(1, 'Name is required').max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(50),
  bucket: z.string(),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(400, 'Message too long (max 400 chars)'),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Please enter a question').max(300, 'Question too long'),
});

const simulateSchema = z
  .object({
    count: z.number().int().min(1).max(30).optional(),
    runs: z.number().int().min(0).max(6).optional(),
    extraType: z.enum(['none', 'wide', 'noball', 'bye', 'legbye']).optional(),
    isWicket: z.boolean().optional(),
    wicketType: z.enum(['bowled', 'caught', 'lbw', 'runout', 'stumped']).nullable().optional(),
  })
  .optional();

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string })?.code;
  return code === '23505' || /UNIQUE constraint/i.test(msg);
}

export function createApp(params: {
  db: Database;
  matchService: MatchService;
  hub: MatchWebSocketHub;
}): express.Express {
  const { db, matchService, hub } = params;
  const app = express();
  const chatLimiter = new SlidingWindowRateLimiter(5, 10_000); // 5 msgs per 10 seconds

  app.use(express.json({ limit: '256kb' }));
  app.use(
    cors({
      origin: config.corsOrigins.length > 0 ? config.corsOrigins : true,
      credentials: true,
    })
  );

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ── Health Contract ────────────────────────────────────────────────
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      db: db.driver,
      llm: getActiveLlmProvider(),
      wsConnections: hub.getTotalConnections(),
      simulatorPaused: matchService.isSimulatorPaused(),
      timestamp: new Date().toISOString(),
    });
  });

  // ── Auth Routes (M1) ───────────────────────────────────────────────
  app.post('/api/auth/signup', async (req, res, next) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup payload' });
        return;
      }

      const email = parsed.data.email.toLowerCase();
      const existing = await db.findUserByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists' });
        return;
      }

      // Server always enforces 'fan' role on public signup (ignores any client-sent role)
      const userRecord = await db.createUser({
        id: crypto.randomUUID(),
        email,
        name: parsed.data.name,
        role: 'fan',
        passwordHash: hashPassword(parsed.data.password),
      });

      const user = {
        id: userRecord.id,
        email: userRecord.email,
        name: userRecord.name,
        role: userRecord.role,
      };
      const token = signToken(user);
      res.status(201).json({ token, user });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'An account with this email already exists' });
        return;
      }
      next(err);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login payload' });
        return;
      }

      const userRecord = await db.findUserByEmail(parsed.data.email.toLowerCase());
      if (!userRecord || !verifyPassword(parsed.data.password, userRecord.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const user = {
        id: userRecord.id,
        email: userRecord.email,
        name: userRecord.name,
        role: userRecord.role,
      };
      const token = signToken(user);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ── Match & Ball Feed Routes (M2) ──────────────────────────────────
  app.get('/api/matches', async (_req, res, next) => {
    try {
      const matches = await matchService.listScorecards();
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id', async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const data = await matchService.getScorecard(id);
      if (!data) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }
      const summaries = await db.getInningsSummaries(id, data.match.currentCycle);
      res.json({
        match: data.scorecard,
        viewers: hub.getViewerCount(id),
        summaries,
        recentBalls: data.cycleBalls.slice(-30).reverse(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/balls', async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const match = await db.getMatch(id);
      if (!match) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }

      const sinceRaw = req.query.since;
      const since =
        sinceRaw !== undefined && Number.isFinite(Number(sinceRaw)) && Number(sinceRaw) >= 0
          ? Math.floor(Number(sinceRaw))
          : 0;
      const balls = await db.getBallsSince(id, since, 500);
      res.json({ balls, lastSeq: match.lastSeq });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches/:id/summaries', async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const match = await db.getMatch(id);
      if (!match) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }
      const summaries = await db.getInningsSummaries(id, match.currentCycle);
      res.json({ summaries });
    } catch (err) {
      next(err);
    }
  });

  // ── Predictions & Leaderboard Routes (M4) ──────────────────────────
  app.get('/api/matches/:id/predictions/me', requireAuth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const match = await db.getMatch(id);
      if (!match) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }
      const predictions = await db.getUserPredictions(id, req.user!.id, match.currentCycle);
      res.json({ predictions });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/predictions', requireAuth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const parsed = predictionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid prediction payload' });
        return;
      }
      if (!isValidBucket(parsed.data.bucket)) {
        res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", or "11+"' });
        return;
      }

      const data = await matchService.getScorecard(id);
      if (!data) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }

      const { innings, over } = parsed.data;
      const innCard = data.scorecard.innings.find((i) => i.innings === innings);
      const overStarted = Boolean(innCard?.overStarted[over]);

      const lockCheck = isOverLocked({
        innings,
        over,
        currentInnings: data.scorecard.currentInnings,
        overStarted,
        totalOvers: data.match.totalOvers,
        matchStatus: data.scorecard.status,
      });
      if (lockCheck.locked) {
        res.status(409).json({ error: lockCheck.reason || 'Prediction window is locked' });
        return;
      }

      const prediction = await db.createPrediction({
        id: crypto.randomUUID(),
        matchId: id,
        cycle: data.match.currentCycle,
        userId: req.user!.id,
        userName: req.user!.name,
        innings,
        over,
        bucket: parsed.data.bucket,
      });

      const leaderboard = await db.getLeaderboard(id);
      hub.broadcastEvent(id, { type: 'leaderboard', matchId: id, leaderboard });

      res.status(201).json({ prediction });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'You have already submitted a prediction for this over' });
        return;
      }
      next(err);
    }
  });

  app.get('/api/matches/:id/leaderboard', async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const match = await db.getMatch(id);
      if (!match) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }
      const leaderboard = await db.getLeaderboard(id);
      res.json({ leaderboard });
    } catch (err) {
      next(err);
    }
  });

  // ── Fan Chat Routes (M5: Rate Limit 5/10s + AI Moderation 422) ─────
  app.get('/api/matches/:id/chat', async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const match = await db.getMatch(id);
      if (!match) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }
      const messages = await db.getRecentChat(id, 50);
      res.json({ messages });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/chat', requireAuth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const match = await db.getMatch(id);
      if (!match) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }

      const parsed = chatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat message' });
        return;
      }

      // 1. Rate limit: 5 messages per 10 seconds per user per match
      const rateKey = `${req.user!.id}:${id}`;
      const limitCheck = chatLimiter.check(rateKey);
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSeconds));
        res.status(429).json({
          error: 'Rate limit exceeded: max 5 messages per 10 seconds',
          retryAfterSeconds: limitCheck.retryAfterSeconds,
        });
        return;
      }

      // 2. AI + rule-based moderation (blocks abuse with HTTP 422)
      const moderation = await moderateChatMessage(parsed.data.text);
      if (!moderation.allowed) {
        res.status(422).json({
          error: moderation.reason || 'Message blocked by moderation',
          flagged: true,
          source: moderation.source,
        });
        return;
      }

      // 3. Persist & broadcast in realtime
      const message = {
        id: matchService.createChatId(),
        matchId: id,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
        text: parsed.data.text,
        createdAt: new Date().toISOString(),
      };
      await db.insertChatMessage(message);
      hub.broadcastEvent(id, { type: 'chat', matchId: id, message });

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  // ── Ask the Match AI Route (M6b) ───────────────────────────────────
  app.post('/api/matches/:id/ask', optionalAuth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const parsed = askSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question' });
        return;
      }

      const data = await matchService.getScorecard(id);
      if (!data) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }
      const summaries = await db.getInningsSummaries(id, data.match.currentCycle);

      const result = await askTheMatch({
        question: parsed.data.question,
        scorecard: data.scorecard,
        cycleBalls: data.cycleBalls,
        summaries,
      });

      res.json({
        answer: result.answer,
        source: result.source,
        refused: result.refused,
      });
    } catch (err) {
      next(err);
    }
  });

  // ── Admin Simulation Routes (M1 role enforcement) ──────────────────
  app.post('/api/matches/:id/simulate', requireAdmin, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const match = await db.getMatch(id);
      if (!match) {
        res.status(404).json({ error: `Match '${id}' not found` });
        return;
      }

      const parsed = simulateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid simulation override payload' });
        return;
      }

      const override = parsed.data ?? {};
      const count = override.count ?? 1;
      const delivered = [];
      let latestScorecard = null;
      for (let i = 0; i < count; i++) {
        const result = await matchService.simulateBall(id, count === 1 ? override : undefined);
        delivered.push(result.ball);
        latestScorecard = result.scorecard;
      }

      res.status(200).json({
        ball: delivered[delivered.length - 1],
        balls: delivered,
        scorecard: latestScorecard,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/simulator', requireAdmin, (req, res) => {
    const paused = Boolean(req.body?.paused);
    matchService.setSimulatorPaused(paused);
    res.json({ paused: matchService.isSimulatorPaused() });
  });

  // ── Push Subscription Hook (Bonus) ─────────────────────────────────
  app.post('/api/push/subscribe', optionalAuth, async (req, res, next) => {
    try {
      const sub = req.body?.subscription;
      if (!sub || typeof sub.endpoint !== 'string') {
        res.status(400).json({ error: 'Valid push subscription object required' });
        return;
      }
      await db.savePushSubscription({
        id: crypto.randomUUID(),
        endpoint: sub.endpoint,
        subscriptionJson: JSON.stringify(sub),
        userId: req.user?.id ?? null,
        createdAt: new Date().toISOString(),
      });
      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Serve Built React Client (Single-Service Production) ───────────
  const clientDistCandidates = [
    path.resolve(__dirname, '../../client/dist'),
    path.resolve(process.cwd(), 'client/dist'),
  ];
  const clientDist = clientDistCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

  if (clientDist) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // 404 for unknown API routes
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Centralized error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api] unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
