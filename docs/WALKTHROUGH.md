# Krikbuzz Live — Walkthrough Guide

This document explains the core engineering decisions behind **Krikbuzz Live** for the 20-minute technical walkthrough.

---

## 1. How a reconnecting fan gets every missed ball (zero gaps, zero duplicates, strict order)

**Files**: `server/src/ws/hub.ts`, `client/src/useMatchSocket.ts`, `server/src/db/sqlite.ts`

Every ball is stored in the `balls` table with a primary key `(match_id, seq)` where `seq` is a **strictly monotonically increasing integer per match** (never reset even when the `demo` match loops forever — looping increments a separate `cycle` integer so the scoreboard resets cleanly while `seq` keeps rising).

When a fan reconnects to `/ws?matchId=demo&since=lastSeq`:
1. The server creates a `ClientSession` with `replaying = true`, `lastSentSeq = since`, and an empty `replayBuffer = []`, and adds it to the match room immediately.
2. **While replaying from the DB**, any new live ball broadcast by `hub.broadcastBall()` sees `session.replaying === true` and pushes the ball into `session.replayBuffer` instead of dropping it or sending it out of order.
3. The server reads missed balls from the DB (`WHERE match_id = ? AND seq > ? ORDER BY seq ASC`) in batches of 200 and sends each ball with `seq > session.lastSentSeq`, advancing `lastSentSeq`.
4. After DB replay finishes, the server filters `replayBuffer` for `seq > session.lastSentSeq`, sorts ascending by `seq`, and flushes them to the socket.
5. Finally, the server flips `session.replaying = false`. Every future live ball goes straight to the socket only if `ball.seq > session.lastSentSeq`.

**Why no race condition?** Because Node.js is single-threaded between `await` points, flipping `replaying = false` after draining `replayBuffer` happens synchronously without yielding to the event loop. No ball can sneak in between the flush and switching to live mode.

---

## 2. How we stop the AI from inventing stats (and never block the live feed)

**Files**: `server/src/ai/ask.ts`, `server/src/ai/commentary.ts`, `server/src/ai/llm.ts`, `server/src/ai/summary.ts`

We use **four layers of defense**:
1. **Non-blocking async pipeline (M6a)**: `matchService.simulateBall()` commits the delivery to DB and broadcasts `{ type: "ball" }` + `{ type: "scoreboard" }` immediately (<5ms). AI commentary runs fire-and-forget afterward (`attachAsyncCommentary`) and broadcasts a `{ type: "commentary", seq, commentary }` patch when ready. Even a slow or failing LLM can never stall the live feed.
2. **Strict data-only context**: Both commentary and "Ask the match" serialize only exact facts derived from stored ball rows (no external knowledge requested, low temperature `0.2`).
3. **Explicit refusal gate (M6b)**: Out-of-scope queries (weather, ball speed in km/h, DRS, pitch report, odds, player salaries, unrelated trivia) match refusal rules and return a clear refusal immediately — never handed to the LLM to hallucinate. Unmatched queries also refuse rather than guessing.
4. **Post-generation numeric verification guardrail**: `verifyNumbersGrounded(candidate, factsJson)` extracts every integer/decimal token from the LLM's output using regex and verifies every single number exists in the grounded JSON payload. If even one invented number appears (e.g., `"148 km/h"` or `"96m six"`), the LLM response is discarded and replaced with our exact deterministic grounded answer computed from SQLite/Postgres.

---

## 3. How predictions prevent cheating and race conditions

**Files**: `server/src/cricket/predictions.ts`, `server/src/app.ts`, `server/src/service/matchService.ts`

- **Server-side lock**: An over locks the instant its first delivery is recorded (`overStarted[over] === true`), returning HTTP `409 Conflict`.
- **Database uniqueness**: `UNIQUE (match_id, cycle, user_id, innings, over_num)` guarantees a fan cannot submit two predictions for the same over even if they fire 10 parallel requests at the same millisecond.
- **Exact scoring**: When the 6th legal ball completes an over (or the innings ends), unscored predictions for that over are scored atomically: `|predIdx - actualIdx| === 0 → 10 pts`, `=== 1 → 3 pts`, else `0 pts`, and the updated leaderboard is broadcast over WebSocket.

---

## 4. What breaks first at 100,000 concurrent fans (and how to fix it)

Ordered roughly by what hits limits first:

1. **Single Node process file descriptors & RAM / CPU for fan-out**:
   - At 100k open WebSockets, one container runs out of ephemeral memory (~10–50 KB per socket = 1–5 GB+) and single-core event-loop time serializing/writing frames across 100k sockets on every ball.
   - **Fix**: Horizontally shard WS gateway nodes (e.g., 10–20 instances handling 5k–10k sockets each) behind a Layer-4/L7 load balancer, connected by **Redis Pub/Sub** (or NATS/Kafka) so the match writer publishes once and every WS node fans out locally to its own attached sockets.
2. **Thundering herd reconnects & DB reads on deploy/network blip**:
   - If 100k clients disconnect and immediately reconnect with `?since=seq`, `getBallsSince()` triggers 100k simultaneous SQL queries and kills SQLite/Postgres instantly.
   - **Fix**: Client-side exponential backoff + **random jitter**; serve recent replay windows (`last 500 balls`) from an in-memory ring buffer or **Redis Sorted Set / Stream** instead of hitting the primary SQL database; keep Postgres strictly as the system of record.
3. **In-memory chat rate limiter & single-writer DB**:
   - Our `SlidingWindowRateLimiter` lives in process memory — across multiple API instances it stops being global. SQLite only allows one writer at a time and isn't shared across nodes.
   - **Fix**: Move to managed **PostgreSQL** (`DATABASE_URL` is already supported!) with read replicas, and move chat rate-limit counters to **Redis** (`INCR` + `EXPIRE` or Lua sliding window).
4. **LLM rate limits & cost under heavy "Ask the match" traffic**:
   - 100k fans asking `"who is the top scorer?"` would blow through Gemini/Groq RPM limits immediately.
   - **Fix**: Cache normalized factual answers per `(matchId, lastSeq)` in Redis/memory, answer deterministic stat queries directly from computed match state (already zero-LLM!), and generate ball commentary **once per ball** centrally (fan out cached string to all 100k fans).
5. **Network egress & payload size**:
   - Sending full `MatchScorecard` JSON to 100k clients every 2.5s = tens of MB/s.
   - **Fix**: Send compact delta frames (`{ type: "ball", ... }`) over WebSocket and cache immutable static snapshots on a CDN.
