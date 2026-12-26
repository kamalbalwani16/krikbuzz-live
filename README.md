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

## Quick Start (Local)

```bash
# 1. Install dependencies
npm install
npm --prefix server install
npm --prefix client install

# 2. (Optional) copy environment config
cp .env.example .env

# 3. Build frontend + backend
npm run build

# 4. Start unified server (serves API + WebSocket + built PWA on http://localhost:3001)
npm start
```

Default seeded admin (override via env in production!):
- Email: `admin@krikbuzz.live`
- Password: `Admin@12345`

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

## Deployment (Render / Railway / Fly.io)

This repo ships a production multi-stage `Dockerfile` and `render.yaml` Blueprint.

1. Push the repository to GitHub.
2. Create a new Web Service on **Render** (Blueprint or Docker runtime) or **Railway** / **Fly.io**.
3. Set environment variables:
   - `JWT_SECRET` — long random string
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` — strong admin credentials
   - `GEMINI_API_KEY` (or `GROQ_API_KEY` / `OPENROUTER_API_KEY`) — optional; falls back cleanly to grounded deterministic generation when unset
   - `DATABASE_URL` — optional PostgreSQL URL (e.g., Neon / Supabase / Render Postgres) for durable cloud persistence across restarts
   - `SIM_INTERVAL_MS=2500` (must stay `<= 3000`)
4. Verify `/api/health` returns `{ "status": "ok" }` and open the live URL!

See [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) for deep explanations of the replay protocol, AI grounding guardrails, and scaling bottlenecks at 100,000 fans.
