---
area: be
depends_on: [055]
parallel_with: [027, 027b, 028, 029, 030, 031d, 037]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/055-be-admin-and-roles.md, docs/specs/025-be-rhythm-and-explore.md]
---

# Spec 055b: Suspending accounts, and admins watching any room (backend)

## Goal
An admin can keep someone out of Nexus for a time or until further notice, with effect at once. An admin can watch every room, private ones too, as a silent viewer, and each look into a room that is not open to everyone is written down with a reason.

## Words used here
- **Suspended:** `status = 'suspended'` and `suspended_until` is null or in the future. One SQL expression in `identity` decides it, everywhere.
- **Pass:** a log line `room.enter` of this admin for this room whose `expires_at` is in the future.

## Acceptance criteria

**Migration `backend/migrations/0015_suspension.sql`** (the next free number if 0015 is taken)
- [ ] `users.suspended_until TIMESTAMPTZ`, nullable, with a check that it is set only when `status` is `suspended`. Accounts that are suspended today stay so until lifted.
- [ ] `admin_actions.expires_at TIMESTAMPTZ`, nullable: the end of a suspension or of a pass.

**Suspend and lift** (endpoints in `CONTRACTS.md`)
- [ ] `PUT /api/admin/users/:userId/suspension { until, reason, reportId? }`: `until` is in the future, or `null` for "until lifted". It replaces an earlier end. The same `until` again changes nothing.
- [ ] `DELETE` lifts it. A suspension that ended by itself counts as none.
- [ ] An admin, and so oneself, cannot be suspended: 403 `INVALID_TARGET`; the role is taken away first. A suspended account cannot become admin (055); one whose suspension has ended can.
- [ ] `reportId` only links the log line. The report of an anonymous question is refused with 400 before the user is looked at, whoever is named, so the answer never says whether the guess was right. A report is not compared with the user in any other case either.
- [ ] Log actions `user.suspend` (with `expires_at`) and `user.lift`; the rules of 055 for reasons, transactions and refusals hold.

**What a suspended person meets**
- [ ] 403 `SUSPENDED` with `until` from login, from refresh and from every request with a valid access token. A wrong password is `INVALID_CREDENTIALS` as for anybody, so nobody else learns of it. A `SUSPENDED` login does not count as a failed one.
- [ ] Refresh does not use up the token and leaves the cookie. After the end the same browser is logged in again.
- [ ] The handshake is refused with the same code and date in `error.data`.
- [ ] At the moment of the suspension all their sockets are disconnected, in a room or not. Their open stays are closed as after a kick: the others get `participant:left`, the control passes on, an empty session ends. Membership, roles and hosted rooms stay.
- [ ] An event that was waiting in the queue of such a socket is not carried out. A `room:join` in flight never ends with them in the room, and `room:join` itself refuses a suspended person with `SUSPENDED`.
- [ ] Nobody else is told that someone is suspended, or by whom: no event, profile, list or room answer differs from that of a person who left.
- [ ] It ends at `until` without a job and without anyone doing anything.

**Watching a room**
- [ ] `GET /api/rooms/:slugOrId/preview`, `POST .../join` with `silent: true`, `room:join` with `lurk: true` and `GET /api/rooms/:roomId/messages` let an admin with a pass in where the entry policy would say `BANNED`, `INVITE_REQUIRED` or `INVITE_INVALID`. `ROOM_NOT_FOUND` and `ROOM_CLOSED` hold for admins too. A full room does not matter to viewers (025).
- [ ] Without a pass an admin gets the same refusal as everyone. A public room needs none.
- [ ] `POST /api/admin/rooms/:roomId/entry { reason }` writes the pass, valid 2 hours. So nobody can be in such a room without a line in the log.
- [ ] The admin is a viewer in every way (025): no row in `room_members` or `session_participants`, no event in `domain_events`, no place; all commands but leaving and receiving video are `READ_ONLY`. `room:viewers` counts them like every viewer, and nothing tells their name or that they are an admin.
- [ ] A pass opens nothing else: not a visible join, a report as someone who may watch, or a mention, later not a note (036) or a group's chat (034).

**When the role is taken away**
- [ ] After the commit all sockets of that person are disconnected. Their client connects again, and `room:join` answers by the ordinary rules: in a room they watched with a pass they are out, in their own rooms they are back within the 30 s of 017.
- [ ] From that moment they receive nothing more from a room they watched with a pass. A `room:join` in flight does not end inside.

**Account (026b)**
- [ ] `moderation` in the export gains `suspensions`: for each suspension and lifting of the caller the date and the end, without reason, report or admin.
- [ ] Deleting an account: nothing new; the foreign keys of 055 do it.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- **`identity`:** the authenticating query, login, refresh and the handshake all go through one function `assertUsable(row)`, which throws `SUSPENDED`. `AppError` gets one optional field `until`, which the HTTP error handler and the ack send if it is set. On the handshake the error is put into `error.data`, which Socket.IO passes to the client.
- **Refresh** checks before `rotate` (018b).
- **Suspending** takes `lockAdmins` (055), then the user row, then uses the `sessions` part of 026b that closes the stays of a user and tells the others after the commit. Then `disconnectUser(userId)`, the function of 026b that disconnects all sockets. It also marks each socket as revoked; the pipeline skips queued events of a marked socket except `disconnect`. Ordinary disconnects do not change: a message sent just before closing the tab still arrives.
- **Entry policy:** one more input of the pure function in `rooms/policy.ts`, `hasPass`, used only when `silent` is true and after `ROOM_CLOSED`. `rooms` declares the port `hasPass(userId, roomId, tx)`, supplied by `admin`: role `admin` now **and** a live pass. It is asked only by the four calls above, and only after an ordinary refusal. The second look during `room:join` (016b, 025) uses it too.
- `room:join` reads from the database whether the person is suspended, not from `socket.data`. That also catches a handshake that was under way when the suspension came.

## Decisions (Opus's call, override if wrong)
- **An admin sees every room, as a viewer:** the user's decision, 2026-12-24.
- **The log line is the key.** With a flag in `room:join` each reconnect would need the reason again or go unlogged. This way there is one line per visit, and reconnecting works.
- **2 hours.** Longer than a study session, short enough that a new look needs a new reason. Someone already inside stays until they leave or reconnect.
- **A banned admin needs a pass for a public room too.** The rule is then one sentence: a pass is for what would be refused.
- **403, not 401,** for a suspended account: clients answer a 401 by refreshing.
- **The person sees the date, not the reason.** Reasons are written for admins and may point to whoever reported. The log keeps them.
- **An admin is never suspended.** The check in the database of 055 keeps it true, and the question "is the last active admin suspended?" cannot come up.
- **Hosted rooms stay with a suspended host.** Control passes on by 018; an admin can close the room. Passing it on could not be undone after a short suspension.
- **Disconnect everything when the role is taken away,** instead of finding the sockets that used a pass. It costs the person a reconnect.
- **Not for anonymous texts** (055). An admin who guesses can suspend someone by name, but the system neither confirms nor helps.
- **Known limits:** a request that had already passed the login check may still finish. That a viewer only receives video is kept by the client (015). In a private room people see that someone is watching, but not that it is an admin; the UI must say beforehand that this is possible (056).

## Where this meets earlier specs
| Spec | Conflict | What holds |
|---|---|---|
| 025 | `silent` skips only `ROOM_FULL`; a banned user sees `BANNED` | also a live pass of an admin |
| 025 | a viewer leaves no trace in any table | an admin's pass is in `admin_actions` |
| 016b | nobody without an invite enters a private room | an admin with a pass, as a viewer |
| 014b | a suspended user gets 401 over HTTP and can connect a socket | 403 `SUSPENDED`, and no socket |
| 026b | every user can export and delete | not while suspended (open question) |

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{admin,identity}/**`, the entry policy, its callers and the port in `backend/src/modules/rooms/**`, the entry and removal of sockets in `backend/src/modules/sessions/**`, the read rule in `backend/src/modules/discussion/**`, `appError.ts`, `http.ts`, `socket.ts` and `pipeline.ts` in `backend/src/platform/`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, the rest of `backend/src/platform/**`, `backend/src/modules/progress/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(055b)` red first; tests are read-only after that commit. Time is moved with SQL.

New:
- `backend/tests/integration/http/suspension.test.ts`: for a time, until lifted, changed, lifted, ended by itself; login with the right and a wrong password, and the login limit; refresh before and after the end with the same cookie; every kind of endpoint; bad `until`; an admin, oneself, unknown; making a suspended account and one whose suspension has ended an admin; each refusal leaves all tables equal; the report of an anonymous question gives the same bytes for its author and for someone else.
- `backend/tests/integration/socket/suspension.test.ts`: two tabs in a room, a viewer tab elsewhere and one socket outside are disconnected; the others receive exactly what they receive after a kick; the last person in a session; a host with a moderator present; an event queued behind a held lock is not carried out; a message sent just before an ordinary disconnect still arrives; a `room:join` and a handshake in flight; the handshake's `error.data`.
- `backend/tests/integration/http/admin-entry.test.ts`: private, unlisted, public, full, closed, and a room where the admin is banned; each of the four calls without a pass, with one, with an expired one, with one for another room, and with another admin's; a user with a planted pass line; a visible join; a report from outside; one log line per pass; row counts of all other tables unchanged.
- `backend/tests/integration/socket/admin-viewer.test.ts`: the count in `room:viewers` goes up and down by one; everything the others receive equals that of an ordinary viewer and holds nothing of the admin; every command is `READ_ONLY`; a reconnect with the same pass; **the role is taken away with an open socket:** it is disconnected, gets no later `chat:new`, and joining again is `INVITE_REQUIRED`; the same with a `room:join` in flight; in a room of their own they are back without `participant:left`.
- `backend/tests/unit/entry-policy.test.ts` (extended): `hasPass` for every status, visibility and member status, silent and visible.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `module-parity.test.ts`, "suspended account": 403 `SUSPENDED`, and the socket is refused.
- 055's tests: exact `AdminUser` gains `suspension`, exact `AdminAction` gains `expiresAt`. The export test gains `suspensions`.
- `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): under "Administration" the two suspension endpoints, the entry endpoint and "Suspended accounts"; `SUSPENDED` at the handshake.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further call that would accept a pass
- Never: let an admin into a refused room without a log line, tell a room that a viewer is an admin, log a reason, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- May a suspended person download their data or delete the account? Default: not while suspended; the server's owner can do it by hand on request.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_055b`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_055b TEST_REDIS_URL=redis://127.0.0.1:6379/9 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_055b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/9 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Every place that decides "suspended" and every place that asks for a pass
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
