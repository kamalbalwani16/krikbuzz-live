# Krikbuzz Live — Architecture

This document describes the system architecture, data model, real-time replay protocol, AI grounding pipeline, and key engineering trade-offs for **Krikbuzz Live**.

---

## 1. System Diagram

```mermaid
flowchart LR
    Fan["Mobile / Desktop Browser\n(React + Vite + Tailwind PWA)"]
    SW["Service Worker (sw.js)\nOffline Scorecard + Wicket Alerts"]
    Admin["Admin Client\n(Bearer Admin JWT)"]

    subgraph Server["Node.js 24 Unified Server (Express + native ws)"]
        API["REST API\n/api/health, /auth, /matches,\n/balls, /predictions, /chat, /ask, /simulate"]
        RL["Sliding-Window Rate Limiter\n(5 msgs / 10s per user & match)"]
        Mod["Hybrid Moderation\n(Rules + LLM → HTTP 422)"]
        Hub["MatchWebSocketHub\n/ws?matchId=<id>&since=<seq>\n(Buffer-during-replay + 1x JSON fan-out)"]
        Sim["Ball Simulator\n(always-live match id: demo,\nevery 2.5s, loops forever)"]
        Svc["MatchService\n(per-match write lock, scoring,\nscorecard computation)"]
        AI["AI Layer\nCommentary / Ask / Summary\n+ Numeric Verification Guardrail"]
    end

    DB[("Persistent Storage\nSQLite (node:sqlite WAL)\nor PostgreSQL (DATABASE_URL)")]
    LLM["LLM Provider\nGemini / Groq / OpenRouter\n(grounded fallback if unset)"]

    Fan <--> SW
    Fan -->|"REST + Bearer JWT"| API
    Fan <-->|"WebSocket /ws"| Hub
    Admin -->|"POST /simulate"| API

    API --> RL --> Mod --> DB
    API --> Svc
    Sim --> Svc
    Svc -->|"Atomic tx (ball + match state)"| DB
    Svc -->|"Immediate broadcast (<5ms)"| Hub
    Svc -.->|"Fire-and-forget async"| AI
    AI --> LLM
    AI -->|"Commentary / Summary patch"| DB
    AI --> Hub
```

---

## 2. Reconnect & Replay Sequence Diagram (M3)

Every delivery has a strictly monotonically increasing integer `seq` per match. Even when the `demo` match loops forever after match completion, `seq` **never resets** — only a separate `cycle` integer increments so the scoreboard starts fresh while replay remains unbroken.

```mermaid
sequenceDiagram
    participant C as Reconnecting Client
    participant H as MatchWebSocketHub
    participant DB as SQLite / Postgres
    participant S as MatchService (Live Ball)

    C->>H: Connect /ws?matchId=demo&since=10
    Note over H: Register session with<br/>replaying = true, lastSentSeq = 10,<br/>replayBuffer = []
    H->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 10 ORDER BY seq ASC
    S-->>H: New live ball arrives (seq = 13)
    Note over H: replaying === true →<br/>buffer seq 13 in replayBuffer
    DB-->>H: Returns missed balls [11, 12]
    H->>C: { type: "ball", seq: 11 }
    H->>C: { type: "ball", seq: 12 }
    Note over H: Flush replayBuffer filtered by<br/>seq > lastSentSeq (ASC),<br/>then set replaying = false
    H->>C: { type: "ball", seq: 13 }
    H->>C: { type: "connected", lastSeq: 13 }
    S-->>H: Next live ball (seq = 14)
    H->>C: { type: "ball", seq: 14 }
```

Because Node.js executes synchronously between `await` boundaries, draining `replayBuffer` and flipping `replaying = false` happens atomically with zero dropped or duplicated deliveries.

---

## 3. Data Model

Both **SQLite** (`server/src/db/sqlite.ts`) and **PostgreSQL** (`server/src/db/postgres.ts`) implement the exact same `Database` repository interface (`server/src/db/types.ts`) with identical constraints and indexes.

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : submits
    MATCHES ||--o{ BALLS : records
    MATCHES ||--o{ PREDICTIONS : hosts
    MATCHES ||--o{ CHAT_MESSAGES : contains
    MATCHES ||--o{ INNINGS_SUMMARIES : summarizes

    USERS {
        text id PK
        text email UK
        text name
        text role "CHECK IN ('fan','admin')"
        text password_hash "scrypt salt:hash"
        text created_at
    }

    MATCHES {
        text id PK "e.g. 'demo'"
        text title
        text team_a
        text team_b
        int total_overs
        text status "live | innings_break | completed"
        int current_cycle "increments on demo loop"
        int last_seq "monotonic forever"
        text created_at
    }

    BALLS {
        text match_id PK,FK
        int seq PK "monotonic per match"
        int cycle "match loop generation"
        int innings "1 or 2"
        int over_num "1-indexed"
        int ball_in_over "1..6 legal position"
        bool is_legal "false for wide/noball"
        int runs_off_bat
        int extras
        int total_runs
        text extra_type "none|wide|noball|bye|legbye"
        bool is_wicket
        text wicket_type
        text dismissed_batter
        text batter
        text non_striker
        text bowler
        int score_after_runs
        int score_after_wickets
        text overs_display "e.g. 1.4"
        text label "0,1,2,4,6,W,1wd,nb"
        text commentary
        text commentary_source
        text created_at
    }

    PREDICTIONS {
        text id PK
        text match_id FK
        int cycle
        text user_id FK
        text user_name
        int innings
        int over_num
        text bucket "CHECK IN ('0-5','6-10','11+')"
        int actual_runs
        text actual_bucket
        int points "10 exact, 3 adjacent, 0 miss"
        bool scored
        text created_at
    }

    CHAT_MESSAGES {
        text id PK
        text match_id FK
        text user_id
        text user_name
        text user_role
        text text
        text created_at
    }

    INNINGS_SUMMARIES {
        text id PK
        text match_id FK
        int cycle
        int innings
        text batting_team
        text score
        text overs
        text highlights_json "array of 3 highlights"
        text source
        text created_at
    }

    PUSH_SUBSCRIPTIONS {
        text id PK
        text endpoint UK
        text subscription_json
        text user_id
        text created_at
    }
```

### Key Constraints & Indexes
- `balls`: `PRIMARY KEY (match_id, seq)` + `INDEX (match_id, cycle, seq)` for fast replay (`seq > ?`) and scorecard calculation for the current cycle.
- `predictions`: `UNIQUE (match_id, cycle, user_id, innings, over_num)` enforces **one prediction per fan per over** even under concurrent requests, plus `INDEX (match_id, cycle, innings, over_num, scored)` for fast end-of-over scoring.
- `innings_summaries`: `UNIQUE (match_id, cycle, innings)` prevents duplicate G2 summaries per innings.
- `users`: `CHECK (role IN ('fan', 'admin'))` and `UNIQUE (email)`. Public signup ignores any client-provided `role` and always writes `'fan'`.

---

## 4. AI Grounding & Non-Blocking Pipeline (M6 + G2)

1. **Non-blocking ball commentary (`server/src/ai/commentary.ts`)**: `MatchService.simulateBall()` commits the delivery atomically and broadcasts `{ type: "ball" }` + `{ type: "scoreboard" }` immediately (<5ms). Commentary runs fire-and-forget afterwards and patches `balls.commentary` + emits `{ type: "commentary", seq, commentary, source }`.
2. **Ask the match (`server/src/ai/ask.ts`)**: Computes structured facts solely from stored ball records. Out-of-scope queries (weather, ball speed, DRS, odds, salaries, unrelated trivia) and unmatched questions return an explicit refusal.
3. **Numeric verification guardrail (`verifyNumbersGrounded` in `server/src/ai/llm.ts`)**: Every integer/decimal extracted from an LLM response must exist in the grounded JSON facts payload; otherwise the LLM response is rejected and replaced with the deterministic DB-derived answer.
4. **Hybrid chat moderation (`server/src/ai/moderation.ts`)**: Fast deterministic profanity/slur/harassment/obfuscation/spam rules run first (0ms), followed by optional LLM classification. Abusive messages are blocked with HTTP `422`.
5. **Deterministic fallback**: When no LLM API key (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`) is configured or a provider times out, the app remains 100% functional using grounded rule-based outputs.

---

## 5. Key Trade-offs

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| **Deployment topology** | Single Node.js service serving `/api/*`, `/ws`, and built React SPA | Separate Vercel frontend + backend API | Eliminates cross-origin WS/CORS issues and simplifies free-tier hosting; trade-off is coupling UI releases with API releases. |
| **Database** | Built-in `node:sqlite` (WAL) default + optional `pg` via `DATABASE_URL` | Postgres-only (Prisma/Drizzle) | Zero-config local dev & instant in-memory contract tests with seamless Postgres upgrade for durable cloud prod; trade-off is maintaining two thin SQL adapters. |
| **Auth tokens** | Stateless HS256 JWT + `crypto.scrypt` salted hashes | Session store in DB/Redis | Zero extra dependencies and fast verification without DB lookup per request; trade-off is no instant server-side token revocation list. |
| **WebSocket library** | Native `ws` | Socket.IO | Direct control over `/ws?matchId=<id>&since=<seq>` contract, minimal frame overhead, and single JSON serialization across all clients; trade-off is implementing ping/pong + reconnect backoff manually. |
| **Rate limiting** | In-memory sliding window (5 msgs / 10s) | Redis Lua rate limiter | Zero extra infrastructure for single-instance deployment; trade-off is counters are per-process and must move to Redis when scaling horizontally. |
| **Demo match looping** | Separate `cycle` column + forever-monotonic `seq` | Resetting `seq` to 1 on loop | Guarantees reconnecting clients always get strictly increasing `seq` with zero collisions; trade-off is filtering scorecard queries by `current_cycle`. |
| **Over prediction lock** | Server-side check + DB `UNIQUE` constraint | Client-only disable button | Prevents race-condition double picks and late submissions via API; returns `409 Conflict`. |

---

## 6. What Breaks First at 100,000 Fans

1. **Single-process WebSocket memory & CPU fan-out**: Shard WS gateways (10–20 instances × 5k–10k sockets) connected via **Redis Pub/Sub** (or NATS/Kafka) so the match writer publishes once per ball.
2. **Reconnect thundering herd hitting SQL**: Add client reconnect jitter and serve the recent replay window (last 500 balls) from a Redis Stream/Sorted Set or in-memory ring buffer instead of querying SQL 100k times.
3. **In-memory rate limiter & SQLite single-writer lock**: Switch to managed **PostgreSQL** (`DATABASE_URL` already supported) and move chat rate-limit counters to Redis.
4. **LLM rate limits & cost**: Cache normalized "Ask the match" answers per `(matchId, lastSeq)` and generate commentary once per ball centrally.
5. **Egress bandwidth**: Replace full `MatchScorecard` broadcasts with compact delta frames and CDN-cache static snapshots.

See [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) for concise interview talking points.
