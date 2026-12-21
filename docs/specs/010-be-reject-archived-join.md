---
area: be
depends_on: [009]
parallel_with: [011]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md]
---

# Spec 010: Refuse joining a closed room (HTTP and socket)

## Goal
This is a bug fix and adds no feature. Today `POST /api/rooms/:roomId/join` on a closed (`archived`) room returns 200 and opens a new session. After this spec, only rooms with `status = 'active'` can be joined. HTTP returns 409 and writes nothing. Socket `room:join` on a non-active room emits nothing, the same as any other failed guard.

## Acceptance criteria
- [ ] **HTTP closed room.** `POST /api/rooms/:roomId/join` on a room with `status = 'archived'` returns `409 { ok: false, message: 'This room is closed.' }`. For that room, the call adds no `room_sessions` row, no `session_participants` row and no `room_members` row, and changes no existing row (it is inside the transaction, before `upsertRoomMember`).
- [ ] **HTTP paused room.** The same request on a room with `status = 'paused'` returns the same 409.
- [ ] **HTTP unchanged.** An unknown room still returns `404 'Room not found.'`. An active room returns the same 200 body as today.
- [ ] **Socket closed room.** `room:join` with valid `roomId` and `sessionId` for an archived room emits nothing to the sender (no `room:joined`) and nothing to the room's other sockets (no `room:user-joined`, no `room:presence`). The socket does not join the socket.io room, and `socket.data.roomId` stays unset. The same holds with `lurk: true`. The socket stays connected.
- [ ] **Socket unchanged.** `room:join` on an active room emits the same events with the same payloads as today, for both a visible join and a lurker join. A missing `roomId`/`sessionId` still emits nothing.
- [ ] **Socket DB error.** If the room lookup throws (for example, `roomId` is not a UUID), the error is logged as `console.error('[socket room:join]', error)` through the existing `guard`, and nothing is emitted.
- [ ] **Disconnect race.** If the socket disconnects while the lookup is still pending, the handler adds no participant (it checks `socket.connected` after the `await`).
- [ ] Every other existing test passes unchanged, and `npm run typecheck` exits 0.

## Decisions (Opus's call, override if wrong)
- 409 `'This room is closed.'`, not 404. Why: the room exists, so 404 would be misleading, and 409 already means "conflicts with current state" in this API (`'Username is already taken.'`). FE spec 011 can show `message` as it is.
- One message for every non-active status (`archived`, `paused`). Why: nothing sets `paused` today, so a second message would be a feature nobody asked for.
- HTTP fix: in `roomService.joinRoomById`, right after the not-found check, add `if (room.status !== 'active') throw new HttpError('This room is closed.', 409);`. `RoomRow` already has `status`. Why: the smallest diff, and it runs before any write.
- Socket fix: wrap the `room:join` handler in `guard('room:join', async …)`. After the field check, `await` a new `realtime.isActive(roomId)` (`(await loadRoom(roomId))?.status === 'active'`), and return if it is false or `!socket.connected`. The rest of the body stays as it is. Why: it reuses `realtimeRepository.room` (which already selects `status`) and the existing guard and log pattern, so no new event or ack is needed. The contract says a failed guard emits nothing.
- The socket does not check that `sessionId` belongs to the room. Why: that is out of scope, and `signaling.test.ts` joins as a lurker with a random `sessionId`.
- The one existing assertion that pins the bug must change. Edit the last line of `tests/integration/http/rooms.test.ts` (`expect((await action('join').expect(200)).body.sessionId).not.toBe(sessionId);`) in the `test(010)` commit so it expects the 409 instead. Why: it asserts the buggy behaviour. This is the only allowed edit to an existing test.
- New tests go in new files. The worker sets a room to closed with `db.query("UPDATE study_rooms SET status=$2 WHERE id=$1", …)` from `helpers/fixtures.ts`, or for archived by calling the real `POST /close`. Why: it is black-box and uses the existing helpers.

## Scope
- May edit: `backend/src/services/roomService.ts`, `backend/src/services/realtimeService.ts`, `backend/src/socket/handlers/room.ts`, `backend/tests/integration/http/rooms.test.ts` (only the one line above, only in `test(010)`), `backend/tests/integration/http/join-closed.test.ts` (new), `backend/tests/integration/socket/join-closed.test.ts` (new)
- Must not touch: every other existing test, `backend/tests/helpers/**`, `backend/tests/unit/fakes.ts`, `backend/schema.sql`, `backend/src/repositories/**`, `backend/package.json`, `backend/package-lock.json`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(010)` red first; tests are read-only after that commit.
- `backend/tests/integration/http/join-closed.test.ts` (use `register`, `createRoom`, `api`, `db`, `error` from `helpers/fixtures.ts`):
  1. Host creates a room and closes it with `POST /close`. Count the `room_sessions`, `room_members` and `session_participants` rows for the room. A second user calls `POST /join`, which gives `409 error('This room is closed.')`. All three counts are unchanged. Red today (200).
  2. A room is set to `status='paused'` via `db`. `POST /join` gives the same 409. Red today.
  3. Guard: an active room still gives 200, and an unknown UUID still gives `404 'Room not found.'`. Green on both commits.
- `backend/tests/integration/socket/join-closed.test.ts` (use `register`, `createRoom`, `api` and `connect`, `waitFor`, `expectNoEvent` from the helpers; do not use `setup()`, because it joins the room first):
  1. Host creates a room, then closes it with `POST /close`. A connected guest emits `room:join` with `{ roomId, sessionId }`. Expect `expectNoEvent(guest, 'room:joined')` and `guest.connected` to be true. Red today.
  2. The same with `lurk: true`, which gives no `room:joined`. Red today.
  3. Guard: on an active room, `room:join` still gives `room:joined`. Green on both commits.
- `backend/tests/integration/http/rooms.test.ts`: only the last line changes, to `await action('join').expect(409, error('This room is closed.'));`.
- Runner setup: none.

## Contract changes
- `POST /api/rooms/:roomId/join`: adds the error `409 'This room is closed.'` for a non-active room (planned, spec 010).
- Socket `room:join`: adds the guard "room exists with `status = 'active'`", where a failure emits nothing, and a DB error is logged as `[socket room:join]` (planned, spec 010).
- `GLOSSARY.md`: adds the term `Closed room`.

## Boundaries
- Always: run `npm test` and `npm run typecheck` before reporting, follow `docs/memory/CONVENTIONS.md`, and make the smallest diff that passes.
- Ask first (via `orca orchestration ask`): any new dependency, any edit outside scope, any other existing test that fails because `room:join` is now async (do not edit that test).
- Never: add a new socket event or ack, edit existing tests beyond the one allowed line, edit or delete tests after `test(010)`, write `docs/memory` or `docs/specs`, commit secrets, push or merge.

## Open questions
- Should a closed room be able to reopen (host rejoins and starts a new session)? Default: no. Closed means closed, and this matches the plan "join only active rooms".

## Commands
- Prereq: Postgres and Redis run locally, then `cd backend && npm install`
- Test: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test && npm run typecheck`
- Fast loop: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15 npx vitest run tests/integration/http/join-closed.test.ts tests/integration/socket/join-closed.test.ts tests/integration/http/rooms.test.ts`
- Run: `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start`, then `curl -s http://127.0.0.1:4000/health`

## Playwright
None (no UI).

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (implementer, Terra test run)
- The test-commit SHA, showing the new red tests failing and the guard tests passing at `test(010)`. The full test output re-run by the worker lead (command + pass/fail counts)
- `npm run typecheck` output, `npm start` + `/health`
- Open issues / assumptions

## Failure semantics
A non-zero test exit, or a test changed after the red commit, means the task failed (not a deliverable).
