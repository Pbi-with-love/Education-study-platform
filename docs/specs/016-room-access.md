---
area: be
depends_on: [015b]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 016: One rule for who may enter a room

## Goal
Decide entry in one policy function, used by HTTP join and socket `room:join`, so private and full rooms and banned users are refused with their own `code` and nothing is written (FR-08). Let a room be created private with a capacity (FR-06), and stop a re-join from demoting the host. Invites, roles, kick and ban commands follow in 016b.

## Acceptance criteria

**Entry policy**
- [ ] One pure function in `rooms/policy.ts` returns an `ErrorCode` or `null`. Checks, in this order, first match wins:

| # | Condition | Code | HTTP |
|---|---|---|---|
| 1 | room does not exist | `ROOM_NOT_FOUND` | 404 |
| 2 | `status` is not `active` | `ROOM_CLOSED` | 409 |
| 3 | the user's `member_status` is `banned` | `BANNED` | 403 |
| 4 | `visibility` is not `public`, and the user is neither the host nor an active member | `INVITE_REQUIRED` | 403 |
| 5 | the room is full, and the user is neither the host nor inside | `ROOM_FULL` | 409 |

- [ ] The host is `study_rooms.host_user_id`. An active member has `member_status = 'active'`. Inside means an open attendance row in the room's open session. Full means the number of open attendance rows in that session is at least `max_capacity`.
- [ ] HTTP join and `room:join` both call it. `room:join` then also needs an active member row, else `NOT_A_MEMBER` as today. No other code decides entry; the join rule from 015 is replaced, not kept beside it.
- [ ] A refused HTTP join leaves `room_members`, `room_sessions`, `session_participants`, `achievements` and `user_achievements` unchanged. A refused `room:join` also leaves no presence, Socket.IO room or `socket.data`.
- [ ] An allowed `room:join` opens an attendance row if the user has none (for example after an HTTP leave), so nobody is in a room without using a place. If a row is open, nothing changes.
- [ ] Two parallel joins for the last place, HTTP or socket in any mix: exactly one succeeds, the other gets `ROOM_FULL` and writes nothing. A join running in parallel with closing the room ends either inside and then closed, or as `ROOM_CLOSED`; never as an open session or attendance row in a closed room.

**Roles**
- [ ] Joining never changes an existing `role`. It sets only `member_status = 'active'` and `last_joined_at`. A new row gets `host` if the user is the room's host, else `member`.
- [ ] Migration `0003_host-roles.sql` sets `role = 'host'` on the member row of each room's `host_user_id`. No other row changes.

**Creating a room**
- [ ] `POST /api/rooms` accepts `visibility` (`public` | `private`, default `public`) and `maxCapacity` (integer 2 to 20, default 10). Anything else, including `unlisted`, `"5"` and `2.5`, is 400 `INVALID_INPUT`.
- [ ] Every `Room` in a response has `maxCapacity: number`, also in the shared `Room` type.
- [ ] `roomType: 'private'` still says nothing about privacy; only `visibility` does.

**No leaks**
- [ ] `GET /api/rooms`: `publicRooms` has public rooms only. `history` has only rooms where the user is an active member; so does `GET /api/users/last-session`.
- [ ] `GET /api/topics/trending` counts only public rooms and their members. A topic used only by non-public rooms is not listed. A topic with no rooms at all still is.
- [ ] Creating a private room never renames an existing topic.
- [ ] The knowledge feed stays public only (015).

**Compatibility**
- [ ] A public room under its capacity behaves as today for today's frontend. `npm run typecheck` passes in `frontend/` with no edit there. `architecture.test.ts` passes.

**Rule in the right module (added after the 015 review)**
- [ ] The `room:close:error` special case moves from `backend/src/main/container.ts` into the `rooms` module, and the container only wires it. Behaviour and payload stay the same; the existing close tests pass unchanged.

## Decisions (Opus's call, override if wrong)
- **Split in two:** this spec is the rule, 016b is invites and moderation. Until 016b only the host and existing members can enter a private room.
- **One row lock makes the last place safe:** the entry transaction starts with `SELECT ... FROM study_rooms WHERE id = $1 FOR NO KEY UPDATE`, then reads membership and places in later statements, applies the policy, then writes. Not `FOR UPDATE`: that also blocks every chat insert, through its foreign key. Closing already updates the same row, which gives the close guarantee; it must touch `study_rooms` first.
- **`rooms` declares one port for places** (`count` and `inside` for a room and user, on the open transaction). `sessions` supplies it, `main/container.ts` connects them. `rooms` never names a session table.
- **Privacy is checked before fullness,** so an outsider does not learn that a private room is full.
- **The host may exceed the limit by one.** Reserving an empty seat would confuse everyone else.
- **A lurker uses a place,** as today: HTTP join opens the attendance before the client says it lurks.
- **No upper check on capacity in the database.** The API limit is enough, and old rows may differ.
- **The host-role repair is a migration,** because today's bug has already written wrong roles, and 016b reads them.

## Scope
014b defines the exact paths, so files are named by module and kind.
- May edit: `backend/migrations/0003_host-roles.sql` (new), `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/rooms/**`, `backend/src/modules/sessions/**` (place count, attendance on `room:join`), the module file that serves `last-session`, the file where 014b put the join use case, `backend/src/main/**` (wiring), `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `frontend/**`, `docs/**`, invites and member commands (016b), closing attendance on disconnect (017)

## Tests (written test-first by the area worker)
Worker commits `test(016)` red first; tests are read-only after that commit.

New:
- `backend/tests/unit/entry-policy.test.ts`: a table over the policy: each row above, the order when several apply, and the exceptions for host, member and inside. `unlisted` behaves like `private`.
- `backend/tests/integration/http/room-entry.test.ts`:
  - each refusal with status, `code` and unchanged row counts in the five tables (set bans and `unlisted` with SQL);
  - in a full room: someone inside re-joins, the host enters, a member who left is refused; after a leave the place is free;
  - host re-join keeps `host`, a moderator keeps `moderator`;
  - last place: from a separate client hold `SELECT ... FOR UPDATE` on the room row, start two joins, wait until two backends of this database have `wait_event_type = 'Lock'` in `pg_stat_activity`, then commit. The same with join against close.
- `backend/tests/integration/socket/room-entry.test.ts`: `BANNED`, `INVITE_REQUIRED` (outsider, private room) and `ROOM_FULL` by ack; `room:join` after an HTTP leave opens one attendance row, and gets `ROOM_FULL` if the place was taken; a repeated `room:join` adds no row.
- `backend/tests/integration/http/room-privacy.test.ts`: create with the new fields, defaults and bad values; lobby, history, last-session (also after a ban) and trending, including the private-only topic, the unused topic and the rename case.
- `backend/tests/integration/db/host-roles.test.ts`: run the SQL of `0003` on a demoted host, a moderator and a member; only the host's row changes.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `join-race.test.ts` (014): wait for two blocked backends through `pg_stat_activity` as above, not for two waiters on one table. With the room lock the second join waits on the room row.
- `trust-holes.test.ts` (015): a `banned` member gets `BANNED`, not `NOT_A_MEMBER`.
- The 015 unit test of the join rule: remove the cases replaced by `entry-policy.test.ts`.
- `rooms.test.ts`: the exact `Room` gains `maxCapacity: 10`.
- `tests/helpers/fixtures.ts`: `createRoom` takes optional extra body fields.
- `packages/contracts/tests/schemas.test.ts`: rows for `visibility` and `maxCapacity`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Codes for room access" (016 rows), `Room.maxCapacity`, `GET /api/rooms`, `POST /api/rooms`, `POST /api/rooms/:roomId/join`, `GET /api/users/last-session`, `GET /api/topics/trending`, `room:join`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond `0003`, edits outside scope, a test or contract that looks wrong
- Never: connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Until 017 a closed tab keeps its attendance row open, so it keeps its place and a room can look full. Default: accept, and do not release 016 without 017.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_016`
- Test: `npm run typecheck && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_016 TEST_REDIS_URL=redis://127.0.0.1:6379/2 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_016?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/2 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Where the policy function is called from (two call sites)
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
