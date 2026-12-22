# Krikbuzz Live — Architecture & Design Notes (TypeScript)

## System Diagram

```text
+-------------------------------------------------------------------------+
|               Browser Client (React + TypeScript + Vite)                |
|  - MatchStrip / Sticky Scoreboard / BallPills / Tabs / Admin Bar        |
|  - useMatchStream.ts (WS + since=<seq> + dedup by seq + backoff)        |
|  - Typed contract payloads (client/src/types.ts)                        |
|  - PWA Service Worker (sw.js) + localStorage offline scorecard cache    |
|  - Web Notifications (wickets) + Web Speech API (voice Ask the Match)   |
+---------------------+-------------------------------+-------------------+
                      | REST (Bearer JWT)             | WS (/ws?matchId&since)
                      v                               v
+-------------------------------------------------------------------------+
|            Node.js + Express + ws Server (TypeScript / tsx / tsc)       |
|  - Typed API & WS payloads (server/src/types.ts)                        |
|  +-----------------+  +--------------------+  +----------------------+  |
|  |   REST Router   |  |   WebSocket Hub    |  |  Demo Ball Simulator |  |
|  |  app.ts / auth  |  | ws.ts (replay +    |  |  simulator.ts        |  |
|  |  rate limit     |  | buffer + dedup)    |  |  (every 2.5s loop)   |  |
|  +--------+--------+  +---------+----------+  +----------+-----------+  |
|           |                     ^                        |              |
|           v                     |                        v              |
|  +--------+---------------------+------------------------+-----------+  |
|  |          Pub/Sub Adapter (pubsub.ts)                              |  |
|  |   Redis Pub/Sub (REDIS_URL set)  OR  In-Memory EventEmitter       |  |
|  +------------------------------+------------------------------------+  |
|                                 |                                       |
|  +------------------------------v------------------------------------+  |
|  |   Repository Layer (db.ts via node:sqlite DatabaseSync)           |  |
|  |   users | matches | balls | predictions | chat | innings_summary  |  |
|  +-------------------------------------------------------------------+  |
|                                 |                                       |
|  +------------------------------v------------------------------------+  |
|  |   AI Service (ai.ts) — Async commentary, moderation, /ask, G2     |  |
|  |   Groq / Gemini HTTP API  -->  Deterministic Grounded Fallback    |  |
|  +-------------------------------------------------------------------+  |
+-------------------------------------------------------------------------+
```

## TypeScript Build & Runtime

- **Server (`server/tsconfig.json`)**: `target: ES2022`, `module: NodeNext`, `moduleResolution: NodeNext`, `strict: false`, `noImplicitAny: false`, emits `server/dist/` via `tsc -p tsconfig.json`. Dev runs directly via `tsx watch src/index.ts`; tests run via `tsx --test test/*.test.ts`.
- **Client (`client/tsconfig.json`)**: `moduleResolution: bundler`, `jsx: react-jsx`, `strict: false`, `noImplicitAny: false`. Typechecked via `tsc --noEmit` before `vite build`.
- **Contracts**: Both workspaces define matching typed payloads in `server/src/types.ts` and `client/src/types.ts` (avoiding cross-workspace `rootDir` issues while keeping strict structural alignment for `BallRecord`, `MatchState`, `WsEvent`, `PredictionRecord`, `LeaderboardEntry`, `ChatMessage`, `InningsSummary`, `AskResponse`, and `AuthResponse`).

## Data Model

SQLite schema (`server/src/db.ts`, WAL mode enabled on disk):

- **`users`**: `id`, `email` (unique), `password_hash` (bcrypt), `name`, `role` (`'fan' | 'admin'`), `created_at`
- **`matches`**: `id`, `title`, `short_title`, `format`, `venue`, `team_a`, `team_b`, `overs_limit`, `max_wickets`, `status`, `created_at`
- **`balls`**: `id`, `match_id`, `seq` (unique per match, strictly increasing inside `BEGIN IMMEDIATE` transaction), `innings`, `over_num`, `ball_in_over`, `is_legal`, `runs_off_bat`, `extras`, `extra_type`, `is_wicket`, `wicket_type`, `batter`, `bowler`, `commentary`, `commentary_source`, `created_at`
  - Indexed on `(match_id, seq)` for fast `since=<seq>` replay queries.
- **`predictions`**: `id`, `match_id`, `user_id`, `innings`, `over_num`, `bucket` (`'0-5' | '6-10' | '11+'`), `points`, `actual_runs`, `actual_bucket`, `scored`, `created_at`
  - Unique constraint on `(match_id, user_id, innings, over_num)` enforces one prediction per fan per over at the database level.
- **`chat_messages`**: `id`, `match_id`, `user_id`, `user_name`, `user_role`, `text`, `created_at`
- **`innings_summaries`**: `(match_id, innings)` primary key, `summary`, `highlights_json`, `source`, `created_at`

## Key Design Trade-offs

1. **Node built-in `node:sqlite` (`DatabaseSync`)**
   - *Why*: Zero native C++ compilation failures across platforms, ACID transactions (`BEGIN IMMEDIATE`) for gap-free monotonic `seq` numbers, and full persistence on disk.
   - *Trade-off*: Single-writer concurrency model; for multi-node production deployments, swap the repository implementation in `server/src/db.ts` to Postgres (`pg`) while keeping the same method signatures.
2. **Immediate ball broadcast + asynchronous AI commentary patch**
   - *Why*: External LLM latency (300–2000ms) never blocks the real-time scoreboard or violates the <1s delivery target. Balls go out with `commentary: null` and are patched in-place via `{ type: "commentary_patch", seq, commentary }`.
3. **In-memory sliding-window chat rate limiter**
   - *Why*: Simple, zero-dependency, sub-millisecond enforcement of 5 messages / 10 seconds per `(matchId, userId)` on a single instance.
   - *Trade-off*: In a multi-instance cluster, this should move to Redis (`INCR` + `EXPIRE` or Lua script) so limits are shared globally.
4. **Redis Pub/Sub with automatic in-memory fallback**
   - *Why*: Keeps local dev friction at zero while supporting horizontal WebSocket fan-out across 2+ Node instances simply by setting `REDIS_URL`.

## Walkthrough Answers

### 1. How does reconnect replay (`since=<seq>`) avoid duplicates and gaps?
When a client connects or reconnects to `/ws?matchId=<id>&since=<seq>`:
1. The server immediately marks the client connection context `replaying = true` and subscribes to the match pub/sub channel.
2. Any **live** event arriving while SQLite replay is running is pushed into `ctx.buffer` instead of being written to the socket out of order.
3. The server queries `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and sends every missed ball in strict ascending order while updating `ctx.lastSentSeq`.
4. The server flushes `ctx.buffer`, skipping any ball with `seq <= ctx.lastSentSeq`, and flips `replaying = false`.
5. On the client (`useMatchStream.ts`), a `seenSeqsRef` `Set` and `lastSeqRef` cursor provide defense-in-depth deduplication so a reconnect or race condition can never render duplicate balls or drop an intermediate delivery.

### 2. How do anti-hallucination guardrails work in "Ask the Match" and commentary?
- **Single source of truth**: Every number (runs, wickets, legal overs, CRR, RRR, target, boundaries, top batter/bowler, over summaries) is computed deterministically in `computeMatchState(match, balls)` directly from persisted SQLite ball rows.
- **Explicit refusal**: Out-of-scope questions (weather, tickets, odds, politics, external history, predictions) are rejected immediately with a clear refusal message before any LLM call.
- **Strict grounding**: When an LLM key is configured, the system prompt forbids inventing numbers and restricts the model to the serialized `groundedFacts` JSON. When no key is set (or the LLM fails/times out), deterministic templates answer solely from the computed state.
- **Ball commentary isolation**: `generateBallCommentary` receives only the current ball's fields (no hallucinated speeds, crowd sizes, or fake player stories).

### 3. What breaks first at 100,000 concurrent fans, and how would you scale it?
1. **Single-node SQLite write lock & read contention**: Reading `getAllBalls` on every request and broadcasting on one process will saturate CPU and event loop latency first.
   - *Fix*: Move to **PostgreSQL** for durable writes + maintain a **computed match snapshot cache** in Redis updated on each ball write, so `GET /api/matches` and initial loads never replay raw ball rows.
2. **Single-process WebSocket fan-out & memory**: 100,000 open TCP/WS sockets consume significant memory and event-loop serialization time (calling `JSON.stringify` per socket).
   - *Fix*: Horizontally scale stateless WS gateway pods behind a load balancer using the **Redis Pub/Sub adapter** (already wired in `pubsub.ts`), serialize each ball payload **once per pod** before looping over sockets, and use edge WS fan-out or Kafka/NATS if throughput climbs further.
3. **In-memory chat rate limiting**: Per-process maps allow users to exceed 5 msgs/10s by hitting different pods.
   - *Fix*: Move sliding-window counters to **Redis**.
4. **Broadcast storms on reconnect**: If a pod restarts and 10,000 fans reconnect simultaneously with `since=<seq>`, thundering-herd SQLite/Postgres queries can spike DB CPU.
   - *Fix*: Add **jitter** to client reconnect backoff, keep a **ring buffer of the last ~100 balls in Redis**, and serve common `since` replays straight from memory.
