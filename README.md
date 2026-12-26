# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI commentary, strictly grounded Q&A, over-by-over predictions, live leaderboard, AI-moderated fan chat, PWA offline scorecard support, and wicket notifications.

## Features Implemented

### Mandatory (M1–M7)
- **M1 Auth & Roles**: Sign up and log in with `crypto.scrypt` salted password hashing and HMAC-SHA256 Bearer tokens. Public signup **always** enforces role `fan`; `admin` role is enforced server-side on `POST /api/matches/:id/simulate` (`401` unauthenticated, `403` fan, `200` admin).
- **M2 Live Feed & Scorecard**: Every delivery is stored persistently with a strictly monotonically increasing integer `seq` per match. Scorecard calculates runs, wickets, overs (**legal balls only** — wides and no-balls never advance the over), CRR, target, RRR, batter/bowler tables, extras, and fall of wickets.
- **M3 Realtime & Replay**: Native `ws` WebSocket hub at `/ws?matchId=<id>&since=<seq>`. Single JSON serialization per ball fans out to 50+ clients in milliseconds. Reconnecting clients send `since=<lastSeq>` and receive every missed ball strictly in order **before** live balls, using a buffer-during-replay state machine with zero gaps or duplicates.
- **M4 Predictions & Leaderboard**: Fans predict the next over's runs bucket (`0-5`, `6-10`, `11+`). Locked as soon as the over starts (`409`), strictly one prediction per fan per over via unique DB constraint (`409`), scored immediately on over completion (`10` exact, `3` adjacent, `0` miss), updating the live leaderboard over WebSocket.
- **M5 Fan Chat**: Realtime per-match fan chat with a sliding-window rate limit (**5 messages per 10 seconds → HTTP 429**) and hybrid AI + rule-based moderation that blocks abuse (**HTTP 422**).
- **M6 AI Features**:
  - **(a) Non-blocking ball commentary**: Ball broadcasts immediately; AI generates a grounded single-line commentary asynchronously and patches the ball row via WebSocket without ever blocking the live feed.
  - **(b) Ask the match**: Grounded Q&A computed directly from stored deliveries. Refuses out-of-scope or unsupported queries (e.g., weather, ball speed, future odds). When an LLM key is configured, output passes a post-generation **numeric verification guardrail** rejecting any invented number.
- **M7 Product Quality**: Responsive mobile-first UI (390px bottom tab nav & desktop split view), loading skeletons, empty states, error/retry states, skip link, keyboard Escape modal close, ARIA roles, and high-contrast live status indicators.

### Good-to-Have & Bonus
- **G2 AI Innings Summary**: Automatically generates **3 grounded highlights** when an innings completes and displays them in the Scorecard tab.
- **Bonus — PWA Offline Scorecard**: `manifest.webmanifest` + Service Worker (`sw.js`) caches the app shell and latest scorecard API responses, paired with a `localStorage` fallback banner so reloading offline still displays the scorecard.
- **Bonus — Wicket Notifications**: Opt-in browser / Service Worker notifications (plus live in-app toast alerts) triggered on every `wicket` WebSocket event.

---

## Required API & WebSocket Contract

| Endpoint | Auth | Response / Behavior |
|---|---|---|
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | `{ matches: [...] }` (always includes live match `demo`) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...], lastSeq }` (every ball with `seq > since`, ASC) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Missed `{ type: "ball", seq, ... }` in order, then live events |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked/duplicate |
| `GET /api/matches/:id/leaderboard` | Public | `{ leaderboard: [...] }` |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; `429` if >5 msgs/10s, `422` if abusive |
| `POST /api/matches/:id/ask` | Public/Bearer | `{ question }` → `{ answer, source, refused }` |
| `POST /api/matches/:id/simulate` | **Admin only** | `401` none, `403` fan, `200` advances match & broadcasts |

---

## Architecture Overview

```text
React + Vite + Tailwind PWA (client/)
        │  REST (/api/*) + WebSocket (/ws?matchId=<id>&since=<seq>)
        ▼
Node.js 24 + Express + native `ws` (server/)
  ├── Always-live Ball Simulator (`demo` match, every 2.5s, loops forever with monotonic seq)
  ├── MatchWebSocketHub (buffer-during-replay + single-serialization fan-out)
  ├── Hybrid AI Layer (Gemini / Groq / OpenRouter + strict numeric grounding guardrail + deterministic fallback)
  └── Database Adapter
        ├── SQLite (`node:sqlite` WAL mode — zero-config default)
        └── PostgreSQL (`pg` — auto-enabled when `DATABASE_URL` is set)
```

---

## Feature Status

| ID | Requirement | Status | Notes |
|---|---|---|---|
| **M1** | Auth & roles (`fan` / `admin` enforced server-side) | ✅ Done | Signup forces `fan`; `/simulate` returns `401` / `403` / `200` |
| **M2** | Live feed with `seq` & ball-accurate scorecard | ✅ Done | Legal balls only for overs; CRR, RRR, extras, batting/bowling tables |
| **M3** | Realtime WS (<1s for 50 clients) + reconnect replay | ✅ Done | Measured **4.34 ms max** across 50 clients; buffer-during-replay at `/ws` |
| **M4** | Over predictions, lock, no doubles, scoring, leaderboard | ✅ Done | `0-5`/`6-10`/`11+`, `409` on lock/dup, `10`/`3`/`0` scoring, live WS board |
| **M5** | Fan chat with rate limit (5/10s) & AI moderation (`422`) | ✅ Done | Sliding window (`429`), hybrid rules + LLM moderation (`422`) |
| **M6** | Non-blocking AI commentary & grounded "Ask the match" | ✅ Done | Async commentary, refusal gate, numeric verification guardrail |
| **M7** | Mobile-first responsive UI, states, keyboard/ARIA a11y | ✅ Done | 390px bottom nav + desktop split layout, skeletons, empty/error states |
| **G1** | Scale WS hub across 2 instances with Redis pub/sub | ⏳ Next | Architecture & scaling plan documented in `ARCHITECTURE.md` |
| **G2** | AI innings summary with 3 highlights at innings end | ✅ Done | Persisted in `innings_summaries` & shown in Scorecard tab |
| **Bonus** | PWA offline scorecard | ✅ Done | `sw.js` + `manifest.webmanifest` + `localStorage` fallback banner |
| **Bonus** | Browser / push notifications for wickets | ✅ Done | Opt-in notification toggle + live wicket toast alerts |

---

## Test Logins

- **Admin account** (seeded automatically on startup; override via `.env` in production):
  - Email: `admin@krikbuzz.live`
  - Password: `Admin@12345` *(or whatever `ADMIN_PASSWORD` is configured on the deployed server)*
- **Fan account**:
  - Click **Sign in → Sign up** in the app (or call `POST /api/auth/signup`). Public signup always assigns role `fan`.

---

## Quick Start (Local)

```bash
# 1. Install dependencies
npm install
npm --prefix server install
npm --prefix client install

# 2. (Optional) copy environment config (see .env.example for all variables)
cp .env.example .env

# 3. Build frontend + backend
npm run build

# 4. Start unified server (serves API + WebSocket + built PWA on http://localhost:3001)
npm start
```

---

## Tests

```bash
# Run unit + contract integration tests (in-memory SQLite, zero external deps)
npm test

# Run only unit tests
npm run test:unit

# Run only contract tests
npm run test:contract

# Run 50-concurrent-client WebSocket fan-out load test (requires server running on :3001)
npm run test:load
```

---

## AI Usage Log

### 1. Build-time AI Assistance
- **Tool used**: Google Antigravity (AI coding assistant).
- **How it was used**: Scaffolded the monorepo structure, TypeScript backend/frontend modules, SQLite + PostgreSQL adapters, unit/contract/load test suites, `Dockerfile`/`render.yaml`, and initial documentation (`README.md`, `ARCHITECTURE.md`, `docs/WALKTHROUGH.md`).
- **Verification & review**: Every file was reviewed for security (server-enforced roles, scrypt hashing, no committed secrets, parameterized SQL, strict numeric grounding), compiled cleanly (`tsc` + `vite build`), verified with **22/22 automated tests**, and load-tested with **50 concurrent WebSocket clients** (`4.34 ms` max fan-out latency). One bug caught by unit tests (obfuscated profanity `f*ck` bypassing regex after stripping `*`) was fixed and re-verified before committing.

### 2. Runtime AI Inside the App
- **Providers supported**: Gemini (`GEMINI_API_KEY`, default `gemini-2.0-flash`), Groq (`GROQ_API_KEY`), OpenRouter (`OPENROUTER_API_KEY`), with a strictly grounded deterministic fallback when no key is set or a request times out.
- **Where AI runs**:
  - `server/src/ai/commentary.ts` — async, non-blocking one-line commentary generated strictly from each ball's JSON.
  - `server/src/ai/ask.ts` — grounded Q&A with explicit refusal gate + `verifyNumbersGrounded()` post-check to prevent hallucinated numbers.
  - `server/src/ai/moderation.ts` — hybrid rule-based + LLM moderation blocking abusive chat messages with HTTP `422`.
  - `server/src/ai/summary.ts` — G2 innings summary producing 3 grounded highlights when an innings completes.

---

## Deployment (Render / Railway / Fly.io)

This repo ships a production multi-stage `Dockerfile` and `render.yaml` Blueprint.

1. Push the repository to GitHub (public repo).
2. Create a new Web Service on **Render** (Blueprint or Docker runtime) or **Railway** / **Fly.io**.
3. Set environment variables (see [.env.example](.env.example)):
   - `JWT_SECRET` — long random string
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` — strong admin credentials
   - `GEMINI_API_KEY` (or `GROQ_API_KEY` / `OPENROUTER_API_KEY`) — optional; falls back cleanly to grounded deterministic generation when unset
   - `DATABASE_URL` — optional PostgreSQL URL (e.g., Neon / Supabase / Render Postgres) for durable cloud persistence across restarts
   - `SIM_INTERVAL_MS=2500` (must stay `<= 3000`)
4. Verify `/api/health` returns `{ "status": "ok" }`, test in an incognito window, and run `BASE_URL=https://<your-live-url> npm run test:load`.

See [ARCHITECTURE.md](ARCHITECTURE.md) for system diagrams, data model, and trade-offs, and [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) for interview prep notes.
