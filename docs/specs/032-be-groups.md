---
area: be
depends_on: [055b]
parallel_with: [028, 029, 030, 031, 037]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 032: Study groups (backend)

## Goal
Up to 12 people form a lasting group with a name and a logo. They come in by a link or a personal invitation, and the group always has one owner (FR-36, first part). The room, the streak and the chat of a group follow in 033 and 034.

## Words used here
- **Owner:** the one member who runs the group (`owner_user_id`, the only place that says so).
- **Moderator:** a member the owner chose to help with people (`group_members.role`). A right in this one group, in no room and no other group.
- **Invite link:** one code per group, valid 7 days, for any number of people.
- **Invitation:** the owner or a moderator invites one user by username; it waits until that user accepts or declines, or the owner or a moderator takes it back.

## Acceptance criteria

**Migration `backend/migrations/0013_study-groups.sql`** (the next free number if 0013 is taken)
- [ ] `study_groups`: `id` UUID key, `name` VARCHAR(60), `icon` and `color` VARCHAR(20), `time_zone` VARCHAR(80), `owner_user_id` → users, `invite_code` TEXT unique and `invite_expires_at` (both nullable), `created_at`. Everything but the two invite columns is NOT NULL. The owner's foreign key has no delete action, so the database refuses to lose an owner by accident.
- [ ] `group_members`: `group_id`, `user_id` (both cascade), `joined_at` NOT NULL, `role` VARCHAR(20) NOT NULL default `member`, one of `member`, `moderator`; primary key `(group_id, user_id)`, index on `user_id`. The owner's row says `member`.
- [ ] `group_invitations`: `group_id`, `user_id` (both cascade), `invited_by` (set null), `created_at`; primary key `(group_id, user_id)`, index on `user_id`.

**Groups** (shapes in `CONTRACTS.md`)
- [ ] `POST /api/groups { name, icon, color }`: name 1 to 60 characters after trim, `icon` and `color` from the fixed lists. The creator is owner and first member. `time_zone` is the creator's stored zone, else `UTC`.
- [ ] `GET /api/groups`: my groups, by name, and the invitations waiting for me. `GET /api/groups/:groupId`: the group with its members, longest first. The invite link and the waiting invitations are filled in for the owner and the moderators only.
- [ ] `PATCH /api/groups/:groupId` changes name, icon or color: owner only.
- [ ] **Someone who is not a member gets 404 `GROUP_NOT_FOUND` everywhere, with the same body as for an unknown id.** A member without the right gets 403: `NOT_OWNER` for the owner's commands, `NOT_MODERATOR` for those a moderator may use too.

**Who may do what** (one pure function, used by every command)

| Command | Owner | Moderator | Member |
|---|---|---|---|
| read the group, leave | yes (leaving: see below) | yes | yes |
| make or withdraw the invite link; invite; take back anyone's invitation | yes | yes | `NOT_MODERATOR` |
| remove an ordinary member | yes | yes | `NOT_MODERATOR` |
| remove a moderator | yes | `INVALID_TARGET` | `NOT_MODERATOR` |
| remove the owner or oneself | `INVALID_TARGET` | `INVALID_TARGET` | `NOT_MODERATOR` |
| make someone a moderator or a member again | yes | `NOT_OWNER` | `NOT_OWNER` |
| name, icon, color; hand over | yes | `NOT_OWNER` | `NOT_OWNER` |

- [ ] `PATCH /api/groups/:groupId/members/:userId { role: 'moderator' | 'member' }`: owner only. Themselves is `INVALID_TARGET`, no member is 404 `MEMBER_NOT_FOUND`, the same role again is 200 and changes nothing.

**Coming in**
- [ ] `POST /api/groups/:groupId/invite-link` makes a new code (as in 016b) for 7 days; an older link stops working. `DELETE` withdraws it. Owner and moderators.
- [ ] `POST /api/groups/:groupId/invitations { username }`: the username matches exactly, or as the only one when case is ignored; else 404 `USER_NOT_FOUND`. A member is 409 `ALREADY_MEMBER`. Inviting again is 200 and changes nothing. At most 20 per 10 minutes per person who invites, then 429.
- [ ] A new invitation writes the event `group.invited` (user = the invited one, payload `{ groupId }`) in the same transaction. No handler yet.
- [ ] `DELETE /api/groups/:groupId/invitations/:userId`: the owner or a moderator takes it back, or the invited person declines. Repeating it is 200.
- [ ] `GET /api/groups/:groupId/preview?inviteCode=` for holders of a valid link, invited people and members: name, logo, owner's name, number of members, `isMember`, `isFull`. No member list.
- [ ] `POST /api/groups/:groupId/join { inviteCode? }`: an invitation or a valid code lets the user in and removes their invitation. Already a member: 200, nothing changes. Full: 409 `GROUP_FULL`. A bad code (expired, withdrawn, unknown, another group's, unknown group): 403 `INVITE_INVALID`, one identical body.
- [ ] Never more than 12 members: two joins at once for the last place give one member and one `GROUP_FULL`.

**Going out**
- [ ] `POST /api/groups/:groupId/leave`. The owner of a group with other members gets 409 `OWNER_MUST_HAND_OVER`. The last member leaving deletes the group.
- [ ] `PUT /api/groups/:groupId/owner { userId }`: the owner hands over to a member and stays as an ordinary member. The new owner's `role` becomes `member`. A `userId` that is no member: 404 `MEMBER_NOT_FOUND`.
- [ ] `DELETE /api/groups/:groupId/members/:userId`: the owner or a moderator removes a member, as in the table. The invite link is withdrawn in the same transaction, so the person cannot walk back in.

**Live**
- [ ] One function `emitToUsers(userIds, event, payload)` in `platform/socket.ts`, built on a Socket.IO room per user that every socket enters on connection. The `achievement:unlocked` sender of 019b uses it; its loop and its `shortcut:` comment go. What clients receive does not change.
- [ ] After each commit that changes a group, its members, their roles, its owner, its link or its invitations: `group:changed { groupId }` to all members, and to the person who has just left, was removed, was invited or whose invitation ended. Nothing else is in it.

**Account (026b)**
- [ ] Deleting an account hands each group they own to the moderator who has been a member longest, else to the member who has been there longest, or deletes the group if there is none, in the same transaction. The other members get `group:changed`.
- [ ] The export gains the key `groups`: groups with name, my role, date joined; invitations received. No other person's name or id, no code.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- **New module `groups`, between `identity` and `rooms`:** the order is `identity < groups < rooms < sessions < discussion < progress`. Files `http.ts`, `service.ts`, `policy.ts`, `repository.ts`, `index.ts`. It imports only `identity`.
- `policy.ts`: pure `canInGroup(callerRole, command, targetRole?)` (the table above; `callerRole` is `owner`, `moderator` or `member`), `canEnter({ isMember, isInvited, codeState, memberCount })` and `leaveResult({ isOwner, memberCount })`.
- Every command that changes members, owner, link or invitations locks the group row first (`FOR NO KEY UPDATE`), then reads and decides.
- Exports: `groupRoutes`, `isMember(groupId, userId, tx?)`, `members(groupId, tx?)` as `{ userId, joinedAt }[]`, `releaseUser`, `exportUser`. Later specs add what they need.
- `identity` exports `findByUsername(username)`. It is the only new read there.
- `/api/groups` is mounted with one `authenticate` in `main/app.ts` and takes a list of routers, like `/api/rooms`.
- `groups` stands first in the `releasers` of 026b.
- The fixed lists are Zod enums in `packages/contracts`, so frontend and backend cannot disagree.

## Decisions (Opus's call, override if wrong)
- **A module of its own.** Rooms, chat, streak and notifications all ask "is this person in the group?". Below `rooms`, each of them gets the answer by a plain import; inside `rooms` or `discussion` some of them would need ports, and one module would own two unrelated things.
- **`ARCHITECTURE.md` gets the new row and order from the shipper.** Until then this spec wins.
- **The logo is an icon and a colour from fixed lists.** The app has no file storage, and a chosen icon needs no moderation.
- **One link per group, in two columns,** instead of a table of invites: a new link replaces the old one, and there is one thing to withdraw.
- **Personal invitations exist besides the link** because FR-38 tells people they were invited, and a link does not know whom it reaches.
- **Owner and moderators invite, ordinary members do not** (the user's decision on roles, 2026-12-24). What decides about the group itself stays with the owner.
- **Moderators cannot remove each other.** That differs from rooms (016b), where they can: a group lasts, and only the owner chose them.
- **The owner is not a value of `role`.** `owner_user_id` is the one home of that fact, so the two cannot disagree. Answers say `role: 'owner'`, computed.
- **Leaving as the last member deletes the group,** so no separate delete command is needed.
- **The group's time zone is fixed at creation.** It decides when a week starts (033); changing it would move past weeks.
- **`group:changed` carries no data.** Clients load again, and the server's rules decide what each of them sees.
- **Tables are called `study_groups`** because `groups` is a keyword in Postgres.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/groups/**` (new), `findByUsername` in `backend/src/modules/identity/**`, `backend/src/platform/socket.ts`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, the rest of `backend/src/platform/**`, `backend/src/modules/{rooms,sessions,discussion,progress}/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(032)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/group-policy.test.ts`: every row of the rights table for every role and target; `canEnter` and `leaveResult`, every combination, 11 and 12 members.
- `backend/tests/integration/http/groups.test.ts`: create with defaults of the zone and bad values; list; read as owner, member and stranger; edit; every command of the table as owner, moderator, member, stranger and with an unknown id, comparing the 404 bodies; leave, hand over, remove; the last member; removed person with the old link; make and unmake a moderator, and the next command of someone who no longer is one; a hand-over to a moderator.
- `backend/tests/integration/http/group-entry.test.ts`: link valid, replaced, withdrawn, expired (SQL), of another group; identical bodies; invitation by username, other case, unknown, member, twice, declined, taken back; preview for each kind of person, without member names; joining twice; the last place with two joins made to wait on the row lock as in 016; the 21st invitation.
- `backend/tests/integration/socket/group-changed.test.ts`: who receives it for each command, also in two tabs and outside any room; a stranger receives nothing; the payload is exactly `{ groupId }`; the achievement event still reaches both tabs once.
- `backend/tests/integration/http/group-account.test.ts`: the owner's account is deleted with a moderator who came later than a member, without a moderator, and without other members; the export of a member contains no other name, id or code; the scan of all columns from 026b with groups in the data.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `groups` in `order` after `identity`; owners of the three tables. Nothing is loosened.
- 026b's export test: the key `groups`.
- `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Groups" with its shapes, codes, endpoints and `group:changed`; the key `groups` in the export.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: log invite codes or usernames, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should ordinary members be able to invite? Default: no, only the owner and moderators.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_032`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_032 TEST_REDIS_URL=redis://127.0.0.1:6379/3 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_032?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/3 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
