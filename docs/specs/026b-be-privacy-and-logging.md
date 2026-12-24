---
area: be
depends_on: [026]
parallel_with: [027, 027b, 028, 029]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 026b: Export, account deletion and logs (backend)

## Goal
Users can download their data and delete their account (NFR-11). Every request and socket event leaves one traceable log line without private content (NFR-15).

## Acceptance criteria

**`GET /api/users/me/export`**
- [ ] A JSON file (`Content-Disposition: attachment; filename="nexus-data.json"`, `Cache-Control: no-store`) with one key per module and only the caller's own data:

| Key | Holds |
|---|---|
| `identity` | account (id, email, created), profile, settings, onboarding, time zone |
| `rooms` | rooms they host, memberships with role and dates, reports they sent (target type, reason, date) |
| `sessions` | their stays, their goals |
| `discussion` | their messages and questions (deleted ones too, with the date; anonymous ones too), reactions, votes |
| `progress` | daily metrics, topic progress, achievements, activity feed |

- [ ] Never in it: the password hash, tokens, other people's names, ids or texts, invite codes, and reports about the caller (they would expose that someone reported them).
- [ ] All parts come from one `REPEATABLE READ` transaction, so they fit together.

**`DELETE /api/users/me { password }`**
- [ ] A wrong password is 403 `WRONG_PASSWORD` and changes nothing. It counts for the login limit of 015b (429 `RATE_LIMITED` after 10 per IP in 15 minutes).
- [ ] Success is 200 `{ ok: true }` with the refresh cookie cleared. All of it happens in one transaction: after any failure everything is as before.

| Data | What happens |
|---|---|
| account, profile, settings, onboarding, memberships, stays, goals, reactions, votes, metrics, topic progress, achievements, feed | erased |
| their messages and questions that were already deleted | erased with their text |
| other messages, questions | stay, without any author |
| reports about their messages and questions, reports they sent | stay, without their id |
| reports about them as a person | erased |
| their rows in `domain_events` | erased |
| rooms they host | passed on or closed, see below; closed ones stay archived without a host |

- [ ] **Active rooms they host** go to the moderator who has been a member longest; else to the person with a visible socket who has been there longest; else the room is closed as with `POST .../close`. The new host gets role `host`; the room gets `participant:updated` and `room:controller` as after a role change.
- [ ] If the user is in a room, their stay is closed, and after the commit the others get `participant:left`. All of their sockets, in rooms or not, are disconnected.
- [ ] After it: login gives `INVALID_CREDENTIALS`; their access token, refresh token (also in its grace, 018b) and socket handshake are refused; email and username are free again.
- [ ] Other people's measured minutes, streaks and summaries of their own time do not change. The deleted person is gone from summaries' `participants` and goal counts.
- [ ] A message or question of a deleted account has `senderUserId: null` and `senderName: 'Deleted user'` wherever messages are shown (until now `'Unknown'`), also in the knowledge feed and the accepted answer. Where an avatar is sent it is `null` (until now a default picture). A room without a host has `hostUserId: null` and `hostName: 'Deleted user'`.
- [ ] Deleting the account does not reveal who asked an anonymous question: everything others see of that question stays the same.

**Logs (`platform/logger.ts`, pino, one JSON line each, to stdout)**
- [ ] Every HTTP request: `reqId`, method, route **pattern** (`/api/rooms/:slugOrId/preview`), status, `ms`, `userId` if signed in, `code` if refused. Never the real path, query, headers or body: a slug holds a private room's title, and a query may hold an invite code. The answer has the header `X-Request-Id` (readable for the browser through CORS). An id sent by the client is ignored.
- [ ] Every socket event: `eventId`, `event`, `socketId`, `userId`, `roomId` (the joined one), `ms`, `ok` or `code`. Connect and disconnect too. For all `question:*` events, and for `chat:send` with a `questionId`, `userId` and `socketId` are left out, so no log line names an asker (024).
- [ ] A socket above its event cap writes one line per window, not one per refused event.
- [ ] An unexpected error is logged at level `error` with the same `reqId` or `eventId`, name and stack. For a Postgres error: only `code`, `table`, `constraint` and the stack frames, because its message and `detail` can hold user input.
- [ ] Ticker jobs and domain events log through the same logger, with the tags they have today. No `console.` call is left in `backend/src`.
- [ ] Message, question, goal and report text, passwords, tokens, cookies, emails and invite codes never appear in any line.
- [ ] `LOG_LEVEL` (default `info`) in the config.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks. `architecture.test.ts` and `migrations.test.ts` pass unchanged. No migration: every foreign key to `users` is already `CASCADE` or `SET NULL`.

## Design
- **`identity` owns both use cases** in a new file `account.ts` (`createAccountService`). It declares two lists of functions as ports, and `main/container.ts` fills them. `identity` never learns which modules exist:
```ts
exporters: Record<string, (userId: string, tx: Database) => Promise<object>>
releasers: ((userId: string, tx: Database) => Promise<() => void>)[]   // the returned function runs after the commit
```
- **Deletion, in one transaction:** `releasers` in the order `rooms`, `sessions`, `discussion`; then `forgetUser(tx, userId)` in `platform/events.ts`, which deletes the user's events (also those just written by closing the stay); last `DELETE FROM users`. The foreign keys do the rest: `CASCADE` for what is erased, `SET NULL` for what stays.
  - `rooms`: in one statement, `ORDER BY id FOR NO KEY UPDATE`, lock all rooms concerned: the active ones they host and those with an open stay of theirs (a port from `sessions`). All room locks come before the first session lock. Then read hosted rooms and open stays again in a new statement; if a room appeared that is not locked, roll back and start over. Then pass on or close with the existing `closeRoom` steps (`archive`, `endSessions`, `announceClosed`); delete reports about the person.
  - `sessions`: `closeAttendance` (it calls `closeStays`, 017) for each room the user is in. After the commit `announce` sends `participant:left` and `memberChanged` sends `participant:updated` and `room:controller`; not `removeSockets`, which tells the room that someone was removed. A small port tells `rooms` who is present longest.
  - `discussion`: delete the user's questions, then messages, that have `deleted_at`.
- **Lock order:** `study_rooms`, `room_sessions`, `session_participants`, `pomodoro_cycles`, `pomodoro_segments`, `session_goals`, `questions`, `room_messages`, then `domain_events` and the per-user advisory locks. So after `forgetUser` take the user's advisory lock with the key that `lockUser` in `progress` uses (`hashtextextended(userId, 0)`), then delete the user. The event runner locks in the same order (event, then user), and a recomputation that comes later finds no user and writes nothing.
- **After waiting for a lock, read in a second statement.** **Emit after the commit. Never swallow a database error:** any error in a releaser rolls everything back.
- **Snapshot replay (024):** no new event for it here; the snapshot of a later join already lacks the user.
- After the commit run the returned functions in order, then disconnect the user's sockets. Do it even if one of them throws (log it): the account is already gone.
- Check the password before the transaction, with `passwords.compare` (024b), as login does. The login limit gives back every attempt that is not `INVALID_CREDENTIALS`; `WRONG_PASSWORD` must stay counted too.
- **Export:** `transaction()` only sends `BEGIN`, so `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ` is the first statement, in `identity/repository.ts`.
- **"Deleted user"** is set in one function of `discussion` that names a sender, and one in `rooms` that names a host. In `discussion` there are two today (`senderName` in `service.ts`, `profile` in `questions.ts`). `Room.hostUserId` and `acceptedAnswer.senderAvatarUrl` become nullable in `packages/contracts`.
- **Logger:** `createLogger({ level, stream? })`, built in `main/container.ts` (`createContainer` and `startServer` get an optional second argument, the stream) and passed in, never imported as a finished object by a module. One middleware (`res.on('finish')` and `'close'`) for HTTP; the socket pipeline logs once, where it sends the ack. One function `describeError` applies the error rule. `req.route` exists only after routing, so read it at the end; without one the pattern is `unmatched`.
- **Scripts stay as they are:** `backend/scripts/**` call `createPool(url, production)` and `createContainer(config)`. So the logger is optional in `createPool`; without one it writes its fixed line to `process.stderr`, as two tests in child processes expect.
- 024 logs only a label and the SQLSTATE for failed question commands, and 026 for reports. Keep that: `describeError` may add `table` and `constraint`, never the message.

## Decisions (Opus's call, override if wrong)
- **Split from 026:** three modules' worth of safety features there, the whole-app concerns here.
- **The user row is really deleted,** not marked. The schema was made for it, and nothing can be forgotten in a flag check.
- **Messages stay without a name.** Removing them would tear holes into other people's conversations. The text itself may still say something personal; the UI must say so and offer to delete messages first.
- **Reports on messages and questions stay.** If they vanished with an account, a moderator could see who had asked the anonymous question.
- **A room goes only to a moderator or to someone who is there now.** Making a stranger who once visited responsible for a room would surprise them; closing is clearer.
- **403 for a wrong password, not 401:** clients answer a 401 by refreshing the session and asking again.
- **No waiting period and no undo.** That needs email or a job that nobody asked for.
- **The request log uses `userId`,** which is what makes a report from a user traceable. It is an id without a name, and after deletion it leads nowhere.
- **Known limit:** the vote count of an open question can drop when a voter's account is deleted.
- **`shortcut:` comment:** the export is built in memory; stream it when someone has more than about 100,000 messages.

## Scope
- May edit: `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/platform/**`, `backend/src/modules/**` (only what is named above), `backend/src/main/**`, `backend/src/server.ts`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile (pino is installed; `pino-http` is not and is not needed), `backend/migrations/**`, `backend/scripts/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(026b)` red first; tests are read-only after that commit.

New:
- `backend/tests/integration/http/export.test.ts`: a user with data in every table named above, beside a second user in the same rooms whose names, ids and texts are unique strings: every own item is there, none of the other's, no hash, no invite code; a report about the caller is absent; a new user gets empty lists; 401.
- `backend/tests/integration/http/delete-account.test.ts`:
  - every row of the table. Then **scan all columns of all tables** for the id, email, username and display name of the deleted user: no hit. (Use a display name that is in no message.)
  - wrong password, and the limit; a failure in each step (temporary trigger) leaves every table as it was, and the sockets connected;
  - hosted rooms: with two moderators, with only present people, with a viewer only (closed), several rooms at once, an already archived one;
  - tokens, handshake, cookie; registering again with the same email and username;
  - "Deleted user" in snapshot, history, join, feed and accepted answer;
  - another person's metrics and rebuild are equal before and after.
- `backend/tests/integration/socket/delete-account.test.ts`: two tabs in a room and one socket outside are disconnected; the others get `participant:left` once; the new host may close the room at once; the list of reports and the question look the same to a moderator before and after the asker's account is deleted.
- `backend/tests/integration/http/logging.test.ts`: read the captured lines.
  - one line per request and event with the fields above; `X-Request-Id` equals `reqId`; 401, 404, 429 and unmatched routes; a broken database gives an `error` line with the same id and no user input;
  - **a sentinel scan:** a whole flow (register, wrong login, room with a unique title, invite, join, chat, question, goal, report, refresh, logout) with unique strings for every private value; none of them, and no token or cookie, is in any line; no line with a `question:*` event has a `userId` or `socketId`;
  - 600 events in 10 s give one line for the cap.

Edits to existing tests, all in the red commit, nothing beyond this list (paths under `backend/tests/`):
- `helpers/boot.ts`: start with a log stream that collects lines and export `logs()`.
- Tests that watch `console.error` read the captured lines instead. What they expect (which tag, how often) stays: `unit/{pipeline,http-outage,ticker,loginLimit}`, `integration/http/redis-outage`, `integration/db/{events,progress-races}`, `integration/socket/{attendance,chat-ids,close-once,handler-errors,join-closed,presence-review,progress-events,question-anonymity,timer}`. `progress-races` gives its second container a stream too, or it would check nothing.
- Tests that build these functions themselves pass a logger: `createRedis`, `createIdentityModule`, `errorHandler`, `createHttp` (`unit/http-outage`, `integration/http/{redis-outage,refresh-grace}`, 024b's `login-load`), `createLoginLimit` (`unit/loginLimit`), `createTicker` (`unit/ticker`; the mock in `integration/socket/progress-events` passes its arguments on), `createPipeline` and `createSocketHandlers` (`unit/{pipeline,join-recheck}`), `processEvents` (`integration/db/{events,streak-midnight}`), `createSessionService` (`integration/http/room-entry`). Only where the new parameter requires it.
- `integration/http/rooms.test.ts` (twice) and `integration/http/module-parity.test.ts` (once): `'Unknown'` becomes `'Deleted user'`, and the avatar beside it `null`.
- `packages/contracts/tests/schemas.test.ts`: a row for the delete body.
- These pass unchanged: `transaction-disconnect`, `seed`, `rebuild`, `rebuild-all`, `auth`, `handshake`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `GET /api/users/me/export`, `DELETE /api/users/me`, `WRONG_PASSWORD`, "Deleted accounts", `X-Request-Id`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Run deletions only on the local test database.
- Ask first (via `orca orchestration ask`): new dependencies, any schema change, edits outside scope, a test or contract that looks wrong
- Never: log private content to debug something, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should deleting the account also remove the text of all messages? Default: no, they stay without a name.
- An alert when more than 1% of requests fail (NFR-15) needs a place that receives alerts. Default: a later deploy spec (none exists yet); the lines hold what it needs.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_026b`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_026b TEST_REDIS_URL=redis://127.0.0.1:6379/6 npm test`
- Leftovers, prints nothing: `grep -rn "console\." backend/src`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_026b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/6 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Ten sample log lines from `Run`, and every foreign key to `users` with its delete rule (from `pg_constraint`)
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
