import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import type {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchRow,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
  UserRole,
} from './types.js';

export interface DbOptions {
  demoOversPerInnings?: number;
}

export function createDatabase(sqlitePath: string, options: DbOptions = {}) {
  const isMemory = sqlitePath === ':memory:';
  if (!isMemory) {
    fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  }

  const db = new DatabaseSync(sqlitePath);
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('fan', 'admin')) DEFAULT 'fan',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      short_title TEXT NOT NULL,
      format TEXT NOT NULL,
      venue TEXT NOT NULL,
      team_a TEXT NOT NULL,
      team_b TEXT NOT NULL,
      overs_limit INTEGER NOT NULL DEFAULT 5,
      max_wickets INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'live',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      is_legal INTEGER NOT NULL DEFAULT 1,
      runs_off_bat INTEGER NOT NULL DEFAULT 0,
      extras INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      is_wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      batter TEXT NOT NULL,
      bowler TEXT NOT NULL,
      commentary TEXT,
      commentary_source TEXT DEFAULT 'pending',
      created_at TEXT NOT NULL,
      UNIQUE(match_id, seq)
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
      points INTEGER,
      actual_runs INTEGER,
      actual_bucket TEXT,
      scored INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, user_id, innings, over_num)
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_match ON predictions(match_id, innings, over_num);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, created_at);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      innings INTEGER NOT NULL,
      summary TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY(match_id, innings)
    );
  `);

  const now = () => new Date().toISOString();

  // Seed default users
  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@krikbuzz.live');
  if (!existingAdmin) {
    db.prepare(
      'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'user-admin-seed',
      'admin@krikbuzz.live',
      bcrypt.hashSync('admin123', 10),
      'Match Admin',
      'admin',
      now()
    );
  }

  const existingFan = db.prepare('SELECT id FROM users WHERE email = ?').get('fan@krikbuzz.live');
  if (!existingFan) {
    db.prepare(
      'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'user-fan-seed',
      'fan@krikbuzz.live',
      bcrypt.hashSync('fan123', 10),
      'Priya Nair',
      'fan',
      now()
    );
  }

  const demoOvers = Number(options.demoOversPerInnings || 5);
  const seedMatches = [
    {
      id: 'demo',
      title: 'Mumbai Strikers vs Bengaluru Royals',
      short_title: 'MS vs BR',
      format: `T${demoOvers} Live`,
      venue: 'Wankhede Stadium, Mumbai',
      team_a: 'MS',
      team_b: 'BR',
      overs_limit: demoOvers,
      max_wickets: 10,
      status: 'live',
    },
    {
      id: 'ind-aus-odi',
      title: 'India vs Australia — 2nd ODI',
      short_title: 'IND vs AUS',
      format: 'ODI',
      venue: 'Eden Gardens, Kolkata',
      team_a: 'IND',
      team_b: 'AUS',
      overs_limit: 50,
      max_wickets: 10,
      status: 'upcoming',
    },
    {
      id: 'eng-sa-t20',
      title: 'England vs South Africa — 3rd T20I',
      short_title: 'ENG vs SA',
      format: 'T20I',
      venue: "Lord's, London",
      team_a: 'ENG',
      team_b: 'SA',
      overs_limit: 20,
      max_wickets: 10,
      status: 'upcoming',
    },
  ];

  const insertMatch = db.prepare(`
    INSERT OR IGNORE INTO matches (id, title, short_title, format, venue, team_a, team_b, overs_limit, max_wickets, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const m of seedMatches) {
    insertMatch.run(
      m.id,
      m.title,
      m.short_title,
      m.format,
      m.venue,
      m.team_a,
      m.team_b,
      m.overs_limit,
      m.max_wickets,
      m.status,
      now()
    );
  }

  return {
    raw: db,

    createUser({ email, passwordHash, name, role = 'fan' as UserRole }): UserPublic {
      const id = `usr-${crypto.randomUUID()}`;
      db.prepare(
        'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, email.toLowerCase(), passwordHash, name, role, now());
      return { id, email: email.toLowerCase(), name, role };
    },

    getUserByEmail(email: string): any | null {
      return db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) || null;
    },

    getUserById(id: string): UserPublic | null {
      return (db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(id) as unknown as UserPublic) || null;
    },

    listMatches(): MatchRow[] {
      return db
        .prepare("SELECT * FROM matches ORDER BY CASE id WHEN 'demo' THEN 0 ELSE 1 END, created_at ASC")
        .all() as unknown as MatchRow[];
    },

    getMatch(id: string): MatchRow | null {
      return (db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as unknown as MatchRow) || null;
    },

    getBallsSince(matchId: string, sinceSeq = 0): BallRecord[] {
      return db
        .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
        .all(matchId, Number(sinceSeq || 0))
        .map(normalizeBall);
    },

    getAllBalls(matchId: string): BallRecord[] {
      return db
        .prepare('SELECT * FROM balls WHERE match_id = ? ORDER BY seq ASC')
        .all(matchId)
        .map(normalizeBall);
    },

    getLastBall(matchId: string): BallRecord | null {
      const row = db
        .prepare('SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 1')
        .get(matchId);
      return row ? normalizeBall(row) : null;
    },

    insertBall(ball: {
      match_id: string;
      innings: number;
      over_num: number;
      ball_in_over: number;
      is_legal: boolean;
      runs_off_bat: number;
      extras: number;
      extra_type: string | null;
      is_wicket: boolean;
      wicket_type: string | null;
      batter: string;
      bowler: string;
      commentary: string | null;
      commentary_source: string;
    }): BallRecord {
      db.exec('BEGIN IMMEDIATE');
      try {
        const last: any = db
          .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM balls WHERE match_id = ?')
          .get(ball.match_id);
        const nextSeq = Number(last.max_seq || 0) + 1;
        const createdAt = now();
        db.prepare(`
          INSERT INTO balls (
            match_id, seq, innings, over_num, ball_in_over, is_legal,
            runs_off_bat, extras, extra_type, is_wicket, wicket_type,
            batter, bowler, commentary, commentary_source, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          ball.match_id,
          nextSeq,
          ball.innings,
          ball.over_num,
          ball.ball_in_over,
          ball.is_legal ? 1 : 0,
          ball.runs_off_bat || 0,
          ball.extras || 0,
          ball.extra_type || null,
          ball.is_wicket ? 1 : 0,
          ball.wicket_type || null,
          ball.batter,
          ball.bowler,
          ball.commentary || null,
          ball.commentary_source || 'pending',
          createdAt
        );
        db.exec('COMMIT');
        return normalizeBall(
          db.prepare('SELECT * FROM balls WHERE match_id = ? AND seq = ?').get(ball.match_id, nextSeq)
        );
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    updateBallCommentary(matchId: string, seq: number, commentary: string, source = 'ai'): BallRecord | null {
      db.prepare(
        'UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?'
      ).run(commentary, source, matchId, seq);
      const row = db.prepare('SELECT * FROM balls WHERE match_id = ? AND seq = ?').get(matchId, seq);
      return row ? normalizeBall(row) : null;
    },

    resetMatchData(matchId: string) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM balls WHERE match_id = ?').run(matchId);
        db.prepare('DELETE FROM predictions WHERE match_id = ?').run(matchId);
        db.prepare('DELETE FROM innings_summaries WHERE match_id = ?').run(matchId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    createPrediction({
      matchId,
      userId,
      innings,
      overNum,
      bucket,
    }: {
      matchId: string;
      userId: string;
      innings: number;
      overNum: number;
      bucket: PredictionBucket;
    }): PredictionRecord {
      const createdAt = now();
      const info = db
        .prepare(`
          INSERT INTO predictions (match_id, user_id, innings, over_num, bucket, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(matchId, userId, innings, overNum, bucket, createdAt);
      return db.prepare('SELECT * FROM predictions WHERE id = ?').get(info.lastInsertRowid) as unknown as PredictionRecord;
    },

    getUserPrediction(matchId: string, userId: string, innings: number, overNum: number): PredictionRecord | null {
      return (
        (db
          .prepare(
            'SELECT * FROM predictions WHERE match_id = ? AND user_id = ? AND innings = ? AND over_num = ?'
          )
          .get(matchId, userId, innings, overNum) as unknown as PredictionRecord) || null
      );
    },

    getUserPredictions(matchId: string, userId: string): PredictionRecord[] {
      return db
        .prepare(
          'SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY innings DESC, over_num DESC'
        )
        .all(matchId, userId) as unknown as PredictionRecord[];
    },

    getUnscoredPredictionsForOver(matchId: string, innings: number, overNum: number): PredictionRecord[] {
      return db
        .prepare(
          'SELECT * FROM predictions WHERE match_id = ? AND innings = ? AND over_num = ? AND scored = 0'
        )
        .all(matchId, innings, overNum) as unknown as PredictionRecord[];
    },

    markPredictionScored(
      id: number,
      { points, actualRuns, actualBucket }: { points: number; actualRuns: number; actualBucket: PredictionBucket }
    ) {
      db.prepare(
        'UPDATE predictions SET points = ?, actual_runs = ?, actual_bucket = ?, scored = 1 WHERE id = ?'
      ).run(points, actualRuns, actualBucket, id);
    },

    getLeaderboard(matchId: string): LeaderboardEntry[] {
      return db
        .prepare(`
          SELECT
            u.id AS user_id,
            u.name AS name,
            u.email AS email,
            COALESCE(SUM(p.points), 0) AS points,
            COUNT(CASE WHEN p.scored = 1 THEN 1 END) AS scored_predictions,
            COUNT(CASE WHEN p.points = 10 THEN 1 END) AS exact_hits,
            COUNT(CASE WHEN p.points = 3 THEN 1 END) AS adjacent_hits,
            COUNT(p.id) AS total_predictions
          FROM predictions p
          JOIN users u ON u.id = p.user_id
          WHERE p.match_id = ?
          GROUP BY u.id, u.name, u.email
          ORDER BY points DESC, exact_hits DESC, total_predictions ASC, u.name ASC
        `)
        .all(matchId)
        .map((row: any, index: number) => ({
          rank: index + 1,
          userId: row.user_id,
          name: row.name,
          points: Number(row.points || 0),
          scoredPredictions: Number(row.scored_predictions || 0),
          exactHits: Number(row.exact_hits || 0),
          adjacentHits: Number(row.adjacent_hits || 0),
          totalPredictions: Number(row.total_predictions || 0),
        }));
    },

    insertChatMessage({
      matchId,
      userId,
      userName,
      userRole,
      text,
    }: {
      matchId: string;
      userId: string;
      userName: string;
      userRole: UserRole;
      text: string;
    }): ChatMessage {
      const createdAt = now();
      const info = db
        .prepare(
          'INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(matchId, userId, userName, userRole, text, createdAt);
      return db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(info.lastInsertRowid) as unknown as ChatMessage;
    },

    getRecentChatMessages(matchId: string, limit = 50): ChatMessage[] {
      return (
        db
          .prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT ?')
          .all(matchId, limit)
          .reverse() as unknown as ChatMessage[]
      );
    },

    saveInningsSummary({
      matchId,
      innings,
      summary,
      highlights,
      source,
    }: {
      matchId: string;
      innings: number;
      summary: string;
      highlights: string[];
      source: string;
    }): InningsSummary {
      const createdAt = now();
      db.prepare(`
        INSERT OR REPLACE INTO innings_summaries (match_id, innings, summary, highlights_json, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(matchId, innings, summary, JSON.stringify(highlights), source, createdAt);
      return { matchId, innings, summary, highlights, source, createdAt };
    },

    getInningsSummaries(matchId: string): InningsSummary[] {
      return db
        .prepare('SELECT * FROM innings_summaries WHERE match_id = ? ORDER BY innings ASC')
        .all(matchId)
        .map((r: any) => ({
          matchId: r.match_id,
          innings: r.innings,
          summary: r.summary,
          highlights: JSON.parse(r.highlights_json || '[]'),
          source: r.source,
          createdAt: r.created_at,
        }));
    },

    close() {
      db.close();
    },
  };
}

export type KrikbuzzDB = ReturnType<typeof createDatabase>;

function normalizeBall(row: any): BallRecord {
  return {
    type: 'ball',
    seq: Number(row.seq),
    matchId: row.match_id,
    innings: Number(row.innings),
    over: Number(row.over_num),
    over_num: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    ball_in_over: Number(row.ball_in_over),
    isLegal: Boolean(row.is_legal),
    is_legal: Boolean(row.is_legal),
    runsOffBat: Number(row.runs_off_bat),
    runs_off_bat: Number(row.runs_off_bat),
    extras: Number(row.extras),
    extraType: row.extra_type || null,
    extra_type: row.extra_type || null,
    totalRuns: Number(row.runs_off_bat) + Number(row.extras),
    isWicket: Boolean(row.is_wicket),
    is_wicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type || null,
    wicket_type: row.wicket_type || null,
    batter: row.batter,
    bowler: row.bowler,
    commentary: row.commentary || null,
    commentarySource: row.commentary_source || 'pending',
    createdAt: row.created_at,
  };
}
