---
area: be
depends_on: []
parallel_with: [002]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/memory/GLOSSARY.md, docs/db-review.md]
---

# Spec 001: Backend TypeScript refactor (behaviour-preserving)

## Goal
Move all of `backend/src` and `backend/scripts` from JS to strict TypeScript, layered as routes → controllers → services → repositories with dependencies wired in one composition root, without changing any behaviour in the frozen baseline in `docs/memory/CONTRACTS.md`. One bug fix is allowed: `GET /api/users/metrics` stops returning 500.

## Acceptance criteria
- [ ] Commit `test(001)` holds the characterization tests. Every one of them passes on the current JS code, except the metrics test (see the next item). They cover every HTTP route and every socket event in CONTRACTS.md "Baseline API": status codes, error messages, response shapes, the cookie set/rotate/clear, the emit targets (self / others / room / target socket) and the host-only guards.
- [ ] The `test(001)` commit also holds `tests/integration/http/users-metrics.test.ts`. It is red on the old code (500) and green after the fix. It covers both paths: (a) no `user_daily_metrics` rows, so `weeklyMinutes` comes from `session_participants`; (b) seeded `user_daily_metrics` rows, so `weeklyMinutes` has `{ date, minutes }` oldest first, with `focusMinutes` summed and `currentStreak` counted. The fix selects `metric_date AS date` and orders by `metric_date`.
- [ ] After the refactor the whole `test(001)` suite passes with no changes to it (`git diff --stat <test-sha>..HEAD -- backend/tests/integration backend/tests/helpers backend/tests/global-setup.ts backend/vitest.config.ts` is empty).
- [ ] `find backend/src backend/scripts -name '*.js'` prints nothing. `backend/src/lib/prisma.js` is deleted.
- [ ] `npm run typecheck` (`tsc --noEmit`, `strict: true`) exits 0 and covers `src`, `scripts`, `tests` and `vitest.config.ts`. Explicit `any` appears only at third-party boundaries, each with a `// shortcut:` comment.
- [ ] Layering, checked by grep (each command prints nothing):
  - `grep -rn "process.env" backend/src backend/scripts | grep -v "src/config.ts"`
  - `grep -rnE "from '\.\./(db|redis|config)(\.ts)?'" backend/src/services backend/src/socket`
  - `grep -rnE "\.query\(" backend/src --include=*.ts | grep -vE "src/(repositories|db)\b"` (only repositories, plus the pool/tx helper in `db.ts`, run SQL; the `/health/db` probe goes through a repository too)
  - `grep -rn "@google/generative-ai" backend/src | grep -v "src/ai/"`
- [ ] Every service and socket handler gets its dependencies through a factory parameter (`createXService({ ...repos, redis, ai, config })`). Only `src/server.ts` (the composition root) constructs the pool, the Redis client, the AI client, the repositories and the services.
- [ ] `src/socket.js` becomes `src/socket/index.ts` (`createSocketServer(httpServer, deps)`, which runs the auth middleware and registers handlers) plus one handler file per concern in `src/socket/handlers/`: `room` (join, leave, phase, close, disconnect), `presence` (status, media, screen-share), `chat`, `reactions`, `questions`, `ai`, `pomodoro`, `signaling`. Handlers call services or the room store. They contain no SQL.
- [ ] The in-memory room state (presence, lurkers, meta, recent messages) lives in a `RoomStore` that `createSocketServer` creates per server instance. It is not module-level state.
- [ ] `src/ai/` exports an `AiClient` interface (`warmup`, `inactivityHint`, `debateChallenge`, `directReply`, `privateReply`, `clearRoomHistory`) and `createGeminiAiClient(apiKey)`. The model (`gemini-2.5-flash`), the system prompts, the context prefix, the per-room and per-user history (20 entries, user text stored without the context prefix) and "return null on error" all stay byte-identical. The unused `generateWelcome` and `clearUserPrivateHistory` are removed.
- [ ] `src/config.ts` loads dotenv once and exports a typed frozen `config`: `databaseUrl` (required), `redisUrl?`, `geminiApiKey?`, `jwtAccessSecret`, `jwtRefreshSecret`, `port` (default 4000), `host` (default `127.0.0.1`), `corsOrigin` (default `http://localhost:3000`), `nodeEnv`. The JWT secrets stay lazily required, as today (a missing secret only fails when a token is signed or verified).
- [ ] Unit tests in `backend/tests/unit/` exist for `authService`, `roomService`, `userService` (including both `getUserMetrics` paths and the streak count), `topicService` and the realtime services (pomodoro pause/resume/cancel state, question upvote toggle, chat AI-trigger rule). They use fake repositories and a fake `AiClient` and touch no DB or Redis.
- [ ] Scripts: `npm test` (vitest run), `npm run typecheck`, `npm run dev` (`tsx watch src/server.ts`), `npm start` (`node src/server.ts`), `npm run db:apply|db:test|db:seed` (each `node scripts/<name>.ts`). `npm start` serves `GET /health` → 200 on `127.0.0.1:4000`.
- [ ] Any bug found beyond the metrics one is listed in `worker_done` and left unfixed (see Open questions for the known list).

## Decisions (Opus's call, override if wrong)
- Test seam: tests boot the real server by dynamically importing `../../src/server` with no extension (`src/server.js` before the refactor, `src/server.ts` after). Before the import they set `HOST=127.0.0.1` and a free `PORT`, then poll `/health`. Because they never import internal modules, they cannot break when files move.
- Gemini is faked at the network boundary: a `globalThis.fetch` stub answers requests to `generativelanguage.googleapis.com` with canned `generateContent` JSON, passes other URLs through, and fails closed (throws) on any unexpected Google request. The SDK calls the global `fetch`, so the same stub fakes both the old module and the new `AiClient`, and tests can assert the request body (model, system prompt, history). Unit tests fake `AiClient` directly.
- Before importing the server, tests set `DATABASE_URL` from `TEST_DATABASE_URL` with `?sslmode=disable` appended, plus `REDIS_URL=TEST_REDIS_URL`, `GEMINI_API_KEY=test-key` and both JWT secrets. dotenv never overrides variables that are already set, so `.env` is never read for these. Why `sslmode=disable`: `db.js` hard-codes `ssl: { rejectUnauthorized: false }`, a local Postgres has no SSL, and the connection-string params override the pool config.
- `vitest.config.ts`: `pool: 'forks'`, `fileParallelism: false` (one shared test DB), and a `globalSetup` that applies `schema.sql` to the test DB (it is idempotent), truncates all tables and runs `FLUSHDB` on Redis db 15. Tests create their own users and rooms with unique emails.
- Nondeterministic values (ids, timestamps, temp ids `msg-…`/`ai-…`/`q-…`/`priv-…`) are asserted by type or prefix, never by value. Randomness and delays: stub `Math.random` in-process for the debate trigger. Wait out real timers ≤ 5 s (cold start 4 s, debate 1.5 s). Use `durationMinutes: 0.01` for pomodoro end. The 10-minute inactivity hint gets unit tests only.
- `npm start` = `node src/server.ts` (Node ≥ 22.18 strips types natively; local Node is 24). So no build step, and `tsx` stays a dev dependency. tsconfig therefore uses `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit` and `module`/`moduleResolution: nodenext`, imports use `.ts` extensions, and `package.json` gets `"engines": { "node": ">=22.18" }`.
- `socket.io-client` counts as approved even though it is not in the pre-approved list, because the plan and `CONVENTIONS.md` both name it for socket tests. `@types/pg` is not approved, so ask for it (see Open questions).
- Socket concerns go beyond the five in the plan (adding `room`, `questions`, `signaling`), because `socket.js` also has them and each must land somewhere with no SQL.
- `routes/topics.js` inline SQL → `topicController` + `topicService` + `topicRepository`, so that topics follow the same layering as the other modules.
- Errors stay `Error` with a numeric `status` (a small `HttpError` class is fine). Controllers keep the same status → response mapping.
- Leave `backend/prisma/`, `prisma.config.ts`, the Prisma dependencies and `schema.sql` alone (DB review D7 decides). tsconfig does not include `prisma.config.ts`.
- `ssl: { rejectUnauthorized: false }` stays in the pool config to preserve behaviour. It is listed as a bug below.

## Scope
- May edit: `backend/src/**`, `backend/scripts/**`, `backend/tests/**`, `backend/package.json`, `backend/package-lock.json`, `backend/tsconfig.json`, `backend/vitest.config.ts`, `backend/.env.example` (add the `TEST_*` vars, nothing else)
- Must not touch: `backend/schema.sql`, `backend/prisma/**`, `backend/prisma.config.ts`, `backend/.env`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(001)` first; tests are read-only after that commit. These are characterization tests, so they pass on the old code. The metrics test is the one that starts red.
- `backend/vitest.config.ts`, `backend/tests/global-setup.ts`
- `backend/tests/helpers/boot.ts` (env + free port + dynamic import `../../src/server` + wait for `/health`), `helpers/gemini-fetch.ts` (fetch stub), `helpers/fixtures.ts` (register user, create room, SQL seed via `pg`), `helpers/socket.ts` (connect `socket.io-client` with `transports: ['websocket']`, `waitFor(event)`, `expectNoEvent`)
- `backend/tests/integration/http/{health,auth,rooms,users,users-metrics,topics}.test.ts`
- `backend/tests/integration/socket/{handshake,room,presence,chat,reactions,questions,ai,pomodoro,signaling,close}.test.ts`
- Added in the refactor commits (new tests are allowed, existing ones never change): `backend/tests/unit/*.test.ts`
- Runner setup: dev dependencies `typescript`, `tsx`, `vitest`, `supertest`, `socket.io-client`, `@types/node`, `@types/express`, `@types/supertest`, `@types/jsonwebtoken`, `@types/bcryptjs`, `@types/cookie-parser`, `@types/cors` (`@types/pg` after the ask)

## Contract changes
- Added the "Baseline API (spec 001, frozen for the TS refactor)" section to `docs/memory/CONTRACTS.md`: every HTTP route and socket event, status `implemented`. The only behaviour change: `GET /api/users/metrics` goes from 500 to 200.

## Boundaries
- Always: run `npm test` and `npm run typecheck` before reporting, follow `docs/memory/CONVENTIONS.md`, keep every SQL statement, message string and emit target identical (moving them is fine), smallest diff that passes. Tests only ever touch `TEST_DATABASE_URL` and `TEST_REDIS_URL`.
- Ask first (via `orca orchestration ask`): `@types/pg` or any other dependency not listed above, schema changes, edits outside scope, a characterization test that cannot pass on the old code, any contract entry that looks wrong.
- Never: change behaviour beyond the metrics fix, fix other bugs, edit or delete tests after the `test(001)` commit, write `docs/memory` or `docs/specs`, point tests at the `.env` database, commit secrets, push or merge.

## Open questions
- `@types/pg` is not pre-approved. Default: the worker asks at the start. If refused, add a minimal `src/types/pg.d.ts` covering `Pool`, `PoolClient` and `QueryResult`.
- Known bugs to keep as they are and list (user decides on later specs): anonymous questions leak `senderUserId` in `room:joined.questions`. `chat:new` uses a temp id (`msg-…`), so `reaction:send` on a live message fails silently. Async socket handlers have no try/catch, so a DB error means an unhandled rejection. HTTP `POST /close` does not notify sockets, and socket `room:close` does not set `left_at`. `PUT /profile` cannot clear a field. `ssl` is forced on in the pool. `docs/db-review.md` names the route `/api/users/me/metrics`, but the real path is `/api/users/metrics`.

## Commands
- Prereq (once): Postgres and Redis running locally; `createdb -h 127.0.0.1 education_online_test` if missing; `cd backend && npm install`
- Test: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test && npm run typecheck`
- Run: `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start` then `curl -s http://127.0.0.1:4000/health`

## Playwright
None (no UI).

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; proof that the characterization tests pass on the old code (the run output at the test commit, with only the metrics test failing); the test output re-run by the worker lead (command + pass/fail counts)
- Output of the grep checks in the acceptance criteria, `npm run typecheck`, and the `npm start` + `/health` check
- Bugs found (not fixed), open issues, assumptions

## Failure semantics
A non-zero test exit, or a test changed after the red commit, means the task failed (not a deliverable).
