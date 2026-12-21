---
area: be
depends_on: [004]
parallel_with: [003, 007]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md]
---

# Spec 006: Backend bug fixes

## Goal
Fix the known bugs in the merged TypeScript backend (STATUS.md "Known bugs" plus the integrate report). Add no new endpoint, event or feature. The only contract changes are the ones listed under Contract changes.

## Acceptance criteria
- [ ] **Chat ids.** `chat:send` inserts the `room_messages` row first, then emits `chat:new` with `id` = that row's uuid and `createdAt` = its `created_at` (ISO). If the insert fails (for example `sessionId` is not a uuid), it emits no `chat:new`, logs the error, and the socket stays connected. `reaction:send` with a live `chat:new.id` makes both sockets receive `reaction:new`.
- [ ] **Metrics messagesSent.** `GET /api/users/metrics` returns `messagesSent`, which equals `GET /api/users/profile` `stats.messagesSent` for the same user (checked with 0 and with 2 sent messages). It reuses `repo.stats` and adds no new query.
- [ ] **Last session.** After the host closes a room (over HTTP or the socket), `GET /api/users/last-session` for a member returns `room: null`, or the user's most recent *active* room. The SQL already filters on `sr.status = 'active'`, so this is a regression test that may already be green on the red commit. Say so in worker_done.
- [ ] **Weekly dates.** `weeklyMinutes[].date` is a `'YYYY-MM-DD'` string (matches `/^\d{4}-\d\d-\d\d$/`) on both the `user_daily_metrics` path and the `session_participants` fallback, and does not depend on the server's TZ. The streak count is unchanged.
- [ ] **Cookie clear.** The `refresh_token` Set-Cookie on logout and on refresh failure has no `Max-Age` and contains `Expires=Thu, 01 Jan 1970`. Path, HttpOnly, SameSite and Secure are unchanged. The set-cookie on login/register/refresh still has `Max-Age=604800`.
- [ ] **Seed.** `node scripts/seed.ts`, run twice against the test DB with `DATABASE_URL=<TEST_DATABASE_URL>` (no `?sslmode=disable`) and `NODE_ENV=test`, exits 0 both times. `achievements` then holds `messages_50` with `condition_type = 'contributions'`. `schema.sql` is not changed.
- [ ] **Pool SSL.** `createPool(url, production)` gets `ssl: { rejectUnauthorized: false }` when `production` is true, and no forced `ssl` otherwise. An `sslmode` in the URL still applies, because pg parses it. All 4 callers (`src/server.ts`, `scripts/seed.ts`, `scripts/apply-schema.ts`, `scripts/test-connection.ts`) pass `config.nodeEnv === 'production'`. A plain local URL works, which the seed criterion proves.
- [ ] **Socket errors.** Each async socket handler (`room:phase:set`, `room:close`, `pomodoro:start|pause|resume|cancel`, `chat:send`, plus the pomodoro timer callbacks if they lack a catch) logs DB errors with `console.error` and emits nothing. With a `process.on('unhandledRejection')` spy, the test emits `room:phase:set`, `room:close` and `pomodoro:start` with `roomId: 'not-a-uuid'`. Over 300 ms the spy is never called, the socket is still connected, and a following valid `participant:status` round-trips.
- [ ] **Close parity.** `POST /api/rooms/:roomId/close` by the host makes every socket in the room receive `room:closed` `{ roomId, closedByUserId: host id, message: 'The room host has closed this room.' }`, and removes those sockets from the room: a later `chat:send` from one of them reaches nobody. Socket `room:close` also sets `left_at` on every open `session_participants` row of the room. After either path, `SELECT count(*) … WHERE rs.room_id=$1 AND sp.left_at IS NULL` is 0. The HTTP response and status codes are unchanged.
- [ ] Every existing test passes. Existing tests are edited only as listed under Decisions. `npm run typecheck` exits 0.

## Decisions (Opus's call, override if wrong)
- Chat: persist first with `INSERT … RETURNING id, created_at`, then emit. Not an app-generated uuid. Why: one round-trip of extra latency (about 1 ms locally), no new code path, and the DB stays the source of truth for the id and the time.
- Chat insert failure: no `chat:new`, where today it emits a message that was never saved. Why: the guard rule in CONTRACTS ("fail → emit nothing"), and no ghost messages.
- `messagesSent` comes from `repo.stats(userId).rows[0].messages_sent`, which runs the same 3-subquery stats query as the profile. Why: the plan says reuse. The cost is 2 unused counts.
- Date format is done in SQL with `to_char(metric_date, 'YYYY-MM-DD') AS date` and `to_char(DATE(joined_at), 'YYYY-MM-DD') AS date`, and the repo row types become `date: string`. Why: no JS timezone shift. The streak sort then compares strings (or uses the row order the SQL already gives).
- Seed `messages_50` uses `conditionType: 'contributions'`. Why: it is the closest allowed value, and the schema CHECK stays untouched (plan).
- SSL is passed in explicitly as `createPool(connectionString, production: boolean)`, so `db.ts` does not read env. Why: the composition-root convention.
- Socket errors: use one small wrapper in `src/socket/` that every async handler uses, or a try/catch per handler. The worker picks whichever diff is smaller. Log as `[socket <event>]` and emit nothing. Why: the socket survives a DB error. `reaction:*` already catches its errors and keeps doing so.
- Socket close DB effect: add `leaveAll` (a copy of the `roomRepository.leaveAll` SQL) to `realtimeRepository` and call it from `realtime.close` after `endSessions`. Why: this follows the existing pattern, since `realtimeRepository` already mirrors `archive` and `endSessions`, and it keeps the socket host guard and its messages as they are.
- HTTP close notify: move the block after the close in the `room:close` handler (emit `room:closed`, make each member socket leave and clear its `roomId`/`sessionId`, `cleanupRoom`) into one function in the socket layer. `createSocketServer` exposes it, and `roomController.closeRoom` calls an injected `onClosed(roomId, userId)` after the service resolves. Wiring in `server.ts` is the worker's call (for example `http.createServer()` first and then `server.on('request', app)`, or a late-bound arrow). Why: one code path for both closes, and no new event.
- Allowed edits to existing tests (only in the `test(006)` commit, because they pin the buggy contract and nothing else changes in them):
  - `tests/integration/socket/chat.test.ts` and `tests/integration/socket/no-ai.test.ts`: `id: expect.stringMatching(/^msg-/)` becomes a uuid matcher.
  - `tests/integration/http/users-metrics.test.ts`: the `date(i)` ISO values become `'2025-01-0i'` strings, and `messagesSent: 0` is added to both expected bodies.
  - `tests/unit/userService.test.ts`: `totals` gets `stats: () => rows({ rooms_joined: '2', messages_sent: '0', achievement_count: '0' })`, the expected bodies get `messagesSent`, and fake and expected dates become `'YYYY-MM-DD'` strings.
  - No other assertion changes. `reactions.test.ts` (`'msg-temp'` is still rejected) stays as it is.
- PUT /profile cannot clear a field: not fixed. Why: changing it changes the API semantics (plan). It stays in STATUS known bugs.
- Bug 3's visible symptom is on the FE: `useLobby` never resets `lastSession` when the API returns `null`, so it keeps showing a stale "Rejoin". That fix belongs to spec 007.

## Scope
- May edit: `backend/src/**`, `backend/scripts/seed.ts`, `backend/scripts/apply-schema.ts`, `backend/scripts/test-connection.ts`, `backend/tests/integration/**` (new 006 files, plus the listed edits), `backend/tests/unit/**` (new 006 files, plus the listed edit)
- Must not touch: `backend/schema.sql`, `backend/package.json`, `backend/package-lock.json`, `backend/tests/helpers/**`, `backend/tests/global-setup.ts`, `backend/vitest.config.ts`, `backend/.env`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(006)` red first, and tests are read-only after that commit. Each bug has at least one test that is red on the 004 code, except last-session (see criteria).
- `backend/tests/integration/socket/chat-ids.test.ts`: the `chat:new.id` equals the DB row id (uuid), a reaction on it broadcasts, and a bad `sessionId` gives no `chat:new`.
- `backend/tests/integration/socket/handler-errors.test.ts`: the unhandledRejection spy, the bad-uuid payloads, the socket survives.
- `backend/tests/integration/socket/close-parity.test.ts`: HTTP close notifies and removes the sockets; socket close sets `left_at`; last-session is `null` after a close.
- `backend/tests/integration/http/metrics-fixes.test.ts`: `messagesSent` matches the profile (0 and 2); date format on both paths.
- `backend/tests/integration/http/cookie-clear.test.ts`: the logout Set-Cookie has `Expires=Thu, 01 Jan 1970` and no `Max-Age`.
- `backend/tests/integration/db/seed.test.ts`: spawn `node scripts/seed.ts` twice with `DATABASE_URL: process.env.TEST_DATABASE_URL` (raw, no sslmode) and `NODE_ENV: 'test'`, both exit 0, then check the `messages_50` row. Seed values match the ones the room service upserts for `first_room`, so the other tests are not affected.
- `backend/tests/unit/db.test.ts`: `createPool(url, true).options.ssl` equals `{ rejectUnauthorized: false }`, and `createPool(url, false).options.ssl` is falsy (end the pools).
- Runner setup: none.

## Contract changes
- `docs/memory/CONTRACTS.md` (committed with this spec):
  - `chat:new.id` is the `room_messages` uuid, and `chat:send` emits only after the insert.
  - `GET /api/users/metrics` adds `messagesSent` and gives `weeklyMinutes[].date` as `'YYYY-MM-DD'`.
  - `POST /api/rooms/:roomId/close` also emits `room:closed` to the room's sockets.
  - Socket `room:close` also sets `left_at`.
  - Last-session is noted as active rooms only.
  - A socket DB error emits nothing.
  - The entries that change are marked `agreed (spec 006)`.

## Boundaries
- Always: run `npm test` and `npm run typecheck` before reporting, follow `docs/memory/CONVENTIONS.md`, keep every other SQL statement, message string, payload and emit target identical, and make the smallest diff that passes. Tests touch only `TEST_DATABASE_URL` and `TEST_REDIS_URL`.
- Ask first (via `orca orchestration ask`): any new dependency, any schema change, edits outside scope, an existing test that fails for a reason other than the listed edits.
- Never: edit existing tests beyond the listed edits, edit or delete tests after the `test(006)` commit, run the seed against the `.env` DB, write `docs/memory` or `docs/specs`, commit secrets, push or merge.

## Open questions
- If the dev `.env` `DATABASE_URL` is a hosted DB without `?sslmode=require`, it will now connect without SSL outside production and fail. Default: hosted URLs (for example Neon) already carry `sslmode=require`, so nothing to do. The user adds it if it is missing.
- `messages_50` with `condition_type 'contributions'` is a label only, because nothing awards it today. Default: accept it. Real achievement rules are redesigned later.
- The FE parses `weeklyMinutes[].date` with `new Date(w.date)`, which reads `'YYYY-MM-DD'` as UTC and can shift the weekday in negative-offset time zones. Default: harmless in UTC+7, and spec 007 can parse it as a local date.
- PUT /profile still cannot clear a field. Default: left as is (an API change, so it needs a separate decision).

## Commands
- Prereq: spec 004 is merged; Postgres and Redis are running locally; `cd backend && npm install`
- Test: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test && npm run typecheck`
- Run: `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start`, then `curl -s http://127.0.0.1:4000/health`

## Playwright
None (no UI).

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA, and the test output re-run by the worker lead (command + pass/fail counts), naming which new tests were red at `test(006)` (last-session may be green)
- The exact diff of every allowed edit to an existing test
- `npm run typecheck` output, `npm start` + `/health`
- Open issues / assumptions

## Failure semantics
A non-zero test exit, or a test changed after the red commit, means the task failed (not a deliverable).
