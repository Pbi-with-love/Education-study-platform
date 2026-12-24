---
area: be
depends_on: [015]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 015b: Checked HTTP input, error codes and a login limit

## Goal
Validate every HTTP body and param with the shared schemas, give every error a stable `code`, stop leaking raw errors, and limit failed logins (NFR-08, NFR-09).

## Acceptance criteria

**Validation**
- [ ] Every endpoint with a body or `:roomId` parses it with a `@nexus/contracts` schema before the service runs, after authentication: register, login, create room, join, leave, close, update profile. The parsed value replaces the raw one. A missing body counts as `{}`.
- [ ] Failure is 400 `INVALID_INPUT`. Limits and enums are those in `CONTRACTS.md` "Codes used by HTTP". A malformed `:roomId` or `sessionId` gives 400, not 500.
- [ ] Existing messages stay exact: `'Email and password are required.'`, `'Password must be at least 8 characters.'`, `'Room title is required.'`. They live in the schemas, and the response uses the first issue's message. Other rules have a short message naming the field.
- [ ] Malformed JSON gives 400 and an oversized body 413, both `INVALID_INPUT` with `'Invalid request body.'`.

**Errors**
- [ ] Every error body the app sends is `{ ok: false, code, message }`, with the statuses and messages of today and the codes in `CONTRACTS.md`. This includes the authentication middleware.
- [ ] One error class with a `code` (`AppError` from 015) replaces `HttpError`. One error handler turns it into a response; the per-status `catch` blocks in the HTTP handlers are gone.
- [ ] An unexpected error is logged on the server and answered with 500 `INTERNAL`, `'Something went wrong.'`. JWT errors stay 401 with their message.
- [ ] `ErrorCode` in `packages/contracts` holds exactly the codes of both tables in `CONTRACTS.md`.

**Login limit**
- [ ] After 10 failed logins from one IP within 15 minutes, `POST /api/auth/login` answers 429 `RATE_LIMITED`, also for a correct password. The window starts at the first failure and is not extended by blocked attempts. Successful logins and 400s do not count.
- [ ] The counter is in Redis and always has an expiry. 20 parallel wrong passwords get at most 10 answers of 401.

**Redis down**
- [ ] Login and register still answer 200 / 201 with an access token, within 3 s, without a refresh cookie; the error is logged. The login limit is skipped.
- [ ] Losing Redis never stops the process. When Redis returns, the server uses it again without a restart.
- [ ] `POST /api/auth/refresh` answers 500 and keeps the cookie, so the user is not logged out by an outage. Every 401 still clears it.

## Decisions (Opus's call, override if wrong)
- **Count first, take back on success:** `MULTI` of `INCR` and `EXPIRE key 900 NX` before checking the password; if the count is over 10, answer 429. If the attempt was not a wrong password, `DECR` with the same `EXPIRE ... NX`. Checking first and counting later lets parallel guesses through, and a bare `DECR` after expiry leaves a key that never expires. Needs Redis 7, which CI uses (local is 8.4).
- **The limiter is called from the identity HTTP handler**, because the service does not know the IP. The limiter itself is a small file in `identity` with `ensureRedis` passed in.
- **IP is `req.ip`.** Mark it `shortcut: set Express "trust proxy" when deployed behind a proxy (spec 029)`; without it every user behind the proxy shares one counter.
- **Redis client:** add an `error` listener and `disableOfflineQueue: true`; `ensureRedis` starts the connection once, waits at most 1 s for it to be ready, then throws. Checked with the installed `redis` 4: `connect()` stays pending while the server is down and keeps retrying, so today a login hangs, and an `error` event without a listener stops Node.
- **Login without a stored refresh token** gives a 15-minute session instead of an error. That is the only way login can work without Redis.
- **Service checks that existing unit tests pin stay** (password length, room title), with their code. The tests call the service directly.
- **No email format check and no new password rule.** Nobody asked, and it could lock out existing accounts.
- **All four `roomType` values of the database stay allowed.** 016 and 025 own changes to them.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- Also allowed (04:15): `backend/src/modules/identity/{profile,index}.ts` and the same narrow change in other modules' service or index files (coded errors, wiring); `backend/tests/integration/http/users.test.ts`, one explicit `USER_NOT_FOUND` argument, in the `test(015b)` commit only
- Also allowed (04:16), in the `test(015b)` commit only: the malformed JSON assertion in `module-parity.test.ts` (500 to 400 `INVALID_INPUT`), the leave fixture in `schemas.test.ts` (a UUID), and any other single assertion that only pins the old 500 or missing code for an input this spec makes 400
- Also allowed (04:54): `backend/src/modules/identity/tokens.ts`, only to give its Redis calls the shared deadline; and the review-round test commits after `566418f` (new cases in `login-limit.test.ts` and `redis-outage.test.ts`, and the old silent-connection case also silencing new connections)
- May edit: `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/platform/**` (validation helper, error class and handler, Redis client), `backend/src/main/**`, the app setup file, `http.ts`, `service.ts` and authentication middleware of the modules (errors and validation only), the new limiter in `backend/src/modules/identity/`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, `backend/migrations/**`, repositories, the socket pipeline, `backend/tests/unit/architecture.test.ts`, `frontend/**`, `docs/**`, room entry policy (016)

## Tests (written test-first by the area worker)
Worker commits `test(015b)` red first; tests are read-only after that commit.
- `backend/tests/integration/http/validation.test.ts`, table-driven: for each endpoint above, wrong type, missing field, too long, bad enum and bad UUID as they apply, all 400 `INVALID_INPUT` with a `message`; malformed JSON and an oversized body; no auth with a bad `:roomId` is still 401; `null` and array bodies.
- `backend/tests/integration/http/error-codes.test.ts`: one row per code in the HTTP table except `RATE_LIMITED` and `INTERNAL`.
- `backend/tests/integration/http/login-limit.test.ts`: nine failures then a success; the tenth failure is 401 and the next attempt, with the correct password, is 429; the parallel case; the key has a TTL. Remove the limiter keys before and after each test, because every test file logs in from the same IP.
- `backend/tests/unit/`: the Redis client against a closed local port rejects within 1.5 s and does not stop the process; the limiter allows a login when Redis throws; login and register return an access token and set no cookie when the refresh token cannot be stored; the error handler answers 500 without the raw message.
- `packages/contracts/tests/schemas.test.ts`: rows for the new limits and exact messages.
- Edits to existing tests, only in the red commit: `error(message)` in `backend/tests/helpers/fixtures.ts` also returns the `code`, from a message → code map in the helper, so call sites do not change. A test that imports `HttpError` follows the rename.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (committed with spec 015): "Codes used by HTTP", and the 015b notes on `POST /api/auth/login` and `POST /api/auth/refresh`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, schema changes, edits outside scope, a test or contract that looks wrong
- Never: edit or delete tests after the red commit, stop or flush the local Redis server (use a closed port to act as "down"), write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- A shared IP (a school network) shares the 10 failures, so one person can block login there for up to 15 minutes. Default: per IP, as NFR-09 says.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_015b`
- Test: `npm run typecheck && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_015b TEST_REDIS_URL=redis://127.0.0.1:6379/1 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_015b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/1 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `curl` output of a login with `REDIS_URL` pointing at a closed port
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
