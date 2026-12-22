import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type { AppConfig } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load server/.env first, then root .env (existing process.env values take precedence)
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export function getConfig(): AppConfig {
  return {
    port: Number(process.env.PORT || 4000),
    nodeEnv: process.env.NODE_ENV || 'development',
    jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-only-secret-change-in-prod',
    corsOrigin: process.env.CORS_ORIGIN || '*',
    sqlitePath: process.env.SQLITE_PATH
      ? path.resolve(process.cwd(), process.env.SQLITE_PATH)
      : path.resolve(__dirname, '../data/krikbuzz.sqlite'),
    redisUrl: (process.env.REDIS_URL || '').trim(),
    aiProvider: (process.env.AI_PROVIDER || 'auto').toLowerCase(),
    groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
    groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
    simulatorIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS || 2500),
    demoOversPerInnings: Number(process.env.DEMO_OVERS_PER_INNINGS || 5),
  };
}
