# Krikbuzz Live — Architecture

## System Overview

```text
+-----------------------------------------------------------------------+
|  Browser / PWA Client (React 19, Vite, Tailwind v4, Service Worker)   |
|  - Live Scoreboard & Ball Feed  - Predictions & Leaderboard           |
|  - Fan Chat                     - Ask the Match (text + Web Speech)   |
|  - Wicket Push Notifications    - Offline Scorecard Cache             |
+-------------------+-----------------------------------+---------------+
                    | HTTPS / REST (Bearer JWT)         | WebSocket (/ws)
                    v                                   v
+-----------------------------------------------------------------------+
|  Express + Native ws Server (server.ts, port 3000)                    |
|                                                                       |
|  +--------------+  +------------------+  +-------------------------+  |
|  | Auth & RBAC  |  | REST API Router  |  | RealtimeHub (/ws)       |  |
|  | scrypt + JWT |  | /api/* + Zod     |  | Ring buffer + catch-up  |  |
|  +--------------+  +--------+---------+  | seq dedup + ping/pong   |  |
|                             |            +------------+------------+  |
|  +--------------+           v                         ^               |
|  | MatchSim     +--->+--------------+   publish       |               |
|  | (demo loop,  |    | BallService  +---> InMemoryPubSub              |
|  |  1 ball/3s)  |    | + Pred/Chat  |                 |               |
|  +--------------+    +------+-------+                 |               |
|                             |                         |               |
|                             v                         | async         |
|                      +--------------+    +------------+------------+  |
|                      | SQLite (WAL) |    | Hybrid AI Services      |  |
|                      | users, balls |    | - CommentaryService     |  |
|                      | predictions  |    | - SummaryService        |  |
|                      | chat, summ.  |    | - ModerationService     |  |
|                      +--------------+    | - AskService (SQL-only) |  |
|                                          +------------+------------+  |
+-------------------------------------------------------|---------------+
                                                        v
                     +--------------------------------------------------+
                     | Outbound HTTPS Failover Chain                    |
                     | 1. NVIDIA NIM free endpoints (optional key)      |
                     | 2. Gemini gemini-3.5-flash-lite (optional key)   |
                     | 3. Local deterministic templates / rules         |
                     +--------------------------------------------------+
```

## Data Model (SQLite with WAL Mode)

1. **`users`**
   - `id` (PK), `email` (unique, case-insensitive), `name` (1–50 chars), `password_hash` (`scrypt:<salt>:<hash>`), `role` (`'fan' | 'admin'`, default `'fan'`), `created_at`.
2. **`matches`**
   - `id` (PK, seeded with `'demo'`), `title`, `team_a`, `team_b`, `overs_per_innings`, `cycle` (increments automatically after match completion), `last_seq`, `sim_state` (JSON crease indices), `created_at`.
3. **`balls`**
   - Composite PK `(match_id, seq)` guaranteeing strictly increasing gapless sequence numbers per match.
   - Stores `cycle`, `innings` (`1 | 2`), `over_num`, `ball_in_over`, `legal` (`0 | 1`), `batter`, `bowler`, `runs_bat`, `extra_type`, `extra_runs`, `wicket_kind`, `player_out`, `total_runs`, cumulative `innings_runs`, `innings_wickets`, `innings_legal_balls`, `innings_complete`, `match_complete`, `target`, async `commentary` + `commentary_source` (`'llm' | 'template'`), `ts`.
   - Indexed on `(match_id, cycle, innings, over_num)` for fast over scoring and SQL stats queries.
4. **`predictions`**
   - `id` (PK), `user_id` (FK), `match_id` (FK), `cycle`, `innings`, `over_num`, `bucket` (`'0-5' | '6-10' | '11+'`), `points`, `actual_runs`, `scored_at`, `created_at`.
   - `UNIQUE (user_id, match_id, cycle, innings, over_num)` prevents duplicate predictions at the database level.
   - Partial indexes for unscored over settlement and scored leaderboard aggregation.
5. **`chat_messages`**
   - `id` (PK), `match_id` (FK), `user_id` (FK), `text` (1–280 chars), `created_at`.
   - Indexed on `(match_id, created_at DESC)` for fast room history loading.
6. **`innings_summaries`**
   - `id` (PK), `match_id` (FK), `cycle`, `innings`, `highlights` (JSON 3-bullet array), `source` (`'llm' | 'template'`), `created_at`.
   - `UNIQUE (match_id, cycle, innings)` prevents duplicate summaries.

## Real-Time Delivery & Replay Flow

1. Every delivery runs inside a single `BEGIN IMMEDIATE` transaction in `BallService.appendBall`:
   - Reads the latest state, loops into `cycle + 1` if `match_complete = 1`, or starts innings 2 if `innings_complete = 1`.
   - Computes legal ball count, cumulative runs/wickets, over completion, and prediction target atomically.
   - Inserts into `balls`, updates `matches.last_seq`, and scores any pending predictions if the over or innings finished.
2. **After commit**, the ball is published immediately to `InMemoryPubSub` before any AI call runs.
3. `RealtimeHub` serializes each payload once, pushes it into a per-match ring buffer (200 balls), and fans it out to all live sockets. Slow consumers exceeding the 1 MB write buffer are shed (`1013`) so they cannot stall other clients.
4. On reconnect (`/ws?matchId=<id>&since=<seq>`):
   - The client starts in `catching_up` state so incoming live balls are queued in a temporary per-client buffer.
   - Missed balls (`seq > since`) are sent in strict ascending order from the ring buffer (falling back to SQLite when older).
   - Buffered live balls with `seq > lastSent` are flushed in order, deduplicated, and the client transitions to `live`.
5. Async commentary and innings summary generation run fire-and-forget and publish separate update events once ready.

## Hybrid AI & Grounding Architecture

- **`FallbackLlmClient`** iterates enabled providers in priority order and skips providers in cooldown with zero wait.
- **Per-model cooldowns** (`NvidiaNimClient`, `NvidiaSafetyGuard`, `NvidiaDecisionClient`): `30s` on HTTP `429`, `5m` on `401/403`, `20s` on `5xx`, `12s` on timeout/other errors.
- **Commentary:** `nemotron-3.5-lightning-30b-a3b` (`enable_thinking: false`) → `nemotron-3.5-bolt-e4b` → `gemini-3.5-flash-lite` → local ball template. Every number in LLM output is checked against `buildAllowedNumbersFromBall`.
- **Innings summaries:** `nemotron-3.5-super-vl-120b-a12b` → `nemotron-3.5-lightning-30b-a3b` → `gemini-3.5-flash-lite` → template.
- **Moderation:** Instant local denylist → `llama-3.1-nemotron-safety-guard-8b-v3` → `FallbackLlmClient` → fail-open so live chat never stalls during an AI outage.
- **Ask the match:** Unknown-player guard + deterministic rule classifier → optional `nemotron-3.5-decision-8b` (`/v1/systemone`) answerability check → `FallbackLlmClient` intent classification → parameterized SQL query returning exact recorded numbers (or a fixed refusal).

## Key Design Trade-Offs

- **Single-node SQLite (WAL) + in-memory PubSub/rate limiter:** Keeps deployment self-contained with zero external infrastructure and sub-millisecond transactional locking for `seq` ordering and prediction settlement. Trade-off: horizontal scaling across multiple server instances would require moving to PostgreSQL and Redis PubSub/rate limiting.
- **Continuous looping match (`cycle + 1`) vs. terminal "Match Over" screen:** Ensures reviewers and load tests always land on an active live feed with open predictions. The leaderboard stays cumulative across cycles while scoreboard/Ask stats scope to the current cycle.
- **Strict SQL-formatted answers for "Ask the match":** Guarantees zero invented statistics and fast response times, at the cost of a narrower set of supported question shapes (unsupported questions are explicitly refused).
- **Rate-paced async commentary & fail-open moderation (after denylist):** Protects free-tier AI quotas and guarantees live ball delivery and chat stay responsive even during third-party LLM outages.
- **In-memory JWT handling on the client:** Avoids persisting bearer tokens in `localStorage` across sessions while keeping REST calls straightforward with `Authorization: Bearer <token>`.
- **Browser Web Speech API for voice input:** Requires zero backend audio storage or paid transcription endpoints, though availability depends on browser support.
