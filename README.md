# Krikbuzz Live (TypeScript)

An ESPNcricinfo-inspired real-time cricket match centre built as a **TypeScript** monorepo (`/server` + `/client`) with live WebSocket ball streaming, deterministic `since=<seq>` replay, next-over fan predictions, moderated fan chat, grounded "Ask the Match" Q&A, AI ball commentary, innings summaries, and offline-capable PWA support.

## Quick Start (Local Only)

### 1. Prerequisites
- Node.js **22+** (uses built-in `node:sqlite` — tested on Node `v24.13.1`)
- npm **10+**

### 2. Configure Environment
Copy `.env.example` to `server/.env` (both `.env` and `server/.env` are gitignored; no external API keys are required because deterministic grounded fallbacks work out of the box):

```bash
cp .env.example server/.env
```

`server/src/config.ts` loads `server/.env` first and falls back to a root `.env` if present.

### 3. Install Dependencies
```bash
npm install
```

### 4. Run Backend & Frontend
In terminal 1 (TypeScript API + WebSocket + `id: "demo"` ball simulator on port `4000` via `tsx watch`):
```bash
npm run dev
```

In terminal 2 (React + TypeScript + Vite + Tailwind dev server on port `5173`):
```bash
npm run dev:client
```

Open `http://localhost:5173`.

### 5. Typecheck, Build, Tests & Smoke Check
```bash
npm test            # tsx --test test/*.test.ts (8 integration tests)
npm run typecheck   # tsc build for server + tsc --noEmit for client
npm run build       # server tsc -> server/dist + client tsc --noEmit && vite build
npm run start       # run compiled server/dist/index.js
npm run smoke       # verify live localhost:4000 (health, demo balls, auth/roles, chat 422/429, WS replay)
```

## Test Logins (Seeded Automatically)

| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@krikbuzz.live` | `admin123` | All fan features + `POST /api/matches/:id/simulate` & Admin Simulator bar |
| **Fan** | `fan@krikbuzz.live` | `fan123` | Predictions, leaderboard, fan chat (no admin simulate access) |

You can also create new `fan` accounts via the Sign Up modal or `POST /api/auth/signup`.

## Exact API & WebSocket Contract

All request/response and WebSocket event payloads are typed in `server/src/types.ts` and `client/src/types.ts`.

| Method / Protocol | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns `{ "status": "ok", "pubsub": "memory" \| "redis" }` |
| `POST` | `/api/auth/signup` | `{ email, password, name }` → `{ token, user }` (enforces `fan` role) |
| `POST` | `/api/auth/login` | `{ email, password }` → `{ token, user }` |
| `GET` | `/api/matches` | Lists matches including always-live `id: "demo"` |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Returns `{ "balls": [...] }` for every ball with `seq > since`, ascending |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Replays missed balls (`seq > since`) in order before live balls; every ball has `"type": "ball"` and increasing integer `"seq"` |
| `POST` | `/api/matches/:id/predictions` | Auth required. `{ innings, over, bucket }` where bucket is `"0-5"`, `"6-10"`, or `"11+"` |
| `GET` | `/api/matches/:id/leaderboard` | Returns live scored prediction rankings |
| `POST` | `/api/matches/:id/chat` | Auth required. `{ text }` — rate limit 5 msgs / 10s (`429`), moderation (`422`) |
| `POST` | `/api/matches/:id/ask` | `{ question }` → `{ answer, source }` strictly grounded in stored match data |
| `POST` | `/api/matches/:id/simulate` | Admin only (`401` unauth, `403` fan). Optional `{ outcome }` (`0`,`1`,`2`,`3`,`4`,`6`,`W`,`WD`,`NB`) |

## Feature Status Matrix

| ID | Feature | Status |
| :--- | :--- | :--- |
| **M1** | bcrypt + JWT auth, server-enforced `fan`/`admin` roles, seeded admin | Complete |
| **M2** | Looping `id: "demo"` ball simulator (every 2.5s), persisted `seq` balls, accurate legal overs & run rate | Complete |
| **M3** | WebSocket fan-out (<1s), `since=<seq>` replay with buffering & dedup (no dupes/gaps) | Complete |
| **M4** | Next-over bucket predictions, lock on over start, 1 per fan per over, 10/3/0 scoring, live leaderboard | Complete |
| **M5** | Realtime per-match chat, 5/10s rate limit (`429`), moderation blocking abuse (`422`) | Complete |
| **M6a** | Non-blocking 1-line ball commentary (immediate ball broadcast + async commentary patch) | Complete |
| **M6b** | Grounded "Ask the Match" answering strictly from stored/computed data with explicit refusal | Complete |
| **M7** | Responsive Cricinfo-style UI: sticky scoreboard, match strip, tabs/2-col layout, color-coded pills, a11y | Complete |
| **G1** | Redis pub/sub adapter with automatic in-memory fallback when `REDIS_URL` is unset | Complete |
| **G2** | AI innings summary with 3 highlights emitted when an innings ends | Complete |
| **Bonus** | Wicket browser notifications, offline-capable scorecard PWA (`sw.js` + `localStorage`), voice "Ask the Match" (Web Speech API) | Complete |
| **TS** | TypeScript (`strict: false`) across `/server` and `/client` with `tsx` / `tsc` build scripts and typed WS/API payloads | Complete |

## Deployment (Render / Docker + Vercel)

Deployment configs are included without altering the local dev setup or API/WS contract:

- **Backend (Render Blueprint):** [render.yaml](render.yaml) builds [server/Dockerfile](server/Dockerfile) (Node 24 multi-stage build), mounts a 1 GB persistent disk at `/app/server/data` for SQLite, and checks `/api/health`.
- **Frontend (Vercel):** [client/vercel.json](client/vercel.json) builds the Vite app (`npm run build` → `dist`), adds SPA rewrites, and disables aggressive caching for `/sw.js`.

### Step 1: Deploy Backend on Render
1. In Render, click **New → Blueprint** and connect `https://github.com/karunya666/krikbuzz-live.git`.
2. Render reads `render.yaml` and creates `krikbuzz-live-api` with:
   - Auto-generated `JWT_SECRET`
   - Persistent disk mounted at `/app/server/data`
   - Health check path `/api/health`
3. After the deploy finishes, note your backend URL (e.g., `https://krikbuzz-live-api.onrender.com`).
4. Verify health: `GET https://<your-backend>/api/health` → `{ "status": "ok", "pubsub": "memory" }`.

### Step 2: Deploy Frontend on Vercel
1. In Vercel, click **Add New → Project** and import `karunya666/krikbuzz-live`.
2. Set **Root Directory** to `client`.
3. Set these Environment Variables before clicking **Deploy**:
   - `VITE_API_URL=https://<your-render-service>.onrender.com`
   - `VITE_WS_URL=wss://<your-render-service>.onrender.com`
4. Copy the live Vercel URL (e.g., `https://krikbuzz-live.vercel.app`).

### Step 3: Wire CORS on Backend
In your Render dashboard, update `CORS_ORIGIN` to your exact Vercel URL (comma-separated if adding preview/custom domains, no trailing slash required):
```text
CORS_ORIGIN=https://<your-vercel-app>.vercel.app
```
Render automatically restarts the service. Both REST CORS and WebSocket `verifyClient` origin checks enforce `CORS_ORIGIN` (while allowing `*` or missing origins such as health checks).

### Reverse-Proxy & Optional Env Vars
| Service | Variable | Required | Value / Notes |
| :--- | :--- | :--- | :--- |
| Render (`/server`) | `NODE_ENV` | Yes | `production` |
| Render (`/server`) | `PORT` | Yes | `4000` (or host-assigned port) |
| Render (`/server`) | `JWT_SECRET` | Yes | Strong random secret (`generateValue: true` in `render.yaml`) |
| Render (`/server`) | `CORS_ORIGIN` | Yes | Exact Vercel origin(s), comma-separated |
| Render (`/server`) | `SQLITE_PATH` | Yes | `/app/server/data/krikbuzz.sqlite` |
| Render (`/server`) | `SIMULATOR_ENABLED` | No | `true` |
| Render (`/server`) | `SIMULATOR_INTERVAL_MS` | No | `2500` |
| Render (`/server`) | `DEMO_OVERS_PER_INNINGS` | No | `5` |
| Render (`/server`) | `AI_PROVIDER` | No | `auto` (`groq`, `gemini`, or `auto`) |
| Render (`/server`) | `REDIS_URL` | No | Leave blank for in-memory fallback |
| Render (`/server`) | `GROQ_API_KEY` | No | Optional; blank uses deterministic grounded fallback |
| Render (`/server`) | `GEMINI_API_KEY` | No | Optional; blank uses deterministic grounded fallback |
| Vercel (`/client`) | `VITE_API_URL` | Yes | `https://<your-backend>` |
| Vercel (`/client`) | `VITE_WS_URL` | Yes | `wss://<your-backend>` |

### Docker Local / Alternative Host (Railway, Fly, VPS)
```bash
docker build -f server/Dockerfile -t krikbuzz-live-server .
docker run -p 4000:4000 -v krikbuzz_data:/app/server/data \
  -e JWT_SECRET=replace-with-strong-secret \
  -e CORS_ORIGIN=http://localhost:5173 \
  krikbuzz-live-server
```

## AI Usage Log

- **Optional external LLM providers**: Supports Groq (`GROQ_API_KEY`) and Gemini (`GEMINI_API_KEY`) via direct HTTP calls with a 5s timeout. Zero secrets are committed anywhere in the repo.
- **Deterministic fallback**: When no API key is set (or if a provider times out/errors), the backend seamlessly uses deterministic templates strictly derived from persisted SQLite ball rows:
  - `generateBallCommentary` uses only `{ over, ballInOver, batter, bowler, runsOffBat, extras, extraType, isWicket, wicketType }`.
  - `moderateChatMessage` uses deterministic abuse/harassment rules before optional LLM review.
  - `answerMatchQuestion` checks an explicit out-of-scope guardrail and computes answers directly from `computeMatchState(match, balls)`.
  - `generateInningsSummary` produces a summary sentence and 3 highlights directly from innings batter, bowler, and over totals.
