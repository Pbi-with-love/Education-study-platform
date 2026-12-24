---
area: be
depends_on: [013, 014, 014b]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 015: One checked path for every socket event

## Goal
Send every client → server event through one pipeline that checks payload, room and role, and answers with an ack. This closes the holes that let outsiders, lurkers and other rooms act in a room (NFR-08), and the private-room leak in the knowledge feed.

## Acceptance criteria

**Pipeline (`backend/src/platform/`)**
- [ ] All 20 events in `clientEventSchemas` are registered through the pipeline; no module calls `socket.on` for a client event itself. `disconnect` uses the same per-socket queue.
- [ ] Steps, in order: per-socket event cap → `clientEventSchemas[event]` parse → `payload.roomId` equals `socket.data.roomId` (not for `room:join`) → role check → optional extra limit → handler → ack. Codes and messages as in `CONTRACTS.md` "Error codes" and "Ack and checks".
- [ ] The handler receives the parsed payload plus `roomId`, `sessionId` and `user` from `socket.data`. No handler reads `sessionId` from the payload.
- [ ] A typed error (`AppError` with a `code`) acks that code. Anything else logs `console.error('[socket <event>]', error)` and acks `INTERNAL` with `'Something went wrong.'`. Refusals are not logged.
- [ ] A missing, `null` or non-object payload acks `INVALID_INPUT`, with or without an ack callback. Today it throws outside any `catch` and can stop the server.
- [ ] Events of one socket run in order; a failing event does not block the next one; sockets do not wait for each other. `room:join` followed at once by `participant:status` works.
- [ ] The platform code imports no module and does not interpret access levels: the role check is a function passed in by `main/container.ts`.

**Rules (pure functions)**
- [ ] `rooms/policy.ts`: who may join (room status and `member_status = 'active'`), and who may send an event of access level `viewer`, `member` or `host`, given `{ isHost, isLurker }`. Each returns an error code or `null`.
- [ ] `discussion/policy.ts`: chat is locked while the phase is `PROBLEM`, for everyone including the host. Reactions are not locked. This is the rule in `frontend/src/features/study-room/components/ActiveRoomView.tsx`.

**Bugs fixed**
- [ ] `room:join` needs an active `room_members` row, also for lurkers. `socket.data.roomId` and `sessionId` come from the database (the room's id and its open session). Refused joins leave no presence, no Socket.IO room and no `socket.data`.
- [ ] Joining a second room, or the same room with another `lurk` value, leaves the first one as `room:leave` does. After it, the socket receives nothing from the first room. Repeating the same join keeps the phase and the timer.
- [ ] A lurker's chat, reaction, status, media and `participant:screen-share` events are refused with `READ_ONLY` and nobody receives anything.
- [ ] `reaction:send` and `reaction:remove` on a message of another room, or a deleted one, ack `MESSAGE_NOT_FOUND`; no row changes, nothing is emitted. A repeated reaction behaves as today.
- [ ] All six signalling events work between two sockets in the same room, lurkers included, so lurkers keep receiving video as today. An outsider or a sender in another room gets `NOT_IN_ROOM`; a target outside the room gets `PEER_NOT_FOUND`. A room id as `targetSocketId` reaches nobody.
- [ ] `GET /api/rooms/knowledge-feed` returns only messages of public rooms that are active or archived, filtered before the limit of 10.

**Limits**
- [ ] Chat: 5 messages per sliding 5 s per user, across all of the user's sockets. The sixth acks `RATE_LIMITED`. Reconnecting does not reset it.
- [ ] All events: 500 per 10 s per socket, checked on arrival, before queueing.

**Compatibility**
- [ ] Event names, payloads and server events do not change; today's frontend works without passing an ack. `npm run typecheck` passes in `frontend/` with no edit there.
- [ ] `architecture.test.ts` (014b) passes with its existing checks unchanged; it only gains the ones below.

**Tighter architecture test (added after the 014b review)**
- [ ] `backend/tests/unit/architecture.test.ts` also catches, each with a negative example: comma joins (`FROM a, user_profiles`), quoted or schema-qualified tables (`"public"."t"`), `UPDATE ONLY`, `TRUNCATE`, `db.query?.(`, `import()` with a backtick path or an inner comment, paths that climb out through `src/` and back in, and `pg/...` subpaths. A table name built with `${...}` is refused outright. Existing checks stay; no exceptions list. Changing this file is allowed in the `test(015)` commit only.

## Decisions (Opus's call, override if wrong)
- **HTTP codes, HTTP validation and the login limit are spec 015b.** Together they are too much for one worker.
- **The event cap runs first**, before the checks in the architecture rule's order. Otherwise a flood still costs one role query per event and an unbounded queue. The chat limit keeps the documented place, after the role check.
- **Each module declares its events' access level where it registers them** (`socket.ts`). The table test below iterates over `clientEventSchemas`, so an unregistered or unprotected event fails.
- **Limits live in process memory**, one small sliding-window helper with an injected clock, used by both. Mark it `shortcut: one server process, move to Redis when a second one runs`. Entries older than their window must not pile up.
- **The host may use host controls while lurking.** Today's UI shows them to a lurking host.
- **Lurkers may signal.** Their browser sends the offer that brings them everyone's video. Known limit: the server does not inspect SDP, so "receive only" for a lurker is kept by the client. Leave a `shortcut:` comment saying so.
- **IDs use `z.guid()`, not `z.uuid()`.** Postgres accepts any UUID-shaped value; the strict form would refuse ids that already exist.
- **`mediaState` fields become optional in the schema.** Today's frontend never sends `isScreenSharing`, so the 013 schema would refuse every join.
- **`sessionId` stays required where 013 requires it**, although ignored. The join payload is reworked in 017.
- **Limits on size:** chat body 4000 characters, `durationMinutes` 180 (the UI offers at most 25; a huge value overflows `setTimeout` and ends at once).
- **An active room without an open session refuses `room:join` with `ROOM_CLOSED`.** HTTP join always opens one first.
- **The pomodoro service loses its own `isHost` check.** The pipeline does it; two checks mean two queries and two places for one rule.
- **The feed gets the public room ids from an exported `rooms` function**, passed to the `discussion` query. Joining `study_rooms` would break table ownership, and filtering after `LIMIT` could return an empty feed. Mark it `shortcut: loads all public room ids, revisit at thousands of rooms`.
- **Closing a room keeps its two code paths** if 014b left two. This spec changes who may call it, not what it does.

## Scope
014b defines the exact paths, so files are named by module and kind.
- May edit:
  - `backend/tests/integration/socket/close-once.test.ts` (first case only, in the `test(015)` commit: an unknown or unjoined room acks `NOT_IN_ROOM` with no event, as `CONTRACTS.md` says)
  - `backend/tests/unit/architecture.test.ts` (in the `test(015)` commit only)
  - `packages/contracts/src/**` (tighten socket schemas; optional `ack` in `ClientToServerEvents`; new `errors.ts` with the types `ErrorCode` and `AckResult`), `packages/contracts/tests/schemas.test.ts`
  - `backend/src/platform/**` (pipeline, limiter, `AppError`), `backend/src/main/container.ts` and the socket server wiring
  - `backend/src/modules/{rooms,sessions,discussion}/**`: `socket.ts`, `policy.ts`, and the smallest needed parts of `service.ts`, `repository.ts`, `index.ts`
  - `backend/tests/**` as listed under Tests
- Delete: the old socket `guard` helper, once nothing uses it
- Must not touch: any `package.json` or lockfile, `backend/migrations/**`, `frontend/**`, `docs/**`, HTTP handlers and HTTP errors (015b), private/full/banned entry and the host-role bug (016), presence by user and `room:snapshot` (017), timer storage (018)

## Tests (written test-first by the area worker)
Worker commits `test(015)` red first; tests are read-only after that commit. Assert on acks (`socket.timeout(2000).emitWithAck`) instead of waiting for silence where possible.

New:
- `backend/tests/integration/socket/access.test.ts`, table-driven, one row per event with a valid payload. Type the table so a missing event is a type error, and also compare its keys with `clientEventSchemas` at run time. For every event:
  1. **Outsider** (signed in, not a member, socket connected): `NOT_IN_ROOM`; `room:join` gives `NOT_A_MEMBER`.
  2. **Other room:** a socket that joined room B sends room A's id: `NOT_IN_ROOM` (all but `room:join`).
  3. **Bad payload:** `undefined`, `null`, a string, `{}` and a non-UUID `roomId`: `INVALID_INPUT`, and the server still answers afterwards.
  4. **Lurker** and **plain member:** the result from the "Who may send" table in `CONTRACTS.md`.
  5. After the refusals, the host's socket received nothing, and message, reaction and cycle row counts did not change.
- `backend/tests/integration/socket/trust-holes.test.ts`, one test per bug above: member removed from `room_members` or with another `member_status` cannot join (also with `lurk`); chat lock on and off, for host and guest, with reactions still allowed; reaction across rooms, send and remove; signalling from a lurker to a participant and the answer back both arrive, while signalling to a socket in another room, to an unjoined socket and to a room id reaches nobody; join then immediate `participant:status`; switching rooms; a wrong `sessionId` in `chat:send` is ignored and the row has the open session; the sixth chat message, also from a second socket of the same user; an event without an ack still works.
- `backend/tests/integration/http/feed-privacy.test.ts`: eleven reacted messages in a private room and one in a public room return only the public one; archived public is shown; paused and unlisted are not.
- `backend/tests/unit/`: pipeline (order with a slow handler, continues after a throw, `INTERNAL` hides the message, event cap), limiter with a fake clock, and both `policy.ts` files.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `tests/helpers/socket.ts` `setup()`, `no-ai.test.ts` `joinPair()`, `join-closed.test.ts` `roomAndGuest()`: the guest calls `POST /api/rooms/:id/join` first.
- `join-closed.test.ts` "invalid room lookup": expects ack `INVALID_INPUT`, no event, no log.
- `chat-ids.test.ts`: set the phase to `DISCUSSION` before chatting; cause the failed insert by deleting the `room_sessions` row, not with a bad `sessionId`.
- `handler-errors.test.ts`: bad ids ack `INVALID_INPUT` without a log; with the session row deleted, `chat:send` (phase `DISCUSSION`) and `pomodoro:start` log once each and ack `INTERNAL`; the socket stays connected.
- The two unit tests that build the pomodoro service: drop `isHost`.
- `packages/contracts/tests/schemas.test.ts`: UUIDs in valid rows; new rows for a non-UUID id, a 4001-character body, `durationMinutes` 181, and `mediaState` without `isScreenSharing`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Codes used by sockets", "Ack and checks for every client → server event", and the filter on `GET /api/rooms/knowledge-feed`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, schema changes, edits outside scope, a test or contract that looks wrong
- Never: edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- None.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_015`
- Test: `npm run typecheck && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_015 TEST_REDIS_URL=redis://127.0.0.1:6379/1 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_015?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/1 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rn "socket\.on(" backend/src` showing only the pipeline
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
