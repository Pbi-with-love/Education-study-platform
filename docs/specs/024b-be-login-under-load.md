---
area: be
depends_on: [015b, 018b, 023]
parallel_with: [022b, 024, 025]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 024b: The login limit holds under load (backend)

## Goal
A burst of logins no longer blocks the server, and no longer gets past the limit of 10 failed logins, whether Redis is up, down or lost in the middle. A security fix found by the review of 024; no new function.

## Acceptance criteria

**Password work off the main thread**
- [ ] No bcrypt call runs on the main thread in `backend/src`: register hashes and login compares in one worker thread, which does one job at a time.
- [ ] Hashes made before this spec still work. New ones keep the format (`$2a$12$…`, 60 characters).
- [ ] At most 32 jobs wait or run, and at most 16 of them are registrations (`hash`); logins (`compare`) may use all 32. One more is refused at once with `AppError('RATE_LIMITED')`: 429, default message `'Too many requests. Try again later.'`. A login refused this way does not count as a failed login.
- [ ] A job that throws (a stored hash of 60 characters that is not bcrypt) fails alone. If the worker dies, every waiting job rejects (500 `INTERNAL`), and the next job starts a new worker.
- [ ] No database connection is held while a password is hashed.

**Login limit**
- [ ] At most 10 failed logins per IP in 15 minutes, counted by this process as well as by Redis. The 11th is 429 when either count says so. This holds while Redis is down, when it drops during a burst, and after it comes back.
- [ ] As in 015b: the window starts at the first attempt counted and blocked attempts do not extend it; only `INVALID_CREDENTIALS` stays counted; a correct password is also refused once blocked; login and register still answer 200 / 201 without Redis.
- [ ] The count in memory never holds more than 10,000 IPs. Ended windows go first, then the oldest one.

**A slow event loop is not an outage**
- [ ] A Redis reply, connection or handshake is given up only after 10 turns of a 100 ms interval, not after 1 s of wall time. A blocked event loop spends one turn, however long the block. A silent Redis is still dropped after about 1 s, and a lone login still answers within 3 s.

**Shutdown**
- [ ] `stop()` lets running requests finish, then ends the worker. After a login, `SIGTERM` ends the process with exit code 0. The worker never keeps a process alive by itself.

## Decisions (Opus's call, override if wrong)
- **`node:worker_threads` with the installed `bcryptjs`.** Node has no bcrypt of its own, and `crypto.scrypt` would make another hash format. Checked here with Node 24.22, `tsx` and Vitest (forks): `new Worker(new URL('./passwordWorker.ts', import.meta.url))` runs the `.ts` file directly in all three. Ten jobs took 2.7 s both ways; the longest event loop delay fell from 665 ms to 11 ms.
- **One worker, not a pool.** Throughput is what it is today (about 4 a second), and the other cores stay free for the server and Postgres. Mark it `shortcut: one worker, add more when logins wait too long`.
- **32 jobs** is about 9 s of waiting here. The queue is the list of pending promises. The worker answers in order, so no job ids are needed.
- **New files `identity/passwords.ts` and `identity/passwordWorker.ts`.** `createPasswords()` returns `{ hash, compare, close }`. The worker starts at the first job and is `unref()`ed. It catches a throwing job and posts the error back. `exit` rejects what is pending; `error` is logged. `createAuthService` receives `passwords` as a dependency; `createIdentityModule` builds it and exports `close`.
- **Registrations get half of the places.** Register has no limit per IP (none is added here), so a flood of registrations must only refuse registrations. A login then waits behind at most 16 of them, about 4.5 s here.
- **429 `RATE_LIMITED` when the queue is full.** The code and status exist and mean "try again later"; a 503 would need a new code.
- **Register hashes before it opens its transaction.** Today it hashes inside it. With a queue, ten waiting registrations would hold all ten database connections and stop the whole app. Cost: a taken e-mail or username now also costs one hash.
- **Memory first, then Redis; the stricter one wins.** Take a slot in memory synchronously. Over 10: answer 429 without asking Redis. Otherwise count in Redis as today, and refuse if its count is over 10. If Redis fails, memory alone decides. Counting in memory only during an outage would give up to ten more guesses each time Redis drops or returns. Release both slots unless the attempt failed with `INVALID_CREDENTIALS`.
- **Memory entry:** a `Map` from IP to `{ count, until }`, inside `createLoginLimit(ensureRedis, now = Date.now)`. All windows are equally long, so the map's order is the order in which they end. A release works on the entry object it took, and removes the key only if it still points to that object. `slidingWindow` in `platform/limiter.ts` does not fit: it cannot give a slot back and has no size limit.
- **Lost at a restart:** failures counted only in memory go when the process restarts during an outage. Mark it `shortcut: one server process, needs a shared store when a second one runs`.
- **What 015b decided for the rest stays:** Redis commands, keys and expiry, login without a refresh cookie, 500 on refresh, no limit on register.
- **One helper for both 1 s timers in `platform/redis.ts`** (`withDeadline` and the handshake). It keeps the last `setImmediate`, so a reply that is already waiting is read first. Cancelling also cancels that immediate, or a handshake that has just finished would be dropped. Checked with a loop blocked 400 ms per turn: today the connection fails after 4 turns, with this helper it is ready after 6. A silent handshake was dropped after 1,014 ms.
- **Known limit: an unknown e-mail answers faster than a wrong password**, as today, because `loginUser` returns 401 before any bcrypt work. No dummy compare: register already tells whether an e-mail is taken (`EMAIL_TAKEN`), so it would hide nothing.

## Scope
- May edit: `backend/src/platform/redis.ts`, `backend/src/modules/identity/{passwords,passwordWorker,service,index,loginLimit,http}.ts`, in `backend/src/main/container.ts` one line (`closeStores` first awaits `identity.close()`), `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, `backend/migrations/**`, `packages/**`, every other module, `backend/tests/helpers/**`, `backend/tests/unit/architecture.test.ts`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(024b)` red first; tests are read-only after that commit. No sleeps: block the loop with a busy loop, inject the clock, wait for promises and events.
- `backend/tests/unit/passwords.test.ts` (new):
  - a new hash matches `/^\$2a\$12\$.{53}$/`; a hash made with `bcrypt.hashSync` is accepted and a wrong password is not
  - with cost-4 hashes, 40 compares at once: 32 answer, 8 reject with `RATE_LIMITED`; afterwards a new one works
  - 17 hashes at once: the 17th rejects at once with `RATE_LIMITED`, and a compare started then still gives its normal answer (test timeout 30 s, as it waits for 16 real hashes)
  - a broken 60-character hash rejects alone, its neighbours answer
  - `close()` with jobs pending rejects them all; a later job works again
- `backend/tests/unit/loginLimit.test.ts` (new; Redis always throws, injected clock, `console.error` silenced):
  - 20 parallel failures: 10 run, 10 are refused; still refused just before 15 minutes, allowed at 15 minutes
  - successes and `RATE_LIMITED` errors leave no count
  - one IP is blocked, then 10,000 other IPs fail once: the first IP may try again (the oldest entry was dropped)
  - an attempt that ends after its window does not lower the count of the next window
- `backend/tests/integration/http/login-load.test.ts` (new; real database and Redis, app built as `application()` in `redis-outage.test.ts` does):
  - event loop: ten parallel logins measured with `monitorEventLoopDelay({ resolution: 10 })`; `max` stays under 300 ms
  - 20 parallel wrong passwords give exactly 10 times 401 and 10 times 429, in three cases: Redis up; `ensureRedis` always throwing; the real client disconnected at the sixth `ensureRedis` call and `ensureRedis` throwing from then on
  - after the third case Redis is reachable again: the correct password still gets 429
  - `createRedis` connects and answers a command while a busy loop blocks 400 ms per turn, and `disconnect` is not called
  - delete the `login:*` keys before and after each test
- `backend/tests/integration/db/server-process.test.ts`: a new case, register and log in over HTTP, then `SIGTERM` gives exit code 0.
- Edits to existing tests, only in the red commit:
  - `authService.test.ts` and `http-outage.test.ts` pass `passwords` to `createAuthService`
  - `login-limit.test.ts`: its `beforeEach` also calls `restart()` from `helpers/boot.ts`, because the count now lives in the process too. Its assertions do not change
  - `redis-outage.test.ts` and `refresh-grace.test.ts` pass unchanged
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (same commit as this spec): the second message of `RATE_LIMITED` in "Codes used by HTTP", and 429 on `POST /api/auth/register` and `POST /api/auth/login` when too many passwords wait. No new code, no change in `packages/contracts`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, schema changes, edits outside scope, a test or contract that looks wrong
- Never: edit or delete tests after the red commit, stop the local Redis server or flush another Redis database, read a `.env` file, log a password or a hash, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- None.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_024b`
- Test: `npm run typecheck && npm run lint -w backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_024b TEST_REDIS_URL=redis://127.0.0.1:6379/9 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_024b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/9 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- The measured event loop delay of ten parallel logins, before and after
- `login-load.test.ts` and `login-limit.test.ts` run five times in a row, all green
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
