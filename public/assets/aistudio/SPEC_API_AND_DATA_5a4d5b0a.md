# SPEC_API_AND_DATA.md — Interfaces, Schemas & Invariants

> **Status:** Locked baseline v1.0 · **Date:** 2026-12-21
> **Source of truth for:** request/response payloads, WebSocket protocol, DB schema, constants, error codes, function signatures, invariants.
> **Locked-signature policy:** Everything in this file is locked. Do not rename, reorder, retype, or remove anything here without explicit owner approval; when approved, update `PRD.md`, `ARCHITECTURE.md`, `TEST_PLAN.md` and add/modify an ADR in the same commit. Additive, non-breaking fields are also changes and need approval.
> Items marked **(contract)** come from the competition brief and the organisers' tests use them. Items marked **(A-xx)** are our assumptions (see `DECISIONS.md`).

---

## 1. Conventions

- Base path `/api`. JSON only (`Content-Type: application/json`). Max request body **10 KB** (A-15).
- JSON keys **camelCase**. Timestamps in REST: ISO-8601 UTC strings. Timestamp `ts` in `Ball` is **epoch milliseconds** (server publish time).
- IDs: users/predictions/chat/summaries are UUID v4 strings; match id is a text slug (`"demo"`).
- Auth: `Authorization: Bearer <jwt>`. JWT HS256, claims `{sub: userId, role, iat, exp}`, lifetime `JWT_EXPIRES_IN` (default 24h).
- **Error envelope** (all non-2xx REST responses) (A-11):
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "human readable", "details": [ { "path": "bucket", "issue": "..." } ] } }
  ```
  `details` optional. `429` responses also carry `Retry-After` (seconds).
- Unknown JSON body keys are stripped silently (never trusted).
- Request id: `X-Request-Id` accepted or generated, echoed in response and logs.

## 2. Constants (single source of truth)

| Name | Value | Notes |
|---|---|---|
| `OVER_LEGAL_BALLS` | 6 | A-02 |
| `WICKETS_PER_INNINGS` | 10 | innings ends at 10 wickets |
| `INNINGS_PER_MATCH` | 2 | A-03 |
| `BUCKETS` | `"0-5"`, `"6-10"`, `"11+"` | (contract) runs 0–5 → `"0-5"`, 6–10 → `"6-10"`, ≥11 → `"11+"` |
| `POINTS_EXACT` | 10 | (contract) |
| `POINTS_ADJACENT` | 3 | (contract; adjacency = A-04) |
| `CHAT_MAX_LEN` | 280 | |
| `CHAT_RATE_LIMIT` | 5 messages / 10 000 ms, per (user, match), sliding window | (contract) |
| `ASK_MAX_LEN` | 300 | |
| `ASK_RATE_LIMIT` | 10 / 60 000 ms per user | A-15 |
| `AUTH_RATE_LIMIT` | 10 / 60 000 ms per IP on signup+login | A-15 |
| `FANOUT_DEADLINE_MS` | 1000 | (contract) hard budget; internal p99 target 300 |
| `SIM_MAX_INTERVAL_MS` | 3000 | (contract: ≥1 ball per 3 s) |
| `BALLS_PAGE_DEFAULT` / `BALLS_PAGE_MAX` | 1000 / 5000 | `GET balls` |
| `WS_PING_INTERVAL_MS` | 20 000 | |
| `RING_BUFFER_SIZE` | 200 balls per match per instance | |
| `LEADERBOARD_SIZE` | 50 | |
| `PASSWORD` | 8–72 chars | bcrypt cost 12 |
| `NAME` | 1–50 chars after trim | |

## 3. Domain types (TypeScript, in `packages/shared`)

```ts
type Role = "fan" | "admin";
type Bucket = "0-5" | "6-10" | "11+";
type ExtraType = "wide" | "no_ball" | "bye" | "leg_bye";
type WicketKind = "bowled" | "caught" | "lbw" | "run_out" | "stumped";

interface User { id: string; email: string; name: string; role: Role; createdAt: string }

interface Scoreboard {
  innings: 1 | 2;
  runs: number;            // innings total after this ball
  wickets: number;         // 0..10
  legalBalls: number;      // legal deliveries so far in the innings
  overs: string;           // "3.4" = 3 overs + 4 legal balls ; formatOvers(legalBalls)
  runRate: number;         // runs / (legalBalls/6), 2 dp; 0 when legalBalls = 0
  target: number | null;   // innings 2 only: firstInningsRuns + 1
  inningsComplete: boolean;
  matchComplete: boolean;  // innings 2 complete
}

interface PredictionTarget { innings: 1 | 2; over: number }  // over is 0-based (A-01)

interface Ball {
  type: "ball";
  seq: number;             // per match, starts 1, +1, gapless, never resets (A-17)
  matchId: string;
  cycle: number;           // demo loop counter, starts 1 (A-17)
  innings: 1 | 2;
  over: number;            // 0-based over index (A-01)
  ballInOver: number;      // legal balls completed in this over AFTER this delivery (0..6)
  ballLabel: string;       // `${over}.${ballInOver}` e.g. "3.4"
  legal: boolean;          // false for wide / no_ball
  batter: string;
  bowler: string;
  runsBat: number;         // 0..6 off the bat
  extras: { type: ExtraType | null; runs: number };
  wicket: { kind: WicketKind; playerOut: string } | null;
  totalRuns: number;       // runsBat + extras.runs
  scoreboard: Scoreboard;  // state AFTER this ball
  predictionTarget: PredictionTarget; // next over open for predictions AFTER this ball
  commentary: string | null;           // null until generated
  commentarySource: "llm" | "template" | null;
  ts: number;              // epoch ms when published
}

interface MatchSummary {
  id: string; title: string; teamA: string; teamB: string;
  status: "live";                 // demo is always live (A-03)
  lastSeq: number;
  cycle: number;
  scoreboard: Scoreboard | null;  // null before first ball
  predictionTarget: PredictionTarget;
}
interface InningsSummary { id: string; matchId: string; cycle: number; innings: 1 | 2; highlights: [string, string, string]; source: "llm" | "template"; createdAt: string }
interface ChatMessage { id: string; matchId: string; userId: string; name: string; text: string; createdAt: string }
interface LeaderboardEntry { rank: number; userId: string; name: string; points: number; predictions: number; exact: number }
interface PredictionView { id: string; matchId: string; cycle: number; innings: 1 | 2; over: number; bucket: Bucket; status: "pending" | "scored"; points: number | null; actualRuns: number | null; actualBucket: Bucket | null; createdAt: string }
```

**Delivery rules** (A-01, A-05):
- `legal = extras.type ∉ {wide, no_ball}`.
- Wide: `runsBat = 0`, `extras.runs ≥ 1`. No-ball: `extras.runs ≥ 1` (the penalty run plus any no-ball extras), `runsBat 0..6`. Bye / leg-bye: `runsBat = 0`, `extras.runs 1..4`.
- `wicket` allowed on a legal delivery, or `run_out` on a no-ball, or `run_out`/`stumped` on a wide. A wicket never co-exists with `bye`/`leg_bye` except `run_out`.
- **Over runs** = sum of `totalRuns` of every delivery (legal or not) whose `over` equals that over in that innings.
- An over is complete when its 6th legal ball is stored, or when the innings completes (partial over is then scored with the runs scored).

## 4. REST endpoints

Auth column: `—` public · `U` any logged-in user · `A` admin.

| # | Method & path | Auth | Source |
|---|---|---|---|
| 1 | `GET /api/health` | — | (contract) |
| 2 | `POST /api/auth/signup` | — | (contract) |
| 3 | `POST /api/auth/login` | — | (contract) |
| 4 | `GET /api/auth/me` | U | A-10 |
| 5 | `GET /api/matches` | — | (contract) |
| 6 | `GET /api/matches/:id` | — | A-10 |
| 7 | `GET /api/matches/:id/balls?since=&limit=` | — | (contract) |
| 8 | `POST /api/matches/:id/predictions` | U | (contract) |
| 9 | `GET /api/matches/:id/predictions/me` | U | A-10 |
| 10 | `GET /api/matches/:id/leaderboard` | — | (contract) |
| 11 | `POST /api/matches/:id/chat` | U | (contract) |
| 12 | `GET /api/matches/:id/chat?limit=` | — | A-10 |
| 13 | `POST /api/matches/:id/ask` | U | (contract) |
| 14 | `POST /api/matches/:id/simulate` | A | (contract; semantics A-08) |

No other endpoints may be added (PRD §7).

### 4.1 `GET /api/health` → 200
```json
{ "status": "ok" }
```
Liveness only; no dependency checks; exact body above.

### 4.2 `POST /api/auth/signup` → 201
Request `{ "email": "a@b.com", "password": "min8chars", "name": "Asha" }`
Response `{ "token": "<jwt>", "user": User }`. Email stored lower-cased. Errors: `400 VALIDATION_ERROR`, `409 EMAIL_TAKEN`, `429 RATE_LIMITED`.

### 4.3 `POST /api/auth/login` → 200
Request `{ "email", "password" }` · Response `{ "token", "user" }`. Errors: `400`, `401 INVALID_CREDENTIALS`, `429`.

### 4.4 `GET /api/auth/me` → 200 `{ "user": User }`

### 4.5 `GET /api/matches` → 200
`{ "matches": MatchSummary[] }` — at launch exactly one: `demo`.

### 4.6 `GET /api/matches/:id` → 200
`{ "match": MatchSummary, "inningsSummaries": InningsSummary[] }` (summaries for the current cycle; empty until G2). `404 NOT_FOUND`.

### 4.7 `GET /api/matches/:id/balls?since=<seq>&limit=<n>` → 200
- `since` integer ≥ 0, default 0. `limit` default `BALLS_PAGE_DEFAULT`, max `BALLS_PAGE_MAX`.
- Response `{ "balls": Ball[], "hasMore": boolean }` — every ball with `seq > since`, ascending, up to `limit`. `hasMore=true` means call again with `since = last seq returned`.
- Errors: `400 VALIDATION_ERROR` (non-integer/negative), `404 NOT_FOUND`.

### 4.8 `POST /api/matches/:id/predictions` → 201
Request `{ "innings": 1, "over": 4, "bucket": "6-10" }` (`innings` ∈ {1,2}; `over` integer ≥ 0; `bucket` ∈ BUCKETS).
Response `{ "prediction": PredictionView }` (`status:"pending"`).
Rules (A-06): the server computes the current `predictionTarget`; the request must equal it.
- `(innings, over)` earlier than target (over already started/finished) → `409 PREDICTION_LOCKED`.
- Later than target → `409 PREDICTION_NOT_OPEN`.
- Already predicted that over → `409 PREDICTION_EXISTS` (DB unique constraint is the authority; handle the violation, do not rely on a pre-check).
- Other errors: `400`, `401`, `404`.
- Validation of target and insert occur in one DB transaction holding the match row lock, so a ball cannot slip in between check and insert (INV-07).

### 4.9 `GET /api/matches/:id/predictions/me` → 200
`{ "predictions": PredictionView[] }` — caller's 50 most recent for the match, newest first.

### 4.10 `GET /api/matches/:id/leaderboard` → 200
`{ "leaderboard": LeaderboardEntry[] }` — top `LEADERBOARD_SIZE` by points desc, then exact desc, then earliest first prediction, `rank` 1-based, across all cycles (A-18). Only users with ≥ 1 scored prediction appear. Empty array is valid.

### 4.11 `POST /api/matches/:id/chat` → 201
Request `{ "text": "What a shot!" }` (trimmed, 1–`CHAT_MAX_LEN`).
Response `{ "message": ChatMessage }`.
Order of checks: auth → validation → rate limit → moderation → store → broadcast.
Errors: `400`, `401`, `404`, `422 MESSAGE_BLOCKED`, `429 RATE_LIMITED` (+`Retry-After`). Blocked and rate-limited attempts both consume rate-limit quota.

### 4.12 `GET /api/matches/:id/chat?limit=` → 200
`{ "messages": ChatMessage[] }` — last `limit` (default 50, max 100), ascending by time.

### 4.13 `POST /api/matches/:id/ask` → 200
Request `{ "question": "who is the top scorer?" }` (1–`ASK_MAX_LEN`).
Response `{ "answer": "Kavya Rao is the top scorer with 23 runs off 14 balls.", "refused": false }`.
Refusal: `{ "answer": "I can only answer from this match's recorded data, and I can't answer that.", "refused": true }` (HTTP 200). Errors: `400`, `401`, `404`, `429`.
**Supported intents (closed set; A-14):**

| Intent | Example | Data source |
|---|---|---|
| `CURRENT_SCORE` | "what's the score?" | latest ball scoreboard |
| `RUN_RATE` | "current run rate?" | latest scoreboard |
| `TOP_SCORER` | "who is the top scorer?" | sum `runs_bat` by batter, current cycle (optionally per innings) |
| `TOP_WICKET_TAKER` | "who has the most wickets?" | count wickets credited to bowler (excl. `run_out`) |
| `PLAYER_STATS` | "how many runs has X scored?" | per-player aggregates; unknown player → refusal |
| `BOUNDARIES` | "how many sixes?" | count `runs_bat` = 4 / 6 (optionally per batter) |
| `EXTRAS` | "how many wides?" | sum/count of extras by type |
| `LAST_WICKET` | "who got out last?" | latest ball with wicket |
| `OVER_RUNS` | "runs in over 3?" | sum `total_runs` for that over (0-based, matching `ballLabel`) |
| `LEADERBOARD_TOP` | "who leads the predictions?" | leaderboard #1 |
| `UNSUPPORTED` | anything else | → refusal |

"Current cycle" scoping applies to all match-stat intents (A-17). Numbers in answers come from SQL results only (INV-10).

### 4.14 `POST /api/matches/:id/simulate` → 200 (admin) (A-08)
Request (optional) `{ "balls": 1 }` — integer 1..60, default 1. Persists and publishes that many balls immediately through the normal ball pipeline. Response `{ "emitted": 1, "lastSeq": 1234 }`. Errors: `401`, `403 FORBIDDEN`, `404 NOT_FOUND`, `400`. Does not pause or stop the automatic loop.

## 5. WebSocket protocol

**Endpoint (contract):** `GET /ws?matchId=<id>&since=<seq>` (upgrade). Public, read-only: no token, clients send nothing but pings (A-09).
- `matchId` required; unknown → close `4404`. `since` optional non-negative integer; invalid → close `4400`. **Omitted `since` = live only (no replay).** `since=0` = replay everything (paged internally).
- Server pings every `WS_PING_INTERVAL_MS`; client answers pong (browsers do automatically). No pong within 2 intervals → server terminates the socket.
- Overload/backpressure (client too slow, send buffer over limit, replay buffer overflow) → close `1013`; client reconnects with its last `seq`.

**Server → client messages** (JSON text frames):

| `type` | Payload | When |
|---|---|---|
| `hello` | `{ type, matchId, serverTime, lastSeq }` | immediately after upgrade, before replay |
| `ball` | `Ball` (see §3) | replay first (ascending), then live. **Only `ball` messages carry a `seq` that is a ball sequence**; `seq` strictly increases across `ball` messages on one connection |
| `commentary` | `{ type, matchId, seq, text, source: "llm"\|"template" }` | after a ball's commentary is ready (never re-sends a `ball`) |
| `chat` | `{ type, message: ChatMessage }` | on stored chat message |
| `over_scored` | `{ type, matchId, cycle, innings, over, runs, bucket }` | after an over is scored |
| `leaderboard` | `{ type, matchId, leaderboard: LeaderboardEntry[] }` | after `over_scored` |
| `innings_summary` | `{ type, summary: InningsSummary }` | G2 |

**Reconnect/replay contract (M3-AC3):** on connect with `since=N`, the server sends `hello`, then every ball with `seq > N` in ascending order with no gaps and no duplicates, then live balls. Live balls that arrive during replay are buffered and flushed after, de-duplicated by `seq` (INV-05).

## 6. Database schema (PostgreSQL 16; migrations in `apps/api/migrations`)

```sql
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext NOT NULL UNIQUE,
  name          text   NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
  password_hash text   NOT NULL,
  role          text   NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE matches (
  id                  text PRIMARY KEY,                 -- 'demo'
  title               text NOT NULL,
  team_a              text NOT NULL,
  team_b              text NOT NULL,
  overs_per_innings   smallint NOT NULL CHECK (overs_per_innings BETWEEN 1 AND 20),
  cycle               integer  NOT NULL DEFAULT 1,
  last_seq            integer  NOT NULL DEFAULT 0,      -- seq allocator, guarded by row lock
  sim_state           jsonb    NOT NULL DEFAULT '{}',   -- strikerIdx, nonStrikerIdx, nextBatterIdx only
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE balls (
  match_id            text    NOT NULL REFERENCES matches(id),
  seq                 integer NOT NULL,
  cycle               integer NOT NULL,
  innings             smallint NOT NULL CHECK (innings IN (1,2)),
  over                smallint NOT NULL CHECK (over >= 0),
  ball_in_over        smallint NOT NULL CHECK (ball_in_over BETWEEN 0 AND 6),
  legal               boolean NOT NULL,
  batter              text NOT NULL,
  bowler              text NOT NULL,
  runs_bat            smallint NOT NULL CHECK (runs_bat BETWEEN 0 AND 6),
  extra_type          text CHECK (extra_type IN ('wide','no_ball','bye','leg_bye')),
  extra_runs          smallint NOT NULL DEFAULT 0 CHECK (extra_runs >= 0),
  wicket_kind         text CHECK (wicket_kind IN ('bowled','caught','lbw','run_out','stumped')),
  player_out          text,
  total_runs          smallint NOT NULL,
  innings_runs        integer  NOT NULL,                -- cumulative after this ball
  innings_wickets     smallint NOT NULL,
  innings_legal_balls integer  NOT NULL,
  innings_complete    boolean  NOT NULL DEFAULT false,
  match_complete      boolean  NOT NULL DEFAULT false,
  target              integer,                          -- innings 2 only
  commentary          text,
  commentary_source   text CHECK (commentary_source IN ('llm','template')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);
CREATE INDEX balls_over_idx ON balls (match_id, cycle, innings, over);

CREATE TABLE predictions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id),
  match_id    text NOT NULL REFERENCES matches(id),
  cycle       integer  NOT NULL,
  innings     smallint NOT NULL CHECK (innings IN (1,2)),
  over        smallint NOT NULL CHECK (over >= 0),
  bucket      text NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  points      smallint,                                 -- null until scored
  actual_runs smallint,
  scored_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT predictions_one_per_over UNIQUE (user_id, match_id, cycle, innings, over)
);
CREATE INDEX predictions_unscored_idx ON predictions (match_id, cycle, innings, over) WHERE scored_at IS NULL;
CREATE INDEX predictions_leaderboard_idx ON predictions (match_id, user_id) WHERE scored_at IS NOT NULL;

CREATE TABLE chat_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   text NOT NULL REFERENCES matches(id),
  user_id    uuid NOT NULL REFERENCES users(id),
  text       text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 280),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_match_time_idx ON chat_messages (match_id, created_at DESC);

CREATE TABLE innings_summaries (                         -- G2
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id    text NOT NULL REFERENCES matches(id),
  cycle       integer  NOT NULL,
  innings     smallint NOT NULL CHECK (innings IN (1,2)),
  highlights  jsonb NOT NULL,                           -- array of exactly 3 strings
  source      text NOT NULL CHECK (source IN ('llm','template')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, cycle, innings)
);
```
Only **allowed** chat messages are stored; blocked ones are logged (category only, no text) (ADR-013).
Seed (migration/startup): match `demo` — title `"Saffron XI vs Indigo XI (Demo)"`, teams `Saffron XI` / `Indigo XI` (fictional, A-16), `overs_per_innings` = `SIM_OVERS_PER_INNINGS`; admin user from env.

## 7. Invariants (must always hold; each has a test in `TEST_PLAN.md`)

| ID | Invariant |
|---|---|
| INV-01 | Per match, `seq` values are exactly 1..`last_seq` with no gaps or duplicates, assigned inside the same transaction that inserts the ball while holding the `matches` row lock. |
| INV-02 | `legal = false` iff `extra_type ∈ {wide, no_ball}`; `innings_legal_balls` increments only on legal balls. |
| INV-03 | `total_runs = runs_bat + extra_runs`; `innings_runs` is the running sum of `total_runs` within (match, cycle, innings). |
| INV-04 | `overs` string = `floor(legalBalls/6) + "." + legalBalls%6`; `runRate = round(runs / (legalBalls/6), 2)`, `0` if `legalBalls = 0`. |
| INV-05 | On any WS connection, `ball` messages have strictly increasing `seq`; no duplicates; replay precedes live. |
| INV-06 | At most one prediction per (user, match, cycle, innings, over) — enforced by the unique constraint. |
| INV-07 | A prediction is accepted only if its (innings, over) equals the current target and no ball of that over exists; check + insert happen under the match row lock. |
| INV-08 | Each prediction is scored exactly once (`scored_at IS NULL` → set atomically, in the transaction that stores the over-completing ball). Score ∈ {0,3,10}. |
| INV-09 | Commentary generation never runs inside the ball transaction and never delays `ball` broadcast; every stored ball ends with non-null commentary (LLM or template). |
| INV-10 | Every number in an `ask` answer, commentary line or summary highlight exists in the data passed to its generator (verified by `verifyNumbers`); otherwise the template fallback is used. |
| INV-11 | A chat message is persisted/broadcast only after rate limit passes **and** moderation allows it. |
| INV-12 | Role `admin` can only come from the env seed; no endpoint can grant it. |
| INV-13 | Simulator emits balls at intervals ≤ `SIM_MAX_INTERVAL_MS` continuously, including across innings and cycle boundaries; `seq` never resets. |
| INV-14 | Exactly one simulator loop is active across all instances (Redis lock with TTL); lock loss stops the loop before the next ball. |
| INV-15 | Passwords, tokens and chat text are never written to logs. |

## 8. Locked function signatures (`packages/shared` unless noted)

```ts
// pure domain (no I/O) — packages/shared/src/domain
formatOvers(legalBalls: number): string;
computeRunRate(runs: number, legalBalls: number): number;                 // 2 dp
bucketForRuns(runs: number): Bucket;
scorePrediction(predicted: Bucket, actual: Bucket): 0 | 3 | 10;           // adjacent = index diff 1
isLegalDelivery(d: Pick<Delivery, "extras">): boolean;
applyDelivery(prev: InningsState, d: Delivery): InningsState;              // returns new cumulative state incl. completion flags
getPredictionTarget(last: LastBallState | null, cfg: { oversPerInnings: number }): PredictionTarget;
verifyNumbers(text: string, allowed: ReadonlySet<number>): boolean;       // every numeric token in text ∈ allowed

// apps/api — interfaces (implementations swappable, signatures fixed)
interface PubSub {
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, handler: (message: string) => void): Promise<() => Promise<void>>;
}                                                                           // RedisPubSub | InMemoryPubSub

interface RateLimiter {
  consume(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; retryAfterMs: number }>;
}                                                                           // Redis sliding window | in-memory

interface LlmClient {
  generateText(args: { system: string; prompt: string; timeoutMs: number }): Promise<string>;
  generateJson<T>(args: { system: string; prompt: string; timeoutMs: number; schema: ZodType<T> }): Promise<T>;
}                                                                           // GeminiClient | GroqClient | NullLlmClient (throws → fallbacks)

// services (apps/api/src/modules/*)
BallService.appendBall(matchId: string, delivery: Delivery): Promise<Ball>;        // allocates seq, persists, scores overs, publishes
BallService.listSince(matchId: string, since: number, limit: number): Promise<{ balls: Ball[]; hasMore: boolean }>;
Simulator.generateDelivery(state: SimState, rng: () => number): Delivery;          // pure
Hub.attach(socket: WebSocket, matchId: string, since: number | null): Promise<void>;
PredictionService.create(userId: string, matchId: string, input: { innings: 1|2; over: number; bucket: Bucket }): Promise<PredictionView>;
ChatService.post(userId: string, matchId: string, text: string): Promise<ChatMessage>;  // throws RateLimited | MessageBlocked
CommentaryService.enqueue(ball: Ball): void;                                        // fire-and-forget, never throws to caller
AskService.answer(matchId: string, question: string): Promise<{ answer: string; refused: boolean }>;
ModerationService.check(text: string): Promise<{ allowed: boolean; category: string | null }>;
SummaryService.onInningsComplete(matchId: string, cycle: number, innings: 1 | 2): Promise<void>;   // G2
```
Pub/sub channel names: `match:<matchId>:events`. Event envelope on the channel: `{ kind: "ball"|"commentary"|"chat"|"over_scored"|"leaderboard"|"innings_summary", payload: <WS message object> }`.
Redis keys: `sim:leader:<matchId>` (leader lock), `rl:chat:<matchId>:<userId>`, `rl:ask:<userId>`, `rl:auth:<ip>`.

## 9. Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Body/query failed schema validation |
| `UNAUTHENTICATED` | 401 | Missing/invalid/expired token |
| `INVALID_CREDENTIALS` | 401 | Wrong email or password |
| `FORBIDDEN` | 403 | Role not allowed |
| `NOT_FOUND` | 404 | Unknown match or route |
| `EMAIL_TAKEN` | 409 | Signup email exists |
| `PREDICTION_EXISTS` | 409 | Fan already predicted that over |
| `PREDICTION_LOCKED` | 409 | Over already started or finished |
| `PREDICTION_NOT_OPEN` | 409 | Over is beyond the current target |
| `PAYLOAD_TOO_LARGE` | 413 | Body > 10 KB |
| `MESSAGE_BLOCKED` | 422 | Moderation rejected the chat text |
| `RATE_LIMITED` | 429 | Auth, chat or ask limit exceeded (`Retry-After` set) |
| `INTERNAL` | 500 | Unexpected error (no internals leaked) |

WebSocket close codes: `4400` bad params · `4404` unknown match · `1013` overload/try again.

## 10. Environment variables (complete list; none other may be added)

| Var | Default | Used by |
|---|---|---|
| `NODE_ENV` | `development` | api |
| `PORT` | `8080` | api |
| `INSTANCE_ID` | random | api (logs, leader lock value) |
| `DATABASE_URL` | — (required) | api |
| `REDIS_URL` | — (required when `PUBSUB_DRIVER=redis`) | api |
| `PUBSUB_DRIVER` | `memory` (dev/tests), `redis` (compose/prod) | api |
| `JWT_SECRET` | — (required, ≥ 32 chars) | api |
| `JWT_EXPIRES_IN` | `24h` | api |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — (required to seed admin) | api |
| `CORS_ORIGINS` | `http://localhost:5173` | api |
| `LLM_PROVIDER` | `none` (`gemini` \| `groq` \| `none`) | api |
| `LLM_MODEL` | provider default set in `.env.example` | api |
| `GEMINI_API_KEY` / `GROQ_API_KEY` | — | api |
| `COMMENTARY_TIMEOUT_MS` | `4000` | api |
| `MODERATION_TIMEOUT_MS` | `2000` | api |
| `ASK_TIMEOUT_MS` | `8000` | api |
| `SIM_ENABLED` | `true` | api |
| `SIM_BALL_INTERVAL_MS` | `2000` (startup fails if > 3000 or < 200) | api |
| `SIM_OVERS_PER_INNINGS` | `5` (1–20) | api |
| `SIM_SEED` | unset (random) | api (tests/repro) |
| `LOG_LEVEL` | `info` | api |
| `VITE_API_BASE_URL` | `/api` | web |
| `VITE_WS_BASE_URL` | derived from page origin | web |
