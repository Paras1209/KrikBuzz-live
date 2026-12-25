# Krikbuzz Live

Real-time cricket match centre featuring a continuously simulated `demo` match, sequenced ball-by-ball replay over WebSockets, over-by-over fan predictions with a live leaderboard, rate-limited and AI-moderated fan chat, grounded "Ask the match" Q&A, wicket push notifications, offline scorecard PWA support, and voice input.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, `lucide-react`, `vite-plugin-pwa`
- **Backend:** Node.js (Express 4), native `ws` WebSocket hub, `node:sqlite` (WAL mode), `zod`, `jsonwebtoken`, `scrypt` password hashing
- **AI (Hybrid Server-Side Failover):**
  - Primary (optional free tier): NVIDIA NIM endpoints (`nemotron-3.5-lightning-30b-a3b`, `nemotron-3.5-bolt-e4b`, `nemotron-3.5-super-vl-120b-a12b`, `llama-3.1-nemotron-safety-guard-8b-v3`, `nemotron-3.5-decision-8b`)
  - Fallback: Google Gemini (`@google/genai`, `gemini-3.5-flash-lite`)
  - Final safety net: deterministic local templates, denylist, and SQL-grounded rules

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   Fill in any optional keys you want to enable (see [Environment Variables](#environment-variables)).

3. **Run in development**
   ```bash
   npm run dev
   ```
   The Express API, WebSocket server (`/ws`), ball simulator (`demo`), and Vite frontend all run on `http://localhost:3000`.

4. **Production build & start**
   ```bash
   npm run build
   npm start
   ```

5. **Checks & tests**
   ```bash
   npm run lint
   npm run test:unit
   ```

## Environment Variables (`.env.example`)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | No | `3000` | HTTP and WebSocket port |
| `JWT_SECRET` | Recommended | Ephemeral random secret | HS256 JWT signing secret (`>= 16` chars) |
| `JWT_EXPIRES_IN` | No | `24h` | Token lifetime |
| `ADMIN_EMAIL` | Optional | — | Email for seeded admin account |
| `ADMIN_PASSWORD` | Optional | — | Password for seeded admin account |
| `GEMINI_API_KEY` | Optional | — | Server-side Gemini fallback key |
| `NVIDIA_API_KEY` | Optional | — | Server-side NVIDIA NIM key (`https://build.nvidia.com`) |
| `SIM_ENABLED` | No | `true` | Enables automatic live ball simulator |
| `SIM_BALL_INTERVAL_MS` | No | `3000` | Delivery cadence (`200..10000` ms; default 1 ball / 3s) |
| `SIM_OVERS_PER_INNINGS` | No | `5` | Overs per innings before rolling over |
| `SIM_SEED` | No | — | Optional deterministic PRNG seed |
| `SQLITE_PATH` | No | `krikbuzz.sqlite` | Local SQLite database path |
| `CORS_ORIGINS` | No | `http://localhost:3000,http://localhost:5173` | Allowed CORS origins |

Optional NVIDIA model overrides are also documented in `.env.example`. Never prefix API keys with `VITE_` or commit `.env` or `*.sqlite*` files.

## Test Logins

No default passwords are hardcoded in the repository.

- **Fan account:** Sign up directly via the UI (`/login` → Sign up) or `POST /api/auth/signup`. Public signups always receive `role: "fan"` (any client-supplied `role` is ignored).
- **Admin account (for `POST /api/matches/:id/simulate`):** Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your environment before starting the server. The server idempotently creates or promotes that account to `role: "admin"` on startup.

## Required Contract Endpoints

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/auth/me` | Bearer | Returns the authenticated user |
| `GET /api/matches` | Public | Lists matches including always-live `demo` |
| `GET /api/matches/:id` | Public | Match summary and current-cycle innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` for every ball after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in order, then streams live `{ type: "ball", seq, ... }` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`), locked when over starts, 1 per fan per over |
| `GET /api/matches/:id/predictions/me` | Bearer | Caller's predictions for the match |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked leaderboard (10 pts exact, 3 pts adjacent) |
| `GET /api/matches/:id/chat` | Public | Recent fan chat messages |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`, rate-limited (`5 / 10s`), AI-moderated (`HTTP 422` on abuse) |
| `POST /api/matches/:id/ask` | Bearer | `{ question }` → `{ answer, refused }` grounded strictly in recorded match SQL |
| `POST /api/matches/:id/simulate` | Admin | Emits simulated deliveries (`401` unauthenticated, `403` fan) |

## Feature Status

| Area | Status | Notes |
| --- | --- | --- |
| **M1** Auth & roles | Complete | `scrypt` hashing, `timingSafeEqual`, server-side HS256 JWT & RBAC |
| **M2** Live feed & scoreboard | Complete | Gapless `seq`, legal-ball-only overs, accurate run rate, continuous looping cycles |
| **M3** Realtime & replay | Complete | Native `ws` hub, ring buffer + DB catch-up, de-dup, ping/pong, backpressure shedding |
| **M4** Predictions & leaderboard | Complete | Transactional target locking, unique constraint per fan/over, 10/3 scoring, live WS updates |
| **M5** Fan chat | Complete | Realtime fan-out, `5 / 10s` rate limit (`429`), fast denylist + AI moderation (`422`) |
| **M6** Grounded AI | Complete | Async single-ball commentary (never blocks feed) + SQL-grounded Ask Q&A with refusal guard |
| **M7** Product quality | Complete | Responsive mobile-first UI, dark/light themes, keyboard/ARIA basics, loading/empty/error states |
| **Bonus:** Wicket push notifications | Complete | Browser Notification API alerts with per-delivery de-dup tags |
| **Bonus:** Offline scorecard PWA | Complete | `vite-plugin-pwa` manifest, service worker, offline snapshot caching |
| **Bonus:** Voice "Ask the match" | Complete | Web Speech API microphone input in the Ask panel |

## AI Usage Log

- **Commentary (runtime):** Hybrid failover chain generates a single line from the current delivery payload only, asynchronously after DB commit and WebSocket broadcast. Numeric tokens are verified against the ball facts; any mismatch or outage falls back to a deterministic template.
- **Innings summaries (runtime):** Summarizes 3 recorded innings facts after an innings ends, verifying all numbers against SQL results before saving.
- **Chat moderation (runtime):** Local regex denylist runs first, followed by NVIDIA Safety Guard (if configured), then the general LLM chain. Outages fail open after the denylist check so live chat stays available.
- **Ask the match (runtime):** Unknown-player and rule-based intent guards run before optional NVIDIA Decision screening and LLM intent classification. Final answers are formatted directly from parameterized SQL results so numbers cannot be hallucinated, and unsupported/future-prediction questions return a fixed refusal.
- **Development assistance:** AI coding assistance was used to scaffold and iterate on the TypeScript full-stack codebase, unit tests, browser verification, and documentation; all API contracts, domain math, and security checks were verified against the running server and automated tests.
