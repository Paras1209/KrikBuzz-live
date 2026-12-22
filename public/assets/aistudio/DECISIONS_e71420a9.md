# DECISIONS.md — ADR Log, Assumption Register & Open Questions

> **Status:** Baseline v1.0 · **Date:** 2026-12-21
> **Purpose:** Record *why* choices were made so later sessions (human or AI) do not revert or re-litigate them.
> **Rule:** An ADR marked **Accepted** is locked. To change one, the owner must approve; then add a new ADR that **supersedes** it (never edit history), and update the affected docs in the same commit.

Legend: **Brief** = stated in the competition problem statement. **A-xx** = our assumption where the brief is silent (§2). **OPEN-xx** = needs owner input (§3).

---

## 1. ADR log

### ADR-001 — Monorepo with pnpm workspaces
- **Status:** Accepted
- **Context:** Web and API must share types, Zod schemas, constants and pure domain logic (scoreboard, scoring) so the client and server never disagree.
- **Decision:** One repo, `pnpm` workspaces: `packages/shared`, `apps/api`, `apps/web`.
- **Consequences:** Single lockfile, single CI command set. Web may import only from `shared`.

### ADR-002 — TypeScript (strict) everywhere, Zod for validation
- **Status:** Accepted
- **Context:** Contract-heavy project; runtime payloads must match compile-time types.
- **Decision:** `strict: true`; request/response/env validation with Zod schemas in `shared`; types inferred from schemas where possible.
- **Consequences:** No untyped `any` at boundaries; lint forbids `any` without a justification comment.

### ADR-003 — Node.js 22 + Express 5 (not NestJS/FastAPI/Spring)
- **Status:** Accepted
- **Context:** Brief allows any stack. Owner's strongest stack is MERN; WebSocket + REST in one runtime keeps the hub simple.
- **Decision:** Node 22 LTS, Express 5 (native async error propagation), layered modules per ARCHITECTURE §5.
- **Consequences:** No framework DI; services are plain classes/functions wired in `main.ts`/`app.ts`.

### ADR-004 — React 19 + Vite 7 SPA (not Next.js)
- **Status:** Accepted
- **Context:** The product is an authenticated, real-time, client-driven screen; SSR adds nothing for the scoring criteria and adds deployment complexity.
- **Decision:** Vite SPA, React Router 7, TanStack Query for REST, custom socket hook + reducer for live state, Tailwind CSS 4.
- **Consequences:** No SSR/SEO work (Out of Scope). Static build served by the proxy/web container.

### ADR-005 — PostgreSQL 16 (not MongoDB)
- **Status:** Accepted
- **Context:** Need gapless per-match sequence, unique-per-over predictions, atomic scoring, aggregate queries for Ask/leaderboard.
- **Decision:** Postgres with row-level locking and unique constraints as the correctness mechanism.
- **Consequences:** Strong consistency for the hot path; JSONB used sparingly (`sim_state`, `highlights`).

### ADR-006 — Raw SQL with `pg` + `node-pg-migrate` (no ORM)
- **Status:** Accepted
- **Context:** Correctness depends on explicit transactions, `FOR UPDATE`, and handling unique violations; Ask intents are fixed parameterised SQL.
- **Decision:** Hand-written parameterised SQL inside `repo` files; numbered SQL migrations.
- **Consequences:** More SQL, but no ORM magic hiding locks. Repos are the only SQL location.

### ADR-007 — Native WebSocket via `ws` (not Socket.IO)
- **Status:** Accepted
- **Context:** Brief specifies `/ws?matchId=&since=` and JSON messages; tests connect with plain WebSocket clients. Socket.IO's custom protocol would break them.
- **Decision:** `ws` 8.x, hand-rolled hub, heartbeat, backpressure and replay (ARCHITECTURE §7).
- **Consequences:** We own reconnect semantics (done via `since`), which is a stated evaluation focus.

### ADR-008 — Redis for pub/sub, leader lock and rate limits; in-memory adapters behind interfaces
- **Status:** Accepted
- **Context:** G1 requires 2 hub instances with Redis pub/sub; rate limits and simulator leadership must be shared across instances.
- **Decision:** `PubSub` and `RateLimiter` interfaces with Redis and in-memory implementations; `PUBSUB_DRIVER` selects. Leader lock via `SET NX PX`.
- **Consequences:** Single-instance dev/tests need no Redis; production-like runs require it.

### ADR-009 — Gapless per-match `seq` via match-row lock
- **Status:** Accepted
- **Context:** Brief: every ball has an increasing integer `seq`; reconnect needs "everything after N". Sequences/auto-increments can leave gaps on rollback and are global, not per match.
- **Decision:** `matches.last_seq` incremented inside the ball transaction while holding `SELECT … FOR UPDATE` on the match row. `balls` PK is `(match_id, seq)`.
- **Consequences:** Writes per match are serialised (fine: ≥1 ball per few seconds); invariant INV-01 testable. Admin `simulate` and the loop cannot corrupt `seq`.

### ADR-010 — WebSocket is public and read-only; all mutations via REST
- **Status:** Accepted (A-09)
- **Context:** Brief's WS URL has no token parameter and the organisers' load test connects 50 clients to it.
- **Decision:** No auth on `/ws`; clients never send application messages. Chat/predictions/ask go through authenticated REST.
- **Consequences:** Per-user real-time events (e.g. "your prediction scored") are fetched via `GET predictions/me` after a broadcast `over_scored`.

### ADR-011 — Commentary is asynchronous, grounded, with a deterministic template fallback
- **Status:** Accepted (A-13)
- **Context:** Brief: one AI line per ball, from ball data only, never blocking the live feed.
- **Decision:** Ball is committed and broadcast first; a bounded queue generates commentary; output must pass format + `verifyNumbers`; failure/timeout/overflow → template line with `commentarySource: "template"`; delivered via separate `commentary` WS message (never a second `ball` message, which would violate increasing `seq`).
- **Consequences:** Every ball ends with commentary; UI shows balls instantly and fills commentary in.

### ADR-012 — "Ask the match" = intent classification + fixed SQL, LLM never supplies numbers
- **Status:** Accepted (A-14)
- **Context:** Brief: answer from stored data, never invent a number, refuse what data can't answer.
- **Decision:** Closed intent set (SPEC §4.13). LLM only classifies (and optionally paraphrases a computed result); keyword-rule classifier is the fallback. Unknown intent/entity → refusal. Numbers verified with `verifyNumbers`.
- **Consequences:** Narrower question coverage by design; guaranteed grounding. New intents need a spec change.

### ADR-013 — Moderation: LLM classifier with denylist fallback, fail-open on outage
- **Status:** Accepted (A-12)
- **Context:** Brief: AI moderation blocks abuse with HTTP 422. A chat outage because the LLM is down would hurt the live experience more than briefly relying on a denylist.
- **Decision:** `ModerationService` → LLM strict-JSON `{allowed, category}` within `MODERATION_TIMEOUT_MS`; on error/timeout/parse failure use a local denylist/regex check; if that passes, allow and log `moderation_degraded`. Blocked text is not stored; log category only.
- **Consequences:** Rate limit runs before moderation to cap LLM spend. Fail-open is a conscious tradeoff; revisit if abuse appears.

### ADR-014 — Auth: bcrypt + JWT (HS256, 24 h); admin only via env seed
- **Status:** Accepted (A-07)
- **Context:** Brief: Bearer tokens, roles `fan`/`admin` enforced server-side.
- **Decision:** bcrypt cost 12; JWT with `sub`, `role`; admin-only routes re-read role from DB; signup always creates `fan`; admin seeded from `ADMIN_EMAIL`/`ADMIN_PASSWORD` at startup (idempotent).
- **Consequences:** No refresh tokens, no password reset (Out of Scope). Secrets only from env.

### ADR-015 — LLM access: Gemini primary, Groq alternative, `none` for tests; native `fetch`, no SDK
- **Status:** Accepted
- **Context:** Brief allows Gemini/Groq/OpenRouter/Bedrock; free tiers suit the competition; fewer dependencies reduce risk.
- **Decision:** `LlmClient` interface with `GeminiClient`, `GroqClient`, `NullLlmClient`. `LLM_PROVIDER` and `LLM_MODEL` via env; model default recorded in `.env.example` at build time and verified live in Slice 7.
- **Consequences:** Every AI feature must work (via templates) with `LLM_PROVIDER=none`, which is what unit/integration tests use.

### ADR-016 — Simulator: DB-state-driven, leader-elected, continuous, looping, no pauses
- **Status:** Accepted (A-03, A-08, A-16)
- **Context:** Brief: always-live demo match `demo`, ≥1 ball per 3 s, loops forever.
- **Decision:** Next ball derived from last stored ball + `sim_state` under the match lock; leader lock in Redis (or trivially local in memory mode); default 2 s interval (hard cap 3 s, enforced at startup); format 2 innings × `SIM_OVERS_PER_INNINGS` (default 5); fictional teams/players; **no innings/cycle breaks** so the ≤3 s gap is never violated; `POST simulate {balls}` emits extra balls through the same pipeline.
- **Consequences:** Restart-safe (state in DB). First over of each innings has a very short prediction window (see ADR-018).

### ADR-017 — Over/ball numbering and `cycle`
- **Status:** Accepted (A-01, A-02, A-17)
- **Context:** Brief mentions `over` and overs "legal balls only" but not indexing. Because the demo loops forever on one match id and `seq` must keep increasing, we need a way to separate repeats.
- **Decision:** `over` is **0-based** (matches cricket notation `over.ball`, e.g. `3.4` = 4th legal ball of over index 3); over = 6 legal balls; `ballInOver` = legal balls completed after the delivery; `cycle` counter increments each time the demo match restarts; `seq` never resets; match stats, Ask answers and the prediction target are scoped to the current cycle (prediction rows store their `cycle`; the leaderboard accumulates across cycles per A-18).
- **Consequences:** Clients and tests must treat `over` as 0-based. If the organisers' tests expect 1-based, this is the first thing to change (see OPEN-02).

### ADR-018 — Prediction target rule and adjacent-bucket scoring
- **Status:** Accepted (A-04, A-05, A-06)
- **Context:** Brief: "before each over, predict the runs bucket for the next over; locked when the over starts; 10 for the right bucket, 3 for the next one."
- **Decision:** (1) Exactly one **target** over is open: the over after the one currently in progress (rolling to innings 2 over 0, then to the next cycle's innings 1 over 0, when an innings ends). (2) A request must equal the target; earlier → `PREDICTION_LOCKED`, later → `PREDICTION_NOT_OPEN`. (3) "The next one" = **adjacent bucket on either side** (`0-5`↔`6-10`↔`11+`); `0-5` vs `11+` earns 0. (4) Over runs include extras. (5) A partial final over (innings ends early) is scored with runs actually scored.
- **Consequences:** Fans predict during the previous over (≈ 6 balls × interval ≈ 12 s). First over of an innings has a brief window only. Constants live in `constants.ts`, so adjacency direction is a one-line change if the owner reads "next" differently (OPEN-03).

### ADR-019 — Error envelope, status codes, and four client-support endpoints
- **Status:** Accepted (A-10, A-11)
- **Context:** Brief fixes some statuses (422 for moderation) and the endpoint list; UI needs match detail, own predictions, chat history and `me`.
- **Decision:** Uniform `{error:{code,message,details?}}`; 409 for duplicate/locked/not-open predictions; 429 + `Retry-After` for limits; add only `GET /auth/me`, `GET /matches/:id`, `GET /matches/:id/predictions/me`, `GET /matches/:id/chat`.
- **Consequences:** No other endpoints without approval. Contract endpoints behave exactly as in the brief.

### ADR-020 — Test stack and gates
- **Status:** Accepted
- **Decision:** Vitest (unit/integration/contract), Supertest for REST, `ws` client for realtime, Testing Library + axe for UI, a Node script for the 50-client load test and a reconnect test (`apps/api/src/scripts`). Gates defined in `TEST_PLAN.md`.
- **Consequences:** Integration tests need Postgres/Redis from `docker-compose.dev.yml`. AI tests use fakes; live-LLM smoke tests are opt-in.

### ADR-021 — Leaderboard from SQL aggregate (Redis sorted set is the documented scale path)
- **Status:** Accepted (A-18)
- **Context:** Correctness first; aggregate over indexed scored predictions is cheap at competition scale.
- **Decision:** Compute top 50 with SQL on `predictions_leaderboard_idx`; points accumulate across cycles (demo loops forever); recompute after each scored over and push via WS.
- **Consequences:** At 100k fans this is revisited (ARCHITECTURE §13). Not built now.

### ADR-022 — Bonus features deferred
- **Status:** Accepted
- **Context:** Push notifications, offline PWA scorecard, voice Ask are worth +30 but add service-worker, push infrastructure and speech APIs, and risk the mandatory 100 points.
- **Decision:** Do not build or scaffold until M1–M7 and G1–G2 gates pass **and** the owner approves in writing.
- **Consequences:** If approved later, add ADR-02x per feature and extend PRD §3/§5, SPEC and TEST_PLAN first.

### ADR-023 — Containerised deployment; hosting target and proxy undecided
- **Status:** Accepted (A-19) — details OPEN-01
- **Decision:** Dockerfiles per app, `docker-compose.yml` with 2 API instances + Postgres + Redis + reverse proxy (Caddy or nginx; choose one in Slice 10 and amend this ADR). The public live link needed for the organisers' test must run Redis-backed pub/sub only if it runs ≥2 instances; a single instance with `memory` driver is acceptable for the first live deploy.
- **Consequences:** Keep the image runnable on any container host.

### ADR-024 — Engineering guards not in the brief
- **Status:** Accepted (A-15)
- **Context:** Production readiness and cost protection.
- **Decision:** 10 KB body limit; auth rate limit 10/min/IP; ask rate limit 10/min/user; CORS allow-list; Helmet-style security headers; structured logs with request ids.
- **Consequences:** Must not interfere with contract tests (limits generous enough for test usage; auth limit keyed by IP+route).

---

## 2. Assumption register (brief was silent or ambiguous)

| ID | Assumption | Where used | ADR |
|---|---|---|---|
| A-01 | `over` index is 0-based; label `over.ballInOver` | SPEC §3 | 017 |
| A-02 | An over is 6 legal balls | SPEC §2 | 017 |
| A-03 | Demo format: 2 innings × `SIM_OVERS_PER_INNINGS` (default 5), 10 wickets, chase ends when target passed; match is always `status: "live"` | PRD, SPEC §3, ARCH §10 | 016 |
| A-04 | "The next one" bucket = adjacent bucket either side | PRD M4-AC4, SPEC §8 | 018 |
| A-05 | Over runs = all runs added to team total in that over, including extras | SPEC §3 | 018 |
| A-06 | Only the current prediction target over is open; exact-match rule; 409 codes | SPEC §4.8 | 018 |
| A-07 | Admin is seeded from env; signup can only create `fan` | PRD §2, M1 | 014 |
| A-08 | `simulate` body `{balls?: 1..60}` emits extra balls; does not stop the loop | SPEC §4.14 | 016 |
| A-09 | WS is public, read-only, no token | SPEC §5 | 010 |
| A-10 | Four extra client-support endpoints are allowed | SPEC §4 | 019 |
| A-11 | Error envelope and status mapping | SPEC §1, §9 | 019 |
| A-12 | Moderation falls back to denylist and fails open on LLM outage | ARCH §6.4 | 013 |
| A-13 | Commentary falls back to template; delivered as separate `commentary` message | SPEC §5 | 011 |
| A-14 | Ask uses a closed intent set + fixed SQL | SPEC §4.13 | 012 |
| A-15 | Extra guards: body limit, auth/ask rate limits | SPEC §2 | 024 |
| A-16 | Teams and players are fictional | SPEC §6 | 016 |
| A-17 | `cycle` counter separates demo loops; `seq` never resets; stats scoped to current cycle | SPEC §3 | 017 |
| A-18 | Leaderboard accumulates across cycles, top 50 | SPEC §4.10 | 021 |
| A-19 | Deployment is containerised; host not fixed | ARCH §14 | 023 |

## 3. Open questions for the owner (answer before the related slice)

| ID | Question | Needed by | Default if unanswered |
|---|---|---|---|
| OPEN-01 | Which host will serve the public live link (Render, Railway, Fly.io, AWS, other)? Does it allow WebSockets and 2 instances? | Slice 9–10 | Single instance, `memory` pub/sub for first deploy |
| OPEN-02 | Do the organisers' tests expect `over` 0-based or 1-based? (check any sample in the portal/brief) | Slice 2 | 0-based (A-01) |
| OPEN-03 | Confirm "the next one" = adjacent bucket either side (A-04) | Slice 5 | Either side |
| OPEN-04 | Which LLM key do you have (Gemini or Groq)? Provide model name to use | Slice 7 | `LLM_PROVIDER=none` (templates only) |
| OPEN-05 | Do you want to pursue Bonus features after G1/G2? Which one first? | After Slice 11 | Not built |

## 4. Change process

1. Propose the change and affected IDs (AC, INV, A-xx, ADR).
2. Owner approves explicitly in the chat/PR.
3. Add a new ADR (status `Accepted`, `Supersedes: ADR-xxx`), mark the old one `Superseded by ADR-yyy`.
4. Update `PRD.md`, `SPEC_API_AND_DATA.md`, `ARCHITECTURE.md`, `TEST_PLAN.md` in the **same commit**.
5. Update/add tests first (red), then the code.
