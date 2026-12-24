---
area: be
depends_on: [016]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 016b: Invites, roles, kick and ban

## Goal
Let the host and moderators invite people to a private room (FR-07), and let them kick and ban with effect at once; let the host choose moderators (FR-10, FR-11). Backend only.

## Acceptance criteria

**Invites**
- [ ] Migration `0004_room-invites.sql` creates `room_invites`: `id` UUID key, `room_id` (cascade), `code` TEXT unique, `created_by` (user, set null on delete), `created_at`, `expires_at` NOT NULL, `revoked_at`; index on `room_id`.
- [ ] `POST /api/rooms/:roomId/invites` creates an invite: `code` is `crypto.randomBytes(16).toString('base64url')`, valid for 7 days, usable by any number of people. `DELETE /api/invites/:inviteId` revokes it; repeating that is 200 and keeps the first `revoked_at`.
- [ ] `POST /api/rooms/:roomId/join` accepts `inviteCode` (string, at most 64 characters). A join without a body still works.
- [ ] The 016 entry policy gets the state of the code (none, valid, invalid) as input. In row 4, a valid code lets the user in, no code is `INVITE_REQUIRED`, and an expired, revoked, unknown or other room's code is `INVITE_INVALID` (403) with one identical body. The order stays: a banned user with a valid code gets `BANNED`, a full room `ROOM_FULL`.
- [ ] The code is ignored when it is not needed: public room, host, active member. A bad code does not refuse them.
- [ ] Someone who entered by invite is an active member, so later joins need no code, also after the invite expires.

**Roles, kick, ban**: `PATCH /api/rooms/:roomId/members/:userId` takes exactly one of `role` (`moderator` | `member`) or `action` (`kick` | `ban` | `unban`); both, neither or another value is 400.

| Command | Who | Target must | Result |
|---|---|---|---|
| `role` | host | be an active member | the new role |
| `kick` | host, moderator | be an active member | `member_status = 'left'`, role `member` |
| `ban` | host, moderator | have a member row | `member_status = 'banned'`, role `member` |
| `unban` | host, moderator | have a member row | `banned` becomes `left`; any other status is unchanged |

- [ ] Checks, in this order: `ROOM_NOT_FOUND`, `ROOM_CLOSED`, caller's right (`NOT_HOST` for `role`, `NOT_MODERATOR` for the rest), target is the host or the caller (`INVALID_TARGET`), target row (`MEMBER_NOT_FOUND`). The first four are one pure function in `rooms/policy.ts`, also used by the invite endpoints and `GET .../access`. A moderator counts only with an active member row.
- [ ] Repeating a command that already has its result is 200 (a second kick is `MEMBER_NOT_FOUND`).
- [ ] After an unban the user may join a public room again; a private room needs an invite again.
- [ ] A kicked user can return: to a public room by joining, to a private one with a valid invite.
- [ ] `GET /api/rooms/:roomId/access` (host, moderator) returns live invites, moderators and banned users, as in `CONTRACTS.md`.

**Removal at once**
- [ ] Kick and ban close the target's open attendance in the room, in the same transaction as the member row (`left_at = clock_timestamp()`, never `now()`: that is the start of the transaction and can lie before a join that got the lock first, see the 016 review).
- [ ] After the commit and before the HTTP response, every socket of that user in that room (all tabs, lurkers too) gets `member:removed { roomId, userId, reason: 'kicked' | 'banned' }` and is then taken out with the effects of `room:leave`. The others see the usual `room:presence` and `room:user-left`; they do not get `member:removed`.
- [ ] After that, the removed sockets receive nothing from the room, their events ack `NOT_IN_ROOM`, and they stay connected. Their sockets in other rooms are untouched.
- [ ] A `room:join` in flight during a kick, a ban or a close never ends with the user in the room.
- [ ] A refused or failed command removes no socket.

**Compatibility**
- [ ] Today's frontend works without a change, `frontend/` typechecks, `architecture.test.ts` passes.

## Decisions (Opus's call, override if wrong)
- **Kick is an `action` next to ban and unban**, not a new endpoint. Plain `status` values would make kick and unban the same write, so a kick racing with a ban would lift the ban.
- **`GET /api/rooms/:roomId/access` was not in the plan.** Without it, after a reload nobody could find an invite to revoke or a person to unban, and the UI spec would need backend work. One read endpoint covers the settings panel.
- **Codes are stored as they are.** The panel shows the link again; a code is 128 random bits, lives 7 days and opens one study room.
- **Member commands take the same room row lock as joining** (016), so a join is either finished and then undone, or sees the ban.
- **Closing the gap in `room:join`:** after `socket.join` and setting `socket.data`, read room status and member status once more, before presence or any emit. Then check that `socket.data.roomId` is still this room, because a removal may have run during that read. If either fails, undo and ack the refusal, or `NOT_IN_ROOM` when already removed.
- **`rooms` declares two ports,** as closing a room already does: close attendance (on the open transaction) and remove the user's sockets (after the commit). `sessions` supplies both.
- **Only the removed user gets `member:removed`.** Telling the room that someone was banned shames them.
- **Kick and ban reset the role to `member`,** otherwise a banned moderator returns as one.
- **Invites created by a moderator stay valid** when that moderator is removed; the host sees and can revoke them.
- **No limit on the number of invites, and no clean-up job.** Expired rows are small.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: `backend/migrations/0004_room-invites.sql` (new), `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/rooms/**`, `backend/src/modules/sessions/**` (close attendance, remove sockets, `room:join` re-check), the file that holds the join use case, `backend/src/main/**` and the app setup file (wiring, `/api/invites`), `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `frontend/**`, `docs/**`; reports and message deletion, control while the host is away (018), room preview and silent HTTP join, presence rewrite (017)

## Tests (written test-first by the area worker)
Worker commits `test(016b)` red first; tests are read-only after that commit.

New:
- `backend/tests/unit/member-policy.test.ts`: a table of caller (host, moderator, member, removed moderator, outsider) × command × target (member, moderator, host, self), and the check order.
- `backend/tests/integration/http/invites.test.ts`: create, join, re-join without a code after expiry (set `expires_at` with SQL); expired, revoked, unknown and other-room codes give identical bodies and write no rows; ignored codes; banned and full with a valid code; who may create, list and revoke; closed room; unknown invite; two invites differ and match `/^[\w-]{22}$/`.
- `backend/tests/integration/http/members.test.ts`: every row of the command table, repeats, bad bodies and ids, unban then join in a public and a private room, a promoted moderator can invite and a demoted one cannot, the `access` response.
- `backend/tests/integration/socket/member-removed.test.ts`: a target with two tabs and a lurking socket; the target's socket in another room stays; what the others receive; no `chat:new` afterwards; `chat:send` acks `NOT_IN_ROOM`; attendance closed; a refused command emits nothing. Race: hold the room row lock from a separate client, start `room:join` and then a ban, wait until both are blocked (`pg_stat_activity`, as in 016), release, and assert that the target is not in the room and has no open attendance.
- `backend/tests/unit/`: the re-check in `room:join` with a fake that removes the member, and one that clears `socket.data`, during the second read.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `entry-policy.test.ts` (016): the new input, and rows for valid and invalid codes.
- `architecture.test.ts` (014b): add `room_invites` to the tables of `rooms`, only if it is not listed.
- `packages/contracts/tests/schemas.test.ts`: rows for the join and member bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Codes for room access" (016b rows), `inviteCode` on `POST /api/rooms/:roomId/join`, `POST /api/rooms/:roomId/invites`, `DELETE /api/invites/:inviteId`, `GET /api/rooms/:roomId/access`, `PATCH /api/rooms/:roomId/members/:userId`, server event `member:removed`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond `0004`, edits outside scope, a test or contract that looks wrong
- Never: log invite codes, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- May a moderator kick or ban another moderator? Default: yes, as in the plan (only the host and oneself are protected).

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_016b`
- Test: `npm run typecheck && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_016b TEST_REDIS_URL=redis://127.0.0.1:6379/2 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_016b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/2 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
