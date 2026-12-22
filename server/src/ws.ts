import type http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { KrikbuzzDB } from './db.js';
import type { PubSubAdapter } from './pubsub.js';
import type { WsEvent } from './types.js';

interface ClientCtx {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  buffer: WsEvent[];
  lastSentSeq: number;
}

/**
 * WebSocket hub at /ws?matchId=<id>&since=<seq>
 * - Replays every missed ball (seq > since) in ascending order BEFORE live balls
 * - Buffers live events during replay and deduplicates by seq (no dupes / no gaps)
 */
export function attachWebSocketServer({
  server,
  db,
  pubsub,
  corsOrigin = '*',
}: {
  server: http.Server;
  db: KrikbuzzDB;
  pubsub: PubSubAdapter;
  corsOrigin?: string;
}) {
  const allowedOrigins =
    corsOrigin === '*'
      ? null
      : corsOrigin
          .split(',')
          .map((s) => s.trim().replace(/\/$/, ''))
          .filter(Boolean);

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false,
    verifyClient: ({ origin }, done) => {
      if (!allowedOrigins || !origin) return done(true);
      const normalized = origin.replace(/\/$/, '');
      if (allowedOrigins.includes(normalized)) return done(true);
      return done(false, 403, 'Origin not allowed');
    },
  });
  const clientsByMatch = new Map<string, Set<ClientCtx>>();
  const unsubByMatch = new Map<string, () => Promise<void>>();

  function safeSend(ws: WebSocket, payload: WsEvent) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  async function ensureChannelSubscription(matchId: string) {
    if (unsubByMatch.has(matchId)) return;
    const unsub = await pubsub.subscribe(`match:${matchId}`, (event: WsEvent) => {
      const clients = clientsByMatch.get(matchId);
      if (!clients || clients.size === 0) return;

      for (const ctx of clients) {
        if (ctx.replaying) {
          ctx.buffer.push(event);
          continue;
        }
        if (event.type === 'ball') {
          if (event.seq <= ctx.lastSentSeq) continue;
          ctx.lastSentSeq = event.seq;
        } else if (event.type === 'match_reset') {
          ctx.lastSentSeq = 0;
        }
        safeSend(ctx.ws, event);
      }
    });
    unsubByMatch.set(matchId, unsub);
  }

  async function cleanupChannelIfEmpty(matchId: string) {
    const clients = clientsByMatch.get(matchId);
    if (clients && clients.size > 0) return;
    clientsByMatch.delete(matchId);
    const unsub = unsubByMatch.get(matchId);
    if (unsub) {
      unsubByMatch.delete(matchId);
      await unsub();
    }
  }

  wss.on('connection', async (ws: WebSocket, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const rawSince = Number(url.searchParams.get('since') || 0);
    const sinceSeq = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;

    const match = db.getMatch(matchId);
    if (!match) {
      safeSend(ws, { type: 'error', error: `Match not found: ${matchId}` });
      ws.close(1008, 'Match not found');
      return;
    }

    const ctx: ClientCtx = {
      ws,
      matchId,
      replaying: true,
      buffer: [],
      lastSentSeq: sinceSeq,
    };

    if (!clientsByMatch.has(matchId)) {
      clientsByMatch.set(matchId, new Set());
    }
    clientsByMatch.get(matchId)!.add(ctx);

    await ensureChannelSubscription(matchId);

    const missedBalls = db.getBallsSince(matchId, sinceSeq);
    for (const ball of missedBalls) {
      if (ball.seq > ctx.lastSentSeq) {
        safeSend(ws, { ...ball, type: 'ball' });
        ctx.lastSentSeq = ball.seq;
      }
    }

    const pending = ctx.buffer.splice(0, ctx.buffer.length);
    for (const event of pending) {
      if (event.type === 'ball') {
        if (event.seq <= ctx.lastSentSeq) continue;
        ctx.lastSentSeq = event.seq;
      } else if (event.type === 'match_reset') {
        ctx.lastSentSeq = 0;
      }
      safeSend(ws, event);
    }
    ctx.replaying = false;

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg?.type === 'ping') {
          safeSend(ws, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // ignore non-JSON messages
      }
    });

    ws.on('close', () => {
      const set = clientsByMatch.get(matchId);
      if (set) {
        set.delete(ctx);
        cleanupChannelIfEmpty(matchId).catch(() => {});
      }
    });
  });

  return {
    wss,
    close(): Promise<void> {
      return new Promise((resolve) => {
        for (const unsub of unsubByMatch.values()) {
          try {
            unsub();
          } catch {
            // ignore
          }
        }
        unsubByMatch.clear();
        clientsByMatch.clear();
        wss.close(() => resolve());
      });
    },
  };
}
