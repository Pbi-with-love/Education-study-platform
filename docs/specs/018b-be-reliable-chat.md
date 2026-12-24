---
area: be
depends_on: [018]
parallel_with: [020, 021, 022, 022b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 018b: Chat without duplicates or gaps, and a forgiving refresh

## Goal
A client on a bad network can send a message again without doubling it, load the messages it missed, and refresh its login again when the first answer was lost (FR-01, FR-18, NFR-04).

## Acceptance criteria

**Migration `backend/migrations/0006_client-message-id.sql`**
- [ ] `room_messages.client_message_id UUID`, nullable, and a unique partial index on `(sender_user_id, client_message_id)` where it is not null. Existing rows keep NULL.

**`chat:send { ..., clientMessageId? }`**
- [ ] `clientMessageId` is a UUID made by the client, one per message the user writes. Without it everything works as before.
- [ ] The ack is `{ ok: true, data: <the message> }`, the same object as `chat:new`. `chat:new` also has `clientMessageId: string|null`.
- [ ] Sending the same `clientMessageId` again acks ok with the **first** message (its id, body and time). Nothing is written and nothing is emitted. This holds from another socket, after a reconnect, in a later session of the room, and when the body differs.
- [ ] The retry is answered before the chat lock is checked: a message that was saved is confirmed even if the phase has become `PROBLEM` since. A new message is still refused with `CHAT_LOCKED`.
- [ ] Two sends with the same id at the same moment: one row, one `chat:new`, two ok acks with the same message id.
- [ ] The id belongs to the sender: two users may use the same one. The same user using it in another room gets `INVALID_INPUT`. If the first message is deleted (`deleted_at`), the ack is `MESSAGE_NOT_FOUND`, and no new row appears.

**`GET /api/rooms/:roomId/messages?before=<messageId>`**
- [ ] Answers `{ ok: true, messages, hasMore }`: the 50 messages just before that one, oldest first, in the shape of the snapshot's messages with reactions. Without `before`: the newest 50. `hasMore` says whether older ones exist.
- [ ] Order is by `(created_at, id)`, compared at the database's full precision. Walking back page by page gives every live message exactly once, also when many have the same `created_at`. The snapshot and the HTTP join use the same order.
- [ ] `before` must be a message of this room, else 404 `MESSAGE_NOT_FOUND`; a deleted one still works as a position. Bad UUIDs are 400.
- [ ] Who may read is the rule for the live room: `ROOM_NOT_FOUND`, `ROOM_CLOSED`, `BANNED`, `INVITE_REQUIRED` as in the entry policy, then 403 `NOT_A_MEMBER` without an active member row. A full room does not matter. Reading writes nothing.
- [ ] The number of queries does not grow with the number of messages.

**`POST /api/auth/refresh`**
- [ ] Using a token replaces it by exactly one **successor**, as today. For 10 s after that, the old token is answered with 200, a new access token and **the same successor** in the cookie. It never starts a second chain.
- [ ] The grace ends early as soon as the successor has itself been used or logged out. After the grace the old token gets 401 `'Refresh session is no longer valid.'` and the cookie is cleared, as today.
- [ ] Ten parallel refreshes with one token: all 200, one successor, one live refresh session in Redis.
- [ ] Logging out with a token in its grace also ends its successor. A deleted user gets no session in the grace either.
- [ ] Redis down: 500 and the cookie stays (015b).

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks. `architecture.test.ts` passes unchanged.

## Design
- **Chat:** `INSERT ... ON CONFLICT (sender_user_id, client_message_id) WHERE client_message_id IS NOT NULL DO NOTHING RETURNING ...`. No row back means a retry: read the first message. The service looks for an existing message first (before the lock), then checks the lock, then inserts. It returns `{ message, isNew }`; `socket.ts` emits only if `isNew`.
- **History** lives in `discussion` (`http.ts`, `service.ts`, `repository.ts`): `WHERE room_id = $1 AND deleted_at IS NULL AND (created_at, id) < (SELECT created_at, id FROM room_messages WHERE id = $2) ORDER BY created_at DESC, id DESC LIMIT 51`. One function turns rows into messages for snapshot, join and history.
- **Read rule:** a pure function in `rooms/policy.ts`, built on the entry policy, not a copy. `rooms` exports `readAccess(roomId, userId)`, which returns an `ErrorCode` or `null`.
- **Refresh:** `tokens.ts` gets one function `rotate(jti, userId)`, which returns the successor's `jti` or `null`. It is one Lua script (`client.eval`), so finding, replacing and creating happen in one step:
  - the value of `refresh:<jti>` is the user id → set it to `next:<new jti>` for 10 s, store `refresh:<new jti>` = user id for 7 days, return the new one;
  - the value is `next:<n>` and `refresh:<n>` is still that user id → return `n`;
  - else `null`.

  The cookie's token is signed from the `jti`, so the successor's token itself is never stored.

## Decisions (Opus's call, override if wrong)
- **Same successor instead of a second new token.** There is still only one live token per login, so a stolen old token gives nothing the thief could not have had before the rotation.
- **The retry still counts for the chat limit,** because the limit runs before the handler. A client that gets `RATE_LIMITED` tries again later with the same id.
- **The first message wins if the body differs.** The same id means the same message; a changed text needs a new id.
- **`before` is a message id, not a time.** JSON times are cut to milliseconds, which would skip or repeat messages.
- **`clientMessageId` in `chat:new`** links the event to the pending message, whichever of event and ack comes first. It is random and tells others nothing. Snapshot and history do not have it: after a reconnect the client sends the pending message again with the same id, and the ack settles it.
- **Page size is fixed at 50.** Nobody asked for a choice.
- **A closed room has no readable history,** the same as joining it. Summaries stay readable (023).
- **018b takes migration number 0006;** 019, 019b, 023 and 024 moved up by one, and 019 now depends on this spec. The runner refuses a lower number after a higher one, so numbers must follow the merge order.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/discussion/**`, `policy.ts`, `service.ts` and `index.ts` of `backend/src/modules/rooms/`, `tokens.ts`, `service.ts` and `http.ts` of `backend/src/modules/identity/`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `frontend/**`, `docs/**`; deleting messages (026), questions (024)

## Tests (written test-first by the area worker)
Worker commits `test(018b)` red first; tests are read-only after that commit. Nothing waits for 10 s: end the grace by expiring the Redis key.

New:
- `backend/tests/integration/socket/chat-retry.test.ts`: every line under `chat:send`. The other member receives exactly one `chat:new`. For the parallel case send from two sockets of one user. Retry after `PROBLEM`, after a reconnect and in the next session.
- `backend/tests/integration/http/messages.test.ts`: 120 messages, 60 of them with one identical `created_at` and others one microsecond apart: walking back gives all once, in order; exactly 50 left gives `hasMore: false`; deleted messages; a deleted `before`; `before` from another room; reactions; every refusal; a full room; same number of queries for 2 and 50 messages; fill a gap: 70 messages while a client is away, snapshot plus pages gives all 70.
- `backend/tests/integration/http/refresh-grace.test.ts`: every line under refresh. Compare the `jti` of the cookies and count the `refresh:*` keys of that user. Check that the old key has a TTL of at most 10 s.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `tests/integration/http/auth.test.ts`: end the grace of the old token before the line that expects 401 for it.
- Exact `chat:new` comparisons gain `clientMessageId: null`; exact acks of `chat:send` gain `data`.
- `packages/contracts/tests/schemas.test.ts`: rows for `clientMessageId` and the query.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `GET /api/rooms/:roomId/messages`, the grace in `POST /api/auth/refresh`, "Reliable chat" (`clientMessageId`, ack data), `NOT_A_MEMBER` and `MESSAGE_NOT_FOUND` over HTTP.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: log or store a refresh token, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Is 10 s long enough? A phone that loses the network for longer exactly while a refresh is under way must log in again. Default: 10 s as asked; because the successor is shared, a longer grace would be safe too.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_018b`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_018b TEST_REDIS_URL=redis://127.0.0.1:6379/4 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_018b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/4 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
