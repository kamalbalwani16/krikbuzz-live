<div align="center">

# Krikbuzz Live

**Real-time, mobile-first cricket match centre with AI commentary, strictly grounded Q&A, over predictions, and zero-drop WebSocket replay.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-krikbuzz--live.onrender.com-0f9d58?style=for-the-badge)](https://krikbuzz-live-ickz.onrender.com)
[![Health](https://img.shields.io/badge/API_Health-ok-22c55e?style=for-the-badge)](https://krikbuzz-live-ickz.onrender.com/api/health)
[![Tests](https://img.shields.io/badge/Tests-22%2F22_Passing-0ea5e9?style=for-the-badge)](#tests)
[![WS Load Test](https://img.shields.io/badge/50_Live_Clients-33.8ms_Spread-f59e0b?style=for-the-badge)](#live-benchmarks)

[**Open Live App**](https://krikbuzz-live-ickz.onrender.com) · [**API Health**](https://krikbuzz-live-ickz.onrender.com/api/health) · [**Architecture**](ARCHITECTURE.md) · [**Walkthrough Notes**](docs/WALKTHROUGH.md)

</div>

---

## Why This Stands Out

- **Zero missed balls on reconnect** — Every delivery carries a forever-monotonic `seq` (even when the `demo` match loops via a separate `cycle` counter). Reconnecting clients send `?since=<lastSeq>` and our buffer-during-replay WebSocket hub delivers every missed ball strictly in order *before* live frames.
- **Zero hallucinated stats** — Ball commentary runs asynchronously so the live feed is never blocked. "Ask the match" enforces an explicit refusal gate for out-of-scope questions *and* a post-generation numeric verifier (`verifyNumbersGrounded()`) that rejects any number not present in the stored match JSON.
- **Zero double or late predictions** — Overs lock on the first delivery (`409`), and a database `UNIQUE (match_id, cycle, user_id, innings, over_num)` constraint prevents race-condition duplicate picks.
- **Instant production readiness** — Single-service Docker deployment serving the React PWA, REST API, native `ws` hub, and always-live `demo` simulator (every `2.5s`) backed by **Neon PostgreSQL** and **Gemini**.

---

## Live Benchmarks

| Environment | Concurrent WS Clients | Received | Missing | Latency / Spread | Target |
|---|---:|---:|---:|---|---|
| **Live Render (Internet, Postgres + Gemini)** | 50 | 50 / 50 | 0 | **33.81 ms** spread (`p50: 16.65 ms`, `p95: 31.16 ms`) | `< 1,000 ms` |
| **Local Production Build (SQLite)** | 50 | 50 / 50 | 0 | **4.34 ms** max (`p50: 3.81 ms`, `p95: 4.31 ms`) | `< 1,000 ms` |

Reproduce anytime with:
```bash
BASE_URL=https://krikbuzz-live-ickz.onrender.com npm run test:load
```

---

## Feature Status

| ID | Feature | Status | Implementation Highlight |
|---|---|---|---|
| **M1** | Auth & Roles (`fan` / `admin`) | Done | `crypto.scrypt` salted hashes + HS256 Bearer JWT; signup always enforces `fan`; `/simulate` enforces `401` / `403` / `200` |
| **M2** | Live Feed & Ball-Accurate Scorecard | Done | Monotonic `seq`, legal-balls-only overs, CRR, target, RRR, extras, batting/bowling tables, fall of wickets |
| **M3** | Realtime WS + Reconnect Replay | Done | Native `ws` at `/ws?matchId=<id>&since=<seq>`, single JSON serialization fan-out, buffer-during-replay |
| **M4** | Over Predictions & Live Leaderboard | Done | `0-5` / `6-10` / `11+`, locked at over start (`409`), DB-unique per fan/over (`409`), `10` / `3` / `0` scoring |
| **M5** | Fan Chat (Rate Limit + Moderation) | Done | Sliding window (**5 msgs / 10s → `429`**) + hybrid rule/LLM abuse blocker (**`422`**) |
| **M6** | Non-Blocking AI Commentary & Q&A | Done | Fire-and-forget commentary + grounded "Ask the match" with refusal gate & numeric verification |
| **M7** | Responsive UI, States & A11y | Done | Mobile-first bottom nav + desktop split view, skeletons, empty/error states, Escape close, ARIA roles |
| **G1** | Multi-instance WS via Redis Pub/Sub | Next | Full scaling design documented in [`ARCHITECTURE.md`](ARCHITECTURE.md#6-what-breaks-first-at-100000-fans) |
| **G2** | AI Innings Summary (3 Highlights) | Done | Generated & persisted in `innings_summaries` at innings end, rendered in Scorecard tab |
| **Bonus** | PWA Offline Scorecard | Done | `manifest.webmanifest` + Service Worker (`sw.js`) + `localStorage` fallback & offline banner |
| **Bonus** | Wicket Alerts (Browser / Push) | Done | Opt-in notification toggle + live in-app wicket toast on every `wicket` WS event |

---

## Required API & WebSocket Contract

| Endpoint | Auth | Response / Behavior |
|---|---|---|
| `GET /api/health` | Public | `{ "status": "ok", "db": "...", "llm": "...", ... }` (`GET /healthz` alias included) |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | `{ matches: [...] }` (always includes live match `demo`) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...], lastSeq }` (every ball with `seq > since`, ASC) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed `{ type: "ball", seq, ... }` in order, then streams live events |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET /api/matches/:id/leaderboard` | Public | `{ leaderboard: [...] }` |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; `429` if >5 msgs/10s, `422` if abusive |
| `POST /api/matches/:id/ask` | Public / Bearer | `{ question }` → `{ answer, source, refused }` |
| `POST /api/matches/:id/simulate` | **Admin only** | `401` none, `403` fan, `200` advances match & broadcasts |

---

## Architecture Snapshot

```text
React 18 + Vite + Tailwind PWA (client/)
        │  REST (/api/*) + WebSocket (/ws?matchId=<id>&since=<seq>)
        ▼
Node.js 24 + Express + native ws (server/)
  ├── Always-live Simulator (id: "demo", 2.5s tick, loops forever with monotonic seq)
  ├── MatchWebSocketHub (buffer-during-replay + single-serialization fan-out)
  ├── Hybrid AI Layer (Gemini / Groq / OpenRouter + numeric guardrail + grounded fallback)
  └── Database Adapter (node:sqlite WAL default  •  PostgreSQL via DATABASE_URL)
```

For Mermaid system & sequence diagrams, full ER data model, and engineering trade-offs, see **[`ARCHITECTURE.md`](ARCHITECTURE.md)**.

---

## Test Logins

- **Admin account** *(seeded automatically on startup; override with env vars in production)*:
  - Email: `admin@krikbuzz.live`
  - Password: `Admin@12345` *(or the `ADMIN_PASSWORD` configured on your deployment)*
- **Fan account**:
  - Open **Sign in → Sign up** in the UI, or call `POST /api/auth/signup` (always creates role `fan`).

---

## Quick Start (Local)

```bash
# 1. Install dependencies
npm install
npm --prefix server install
npm --prefix client install

# 2. (Optional) configure environment variables (see .env.example)
cp .env.example .env

# 3. Build client + server
npm run build

# 4. Run unified server at http://localhost:3001
npm start
```

### Tests

```bash
npm test              # 22/22 unit + API/WS contract tests (in-memory SQLite)
npm run test:unit     # Unit tests only (scorecard, predictions, AI guardrails, moderation)
npm run test:contract # Contract integration tests only
npm run test:load     # 50-concurrent-client WebSocket fan-out load test
```

---

## AI Usage Log

### Build-Time AI Tooling
- **Tool**: Google Antigravity (AI coding assistant).
- **Usage**: Helped scaffold the TypeScript monorepo, SQLite + PostgreSQL adapters, WebSocket replay hub, React PWA components, automated tests, Docker/Render config, and documentation (`README.md`, `ARCHITECTURE.md`, `docs/WALKTHROUGH.md`).
- **Verification & Fixes**:
  - Reviewed security invariants (scrypt hashing, server-enforced `fan`/`admin` roles, parameterized queries, no secrets committed).
  - Unit tests caught an obfuscated-profanity gap (`f*ck` bypassed regex after `*` stripping); fixed and re-verified before committing.
  - Caught Render's IPv4 health-probe timeout on deploy; bound server explicitly to `0.0.0.0` and added `/healthz` alias (`5d4eef1`), then verified live on Render + Neon Postgres + Gemini.
  - Verified **22/22 automated tests** and **50/50 live WebSocket clients (`33.81 ms` spread)**.

### Runtime AI Inside Krikbuzz Live
- **Providers**: Supports Gemini (`GEMINI_API_KEY`), Groq (`GROQ_API_KEY`), and OpenRouter (`OPENROUTER_API_KEY`) with a strictly grounded deterministic fallback if unset or timed out.
- **Modules**:
  - `server/src/ai/commentary.ts` — async, non-blocking one-line ball commentary.
  - `server/src/ai/ask.ts` — grounded Q&A with refusal gate + `verifyNumbersGrounded()` post-check.
  - `server/src/ai/moderation.ts` — hybrid rule + LLM chat moderation (`422`).
  - `server/src/ai/summary.ts` — G2 innings summary with 3 grounded highlights.

---

## Deployment

Deployed live via Docker on **Render** + **Neon PostgreSQL** + **Gemini**:
- Live URL: **https://krikbuzz-live-ickz.onrender.com**
- Config files: [`Dockerfile`](Dockerfile), [`render.yaml`](render.yaml), [`.env.example`](.env.example)
- Full walkthrough prep notes: [`docs/WALKTHROUGH.md`](docs/WALKTHROUGH.md)
