import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { BUCKETS, computeMatchState, hasOverStarted } from './cricket.js';
import { hashPassword, verifyPassword, signToken, requireAuth, requireRole, type AuthedRequest } from './auth.js';
import { answerMatchQuestion, moderateChatMessage } from './ai.js';
import type { AppConfig, PredictionBucket } from './types.js';
import type { KrikbuzzDB } from './db.js';
import type { PubSubAdapter } from './pubsub.js';
import type { MatchEngine } from './simulator.js';

export function createApp({
  db,
  pubsub,
  engine,
  config,
}: {
  db: KrikbuzzDB;
  pubsub: PubSubAdapter;
  engine: MatchEngine;
  config: AppConfig;
}) {
  const app = express();
  // Trust reverse proxy headers (Render, Railway, Fly, Nginx)
  app.set('trust proxy', 1);

  const allowedOrigins =
    config.corsOrigin === '*'
      ? null
      : config.corsOrigin
          .split(',')
          .map((s) => s.trim().replace(/\/$/, ''))
          .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!allowedOrigins || !origin) return callback(null, true);
        const normalized = origin.replace(/\/$/, '');
        if (allowedOrigins.includes(normalized)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const auth = requireAuth(config.jwtSecret, db);
  const adminOnly = requireRole('admin');

  const chatRateBuckets = new Map<string, number[]>();
  function checkChatRateLimit(matchId: string, userId: string) {
    const key = `${matchId}:${userId}`;
    const now = Date.now();
    const windowMs = 10_000;
    const maxMsgs = 5;
    const timestamps = (chatRateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (timestamps.length >= maxMsgs) {
      const retryAfterSec = Math.ceil((windowMs - (now - timestamps[0])) / 1000);
      return { allowed: false, retryAfterSec };
    }
    timestamps.push(now);
    chatRateBuckets.set(key, timestamps);
    return { allowed: true, retryAfterSec: 0 };
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', pubsub: pubsub.mode });
  });

  app.post('/api/auth/signup', async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const name = String(req.body?.name || '').trim();

      if (!email || !email.includes('@')) {
        return res.status(400).json({ error: 'Valid email is required' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }
      if (!name) {
        return res.status(400).json({ error: 'Name is required' });
      }
      if (db.getUserByEmail(email)) {
        return res.status(409).json({ error: 'Email is already registered' });
      }

      const passwordHash = await hashPassword(password);
      const user = db.createUser({ email, passwordHash, name, role: 'fan' });
      const token = signToken(user, config.jwtSecret);
      return res.status(201).json({
        token,
        user: { id: user.id, email: user.email, name: user.name, role: user.role },
      });
    } catch (err) {
      console.error('[signup]', err);
      return res.status(500).json({ error: 'Unable to create account' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
      }

      const row = db.getUserByEmail(email);
      if (!row) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      const valid = await verifyPassword(password, row.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const user = { id: row.id, email: row.email, name: row.name, role: row.role };
      const token = signToken(user, config.jwtSecret);
      return res.json({ token, user });
    } catch (err) {
      console.error('[login]', err);
      return res.status(500).json({ error: 'Unable to login' });
    }
  });

  app.get('/api/auth/me', auth, (req: AuthedRequest, res: Response) => {
    res.json({ user: req.user });
  });

  app.get('/api/matches', (_req: Request, res: Response) => {
    const matches = db.listMatches().map((m) => {
      const balls = db.getAllBalls(m.id);
      return computeMatchState(m, balls);
    });
    res.json({ matches });
  });

  app.get('/api/matches/:id', (req: Request, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const balls = db.getAllBalls(match.id);
    const state = computeMatchState(match, balls);
    const summaries = db.getInningsSummaries(match.id);
    const chat = db.getRecentChatMessages(match.id, 50);
    return res.json({ match: state, summaries, chat });
  });

  app.get('/api/matches/:id/balls', (req: Request, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const rawSince = Number(req.query.since ?? 0);
    const since = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;
    const balls = db.getBallsSince(match.id, since);
    return res.json({ balls });
  });

  app.post('/api/matches/:id/predictions', auth, (req: AuthedRequest, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim() as PredictionBucket;

    if (![1, 2].includes(innings)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(over) || over < 1 || over > match.overs_limit) {
      return res.status(400).json({ error: `over must be an integer between 1 and ${match.overs_limit}` });
    }
    if (!BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: `bucket must be one of: ${BUCKETS.join(', ')}` });
    }

    const balls = db.getAllBalls(match.id);
    if (hasOverStarted(balls, innings, over)) {
      return res.status(409).json({
        error: `Predictions are locked for innings ${innings}, over ${over} because the over has already started.`,
      });
    }

    const existing = db.getUserPrediction(match.id, req.user!.id, innings, over);
    if (existing) {
      return res.status(409).json({
        error: `You have already submitted a prediction for innings ${innings}, over ${over}.`,
      });
    }

    const prediction = db.createPrediction({
      matchId: match.id,
      userId: req.user!.id,
      innings,
      overNum: over,
      bucket,
    });
    return res.status(201).json({ prediction });
  });

  app.get('/api/matches/:id/predictions/me', auth, (req: AuthedRequest, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const predictions = db.getUserPredictions(match.id, req.user!.id);
    return res.json({ predictions });
  });

  app.get('/api/matches/:id/leaderboard', (req: Request, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const leaderboard = db.getLeaderboard(match.id);
    return res.json({ matchId: match.id, leaderboard });
  });

  app.get('/api/matches/:id/chat', (req: Request, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const messages = db.getRecentChatMessages(match.id, 50);
    return res.json({ matchId: match.id, messages });
  });

  app.post('/api/matches/:id/chat', auth, async (req: AuthedRequest, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    if (text.length > 400) {
      return res.status(400).json({ error: 'Message must be 400 characters or fewer' });
    }

    const rl = checkChatRateLimit(match.id, req.user!.id);
    if (!rl.allowed) {
      res.set('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded (max 5 messages per 10 seconds). Try again in ${rl.retryAfterSec}s.`,
      });
    }

    const mod = await moderateChatMessage(config, text);
    if (!mod.allowed) {
      return res.status(422).json({
        error: mod.reason || 'Message rejected by moderation.',
        moderationSource: mod.source,
      });
    }

    const message = db.insertChatMessage({
      matchId: match.id,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
      text,
    });

    await pubsub.publish(`match:${match.id}`, {
      type: 'chat',
      matchId: match.id,
      message,
    });

    return res.status(201).json({ message });
  });

  app.post('/api/matches/:id/ask', async (req: Request, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'question is required' });
    }

    const balls = db.getAllBalls(match.id);
    const state = computeMatchState(match, balls);
    const result = await answerMatchQuestion(config, question, state, balls);
    return res.json(result);
  });

  app.post('/api/matches/:id/simulate', auth, adminOnly, async (req: AuthedRequest, res: Response) => {
    const match = db.getMatch(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    try {
      const result = await engine.generateNextBall(match.id, {
        outcome: req.body?.outcome,
        awaitAI: Boolean(req.body?.awaitAI),
      });
      return res.status(201).json(result);
    } catch (err) {
      console.error('[simulate]', err);
      return res.status(500).json({ error: 'Failed to simulate delivery' });
    }
  });

  return app;
}
