# ARCHITECTURE.md — System & Folder Contract

> **Status:** Locked baseline v1.0 · **Date:** 2026-12-21
> **Source of truth for:** tech stack and versions, directory tree, module boundaries, data flow, naming and commit conventions, scale reasoning.
> Interfaces, payloads, DB schema and constants are defined only in `SPEC_API_AND_DATA.md` — do not redefine them here. Scope lives in `PRD.md`; reasons live in `DECISIONS.md` (ADR-xxx).

---

## 1. Principles

1. **The database is the source of truth; WebSocket is a delivery optimisation.** Anything a client sees over WS it can recover over REST.
2. **Live path is sacred.** Storing and broadcasting a ball never waits on AI, chat, scoring side-effects beyond the DB transaction, or any third party.
3. **Stateless API instances.** All shared state is in Postgres/Redis, so instances scale horizontally.
4. **Pure domain logic in `packages/shared`**, no I/O, fully unit-testable.
5. **Grounded AI.** The LLM may phrase; it never originates facts or numbers (§9).
6. **Boring, locked tech.** No library outside §2 without an ADR.

## 2. Tech stack (versions locked)

Version policy: the **major** versions below are locked. Exact minor/patch are pinned by `pnpm-lock.yaml` at scaffold time (Slice 0). No major upgrade without an ADR.

| Layer | Choice | Version | ADR |
|---|---|---|---|
| Runtime | Node.js (LTS) | 22.x | 003 |
| Language | TypeScript, `strict: true` | 5.x | 002 |
| Package manager / monorepo | pnpm workspaces | 10.x | 001 |
| API framework | Express | 5.x | 003 |
| WebSocket | `ws` | 8.x | 007 |
| Validation | Zod | 4.x | 002 |
| DB | PostgreSQL | 16 | 005 |
| DB driver / migrations | `pg` 8.x + `node-pg-migrate` | — | 006 |
| Cache/pubsub/rate-limit | Redis 7 via `ioredis` 5.x | — | 008 |
| Auth | `jsonwebtoken` 9.x (HS256) + `bcrypt` | — | 014 |
| Logging | `pino` 9.x | — | — |
| LLM | Gemini (primary) or Groq via native `fetch`; no vendor SDK | — | 015 |
| Web | React 19 + Vite 7 (SPA) + React Router 7 | — | 004 |
| Web server state | TanStack Query 5 (REST) + custom `useMatchSocket` hook + `useReducer` (live state) | — | 004 |
| Styling | Tailwind CSS 4 | — | 004 |
| Tests | Vitest 3, Supertest, `ws` client, Testing Library, `@axe-core` (a11y checks) | — | 020 |
| Lint/format | ESLint 9 (flat config) + Prettier | — | — |
| Containers | Docker + docker-compose (api ×2, web/proxy, Postgres, Redis); reverse proxy: Caddy or nginx (pick one in Slice 10 and record in ADR-023) | — | 023 |

## 3. System diagram

```
                         ┌──────────────────────────────┐
  Browser (React SPA) ───┤  Reverse proxy / LB (HTTP+WS) │
   REST + WebSocket      └───────┬──────────────┬───────┘
                                 │              │
                        ┌────────▼───────┐ ┌────▼───────────┐
                        │  API instance A │ │ API instance B │   (G1: ≥2 instances)
                        │ routes→services │ │      …         │
                        │ WS Hub (ws)     │ │ WS Hub (ws)    │
                        │ Simulator*      │ │ Simulator*     │   * only the leader runs
                        │ AI workers      │ │ AI workers     │
                        └───┬────────┬────┘ └───┬────────┬───┘
                            │        │          │        │
                     ┌──────▼──┐  ┌──▼──────────▼──┐     │
                     │Postgres │  │ Redis          │     │ HTTPS
                     │ (truth) │  │ pub/sub, locks,│     ▼
                     └─────────┘  │ rate limits    │  LLM provider
                                  └────────────────┘  (Gemini / Groq)
```

## 4. Directory tree (contract)

```
krikbuzz-live/
├─ README.md                      # created during build
├─ package.json                   # root scripts (lint, typecheck, test:*, build)
├─ pnpm-workspace.yaml
├─ tsconfig.base.json
├─ eslint.config.js
├─ .prettierrc
├─ .env.example                   # every var in SPEC §10, no real secrets
├─ docker-compose.yml             # postgres, redis, api-1, api-2, proxy, web
├─ docker-compose.dev.yml         # postgres + redis only for local dev/tests
├─ docs/
│  ├─ PRD.md
│  ├─ ARCHITECTURE.md
│  ├─ SPEC_API_AND_DATA.md
│  ├─ DECISIONS.md
│  └─ TEST_PLAN.md
├─ packages/
│  └─ shared/                     # types, Zod schemas, pure domain logic (no I/O)
│     └─ src/
│        ├─ types.ts              # Ball, Scoreboard, … (SPEC §3)
│        ├─ schemas.ts            # Zod request/response schemas
│        ├─ constants.ts          # SPEC §2
│        ├─ errors.ts             # error codes (SPEC §9)
│        └─ domain/               # formatOvers, computeRunRate, bucketForRuns, scorePrediction,
│                                 # applyDelivery, getPredictionTarget, verifyNumbers
├─ apps/
│  ├─ api/
│  │  ├─ migrations/              # numbered SQL migrations
│  │  ├─ src/
│  │  │  ├─ main.ts               # bootstrap only
│  │  │  ├─ app.ts                # Express app factory (no listen) — used by tests
│  │  │  ├─ config/env.ts         # Zod-validated env (SPEC §10)
│  │  │  ├─ infra/                # db.ts, redis.ts, pubsub/{redis,memory}.ts,
│  │  │  │                        # rate-limiter/{redis,memory}.ts, logger.ts, llm/{gemini,groq,null}.ts
│  │  │  ├─ http/                 # middleware (auth, requireRole, error handler, requestId, bodyLimit)
│  │  │  ├─ modules/
│  │  │  │  ├─ auth/              # routes, service, repo
│  │  │  │  ├─ matches/           # routes, service, repo (match detail/list)
│  │  │  │  ├─ balls/             # ball.service, ball.repo, scoring hook, mappers
│  │  │  │  ├─ simulator/         # generator (pure), loop, leader-lock, admin simulate route
│  │  │  │  ├─ realtime/          # hub, ring-buffer, replay, ws upgrade handler
│  │  │  │  ├─ predictions/       # routes, service, repo, scoring
│  │  │  │  ├─ leaderboard/       # routes, service, repo
│  │  │  │  ├─ chat/              # routes, service, repo
│  │  │  │  └─ ai/                # commentary, ask (intent+executors), moderation, summary, prompts, guards
│  │  │  └─ scripts/              # seed.ts, load-test.ts (50 ws clients), reconnect-test.ts
│  │  └─ test/                    # unit/, integration/, contract/
│  └─ web/
│     ├─ index.html
│     └─ src/
│        ├─ main.tsx
│        ├─ app/                  # router, providers, layout
│        ├─ pages/                # MatchListPage, MatchPage, LoginPage, SignupPage
│        ├─ features/
│        │  ├─ auth/
│        │  ├─ scoreboard/
│        │  ├─ feed/
│        │  ├─ predictions/
│        │  ├─ leaderboard/
│        │  ├─ chat/
│        │  └─ ask/
│        ├─ lib/                  # api client, useMatchSocket, token storage
│        ├─ components/           # shared UI (Button, Spinner, EmptyState, ErrorState, Tabs…)
│        └─ test/
```
Files not shown in this tree must not be created without owner approval (scaffolding/config files required by listed tools excepted).

## 5. Module boundaries (dependency rules)

Layering inside `apps/api/src/modules/<m>`: **routes → service → repo**. Rules:

1. `routes` do HTTP only: parse/validate (Zod from `shared`), call a service, shape the response. No SQL, no business rules.
2. `service` holds business rules and orchestration. May call its own `repo` and **other modules' services** (never another module's repo).
3. `repo` is the only place that runs SQL (parameterised) for its tables. One module owns each table: `auth`→users, `matches`→matches, `balls`→balls, `predictions`→predictions, `chat`→chat_messages, `ai/summary`→innings_summaries.
4. `realtime` depends on `balls` (replay reads) and `infra/pubsub`; **nothing depends on `realtime` except `main.ts`**. Other modules publish through `PubSub`, never touch sockets.
5. `ai` modules depend on `infra/llm` via the `LlmClient` interface only; they are called by services, and never call back into the live path synchronously.
6. `packages/shared` imports nothing from apps. `apps/web` may import only from `packages/shared` (types, schemas, constants, domain) — never from `apps/api`.
7. Web: `pages` compose `features`; `features` never import each other (shared things go to `components` or `lib`).
8. No circular imports (lint rule `import/no-cycle`).

## 6. Data & control flow

### 6.1 Ball lifecycle (the hot path)
1. Producer = simulator tick (leader instance) **or** admin `simulate` call → `BallService.appendBall`.
2. **One DB transaction:** lock `matches` row (`FOR UPDATE`) → read last ball/state → validate delivery → `last_seq + 1` → insert ball with cumulative columns → if over/innings completes: score that over's predictions (INV-08) and, for innings end, mark `innings_complete`/`match_complete` → commit.
3. **After commit:** map to `Ball` JSON → `PubSub.publish("match:<id>:events", {kind:"ball"})` → every instance's hub receives → updates its **ring buffer** → serialises once → sends the same string to every open socket for that match.
4. Fire-and-forget: `CommentaryService.enqueue(ball)`; on over completion publish `over_scored` then `leaderboard`; on innings end `SummaryService.onInningsComplete` (G2).
5. Simulator schedules next tick via drift-corrected timer (`setTimeout` with target timestamps) so the ≤3 s gap holds under load.

### 6.2 Reconnect & replay (walkthrough Q1)
- Client keeps `lastSeq` (in memory + `sessionStorage`). On reconnect it opens `/ws?matchId=<id>&since=<lastSeq>`.
- Server `Hub.attach`: (1) register the socket in "catching-up" state so live events are **buffered**, (2) send `hello`, (3) read missed balls: from the in-memory ring buffer if `since+1` is still inside it, otherwise from Postgres in pages ordered by `seq`, (4) send them ascending, (5) flush buffered live balls, **skipping any `seq ≤ lastSent`**, (6) switch to live mode.
- Because `seq` is gapless and assigned under a row lock, "everything after N" is well-defined; because live events are buffered during replay and de-duplicated, there is no gap and no duplicate. If the buffer overflows during a very long replay, the server closes `1013` and the client retries.
- Client-side safety net: if it ever sees `seq > lastSeq + 1`, it back-fills with `GET /balls?since=lastSeq` and merges by `seq`.

### 6.3 Predictions
`POST predictions` → service takes a transaction with the match row lock → computes `getPredictionTarget` from the last ball → compares with the request → inserts; the unique constraint turns a duplicate/race into `PREDICTION_EXISTS`. Scoring occurs inside `appendBall` for the over-completing ball (same transaction), so a ball and its resulting scores commit together. Leaderboard is an SQL aggregate over scored predictions (ADR-021).

### 6.4 Chat
`POST chat` → auth → validate → `RateLimiter.consume("rl:chat:<match>:<user>", 5, 10000)` → `ModerationService.check` → insert → publish `chat` event → hubs fan out. Moderation runs before persistence; LLM timeout/failure falls back to a local denylist and then allows (ADR-013).

### 6.5 Commentary
Bounded in-process queue (concurrency 4, max 200 pending; overflow → immediate template) per instance. Worker builds the prompt from **that ball's fields only**, calls `LlmClient` with `COMMENTARY_TIMEOUT_MS`, validates (single line, ≤ 160 chars, `verifyNumbers`), writes `commentary`+`commentary_source` to the ball row, publishes a `commentary` event. Any failure → template line. See §9.

### 6.6 Ask the match
Question → intent classifier (LLM JSON with fixed enum; fallback keyword rules if LLM unavailable) → intent executor runs **fixed parameterised SQL** → result object → answer sentence from template (default) or LLM paraphrase of the result object only → `verifyNumbers` against numbers in the result → respond. Unknown intent or unknown entity → refusal. See §9.

### 6.7 Innings summary (G2)
On `innings_complete`, leader-of-that-write instance runs `SummaryService`: gathers stats rows (top scorer, best bowler, fours/sixes, extras, final score) → picks 3 facts deterministically → LLM may phrase each (verified) else template → insert (unique per match/cycle/innings, so double-fire is harmless) → publish `innings_summary`.

## 7. Realtime hub design

- One `Map<matchId, Set<Client>>` per instance. Each `Client` has: `socket`, `state: "catching_up" | "live"`, `lastSent`, `buffer[]`.
- Fan-out serialises each event **once** and reuses the string for all sockets (`socket.send(str)`).
- Backpressure: if `socket.bufferedAmount` exceeds 1 MB → close `1013`.
- Ping/pong heartbeat per SPEC §5; dead sockets are terminated and removed from the map.
- Ring buffer: last `RING_BUFFER_SIZE` balls per match, populated from pub/sub events and from DB on cold start.
- Hub holds **no authoritative state**; restarting an instance loses nothing (clients reconnect with `since`).

## 8. Multi-instance (G1)

- `PUBSUB_DRIVER=redis`: every instance subscribes to `match:<id>:events`; producers publish after commit. `InMemoryPubSub` is the same interface for single-instance dev/tests.
- **Simulator leader election:** `SET sim:leader:<matchId> <INSTANCE_ID> NX PX 6000`, renewed every 2 s; a non-leader polls to acquire. Before each tick the leader verifies it still holds the lock. Even if two ticks ever overlap, INV-01 (row lock) still guarantees gapless `seq`.
- Chat/ask/auth rate limits use the Redis `RateLimiter` so limits hold across instances.
- No sticky sessions required.

## 9. AI subsystem & anti-hallucination (walkthrough Q2)

1. **Closed inputs.** Commentary prompt contains only the serialised fields of one ball (and nothing about other balls/players). Ask uses fixed SQL; the LLM never sees free-form DB access.
2. **LLM does not produce facts for Ask.** It (a) maps a question to one of a fixed set of intents + entity names, and optionally (b) rephrases an already-computed result. All numbers come from SQL.
3. **Number guard.** `verifyNumbers(text, allowed)` extracts every numeric token from model output; each must appear in the allowed set derived from the input data. Fail → template fallback.
4. **Entity guard.** Player names in output must be among names present in the input data; unknown player in a question → refusal.
5. **Refusal path.** `UNSUPPORTED` intent, missing data, or unresolved entity → fixed refusal sentence (no LLM prose).
6. **Templates always available** (commentary, ask answers, summaries) so the product never depends on LLM uptime.
7. **Moderation** prompts return strict JSON `{allowed, category}` parsed with Zod; parse failure → denylist fallback.
8. **Isolation of untrusted text.** Chat text and questions are passed as quoted data inside the prompt with instructions to treat them as data, never as instructions; output is schema-validated.
9. **Timeouts + bounded queues** everywhere (SPEC §10) so AI cannot back-pressure the feed.

## 10. Simulator

- Pure `generateDelivery(state, rng)`; seedable via `SIM_SEED` for reproducible tests.
- Format: 2 innings × `SIM_OVERS_PER_INNINGS` overs, 10 wickets, innings 2 ends when target is passed (A-03). Two fictional 11-player lineups, bowlers rotate by `over % 5` among the last five players (A-16). Crease state (striker, non-striker, next batter) lives in `matches.sim_state`; score state is derived from the last ball.
- Outcome distribution (guideline): dot ~35 %, 1 ~25 %, 2 ~8 %, 3 ~1 %, 4 ~12 %, 6 ~5 %, wide ~5 %, no-ball ~2 %, bye/leg-bye ~2 %, wicket ~5 % (must respect delivery rules in SPEC §3).
- After `match_complete`, the next tick starts `cycle + 1` immediately: innings 1, over 0, `seq` continues (no pause, INV-13).
- Interval `SIM_BALL_INTERVAL_MS` (default 2000, hard maximum 3000).

## 11. Frontend architecture

- Routes: `/` (match list), `/match/:id`, `/login`, `/signup`.
- `MatchPage` layout (mobile-first): sticky **Scoreboard + connection badge** on top; tab bar (**Feed · Predict · Board · Chat · Ask**); on ≥ 1024 px Feed and Chat/Predict sit side by side.
- `useMatchSocket(matchId)`: owns the socket, backoff (500 ms → 10 s cap, full jitter), `lastSeq`, de-dup, gap back-fill, exposes `{status, balls, scoreboard, commentary map, chat events, leaderboard}`.
- Token stored in `localStorage` (`krikbuzz_token`); API client attaches Bearer; 401 → clear token → redirect to `/login`.
- Chat/commentary text rendered as text nodes (React default escaping); no `dangerouslySetInnerHTML`.
- A11y per PRD M7-AC3: `aria-live="polite"` regions for score and incoming messages (throttled), roving tabindex for tabs, labelled inputs, focus management after submit/errors.

## 12. Naming & style conventions

| Thing | Convention |
|---|---|
| Files/folders | `kebab-case` (React components `PascalCase.tsx`) |
| TS identifiers | `camelCase` vars/functions, `PascalCase` types/classes/components, `UPPER_SNAKE` constants |
| JSON fields | `camelCase` |
| DB | `snake_case` tables (plural) and columns |
| Env vars | `UPPER_SNAKE` |
| Error codes / WS `type` / intents | `UPPER_SNAKE` for error codes & intents; `lower_snake` for WS `type` |
| Redis keys / channels | `colon:separated` as in SPEC §8 |
| Tests | `*.test.ts` colocated by layer under `test/unit|integration|contract` |
| Exports | named exports; no default exports except pages/config files that require them |
| Comments | explain *why*; link ADR/INV/AC IDs where a rule comes from |

**Git:** Conventional Commits (`feat(predictions): …`, `fix(realtime): …`, `test:`, `docs:`, `chore:`), one logical change per commit, scope = module name, reference requirement ID in the body (e.g. `Refs: M3-AC3`). Branch per slice: `slice/<n>-<name>`. Never commit `.env` or secrets. Never force-push `main`.

## 13. Scale reasoning — what breaks first at 100,000 fans (walkthrough Q3)

Ordered by expected failure:

1. **WebSocket connections per node & fan-out CPU/memory.** 100k sockets exceed one Node process (file descriptors, per-socket buffers, event-loop time to `send` 100k frames per ball). *Mitigation in design:* serialise once, share the string; run N stateless instances behind an L4/L7 balancer with raised `ulimit`; Redis pub/sub delivers each ball to all instances (G1 proves 2). At ~10–20k sockets per instance, ~5–10 instances.
2. **Reconnect storms (thundering herd).** A network blip makes many clients reconnect at once and ask for replay. *Mitigation:* ring buffer serves recent replays from memory; client full-jitter backoff; `1013` shedding; DB replay paged and indexed on `(match_id, seq)`.
3. **Postgres write/read pressure from chat and leaderboard.** Chat posts and leaderboard aggregates grow with fans. *Path:* move leaderboard to Redis sorted sets, batch/async chat persistence, partition `balls`/`chat_messages`, read replica for REST reads.
4. **LLM cost/latency/quotas.** Commentary is per ball (not per fan) so volume is small, but Ask and moderation scale with fans. *Mitigation:* timeouts + templates, per-user Ask limits, moderation denylist pre-filter, response caching of identical Ask results per ball `seq`.
5. **Redis pub/sub single channel/throughput** is not the first bottleneck (one small message per ball), but it is a single point of failure → managed Redis with failover.

Single-region assumptions and CDN for static assets are noted for README, not built (PRD §7).

## 14. Environments

- **Dev:** `docker-compose.dev.yml` (Postgres, Redis); API/web run via `pnpm dev`; `PUBSUB_DRIVER=memory` allowed.
- **Test:** same compose; integration tests start the app via `createApp()`; LLM = `NullLlmClient`/fake.
- **Prod-like:** `docker-compose.yml` with two API instances and `PUBSUB_DRIVER=redis`. Hosting target is undecided (OPEN-01 in `DECISIONS.md`); the system must run from containers on any host.
