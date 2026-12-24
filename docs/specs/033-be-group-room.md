---
area: be
depends_on: [032]
parallel_with: [027b, 028, 029, 030, 031, 037]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/019-events-and-progress.md]
---

# Spec 033: The group's room, its last session and its weekly streak (backend)

## Goal
A group has its own private room that members enter without an invite, sees what its last session really was, and keeps a streak of weeks in which members studied together (FR-36, second part; the pinned summary of FR-37).

## Words used here
- **Group room:** the one active room with this `group_id`.
- **Together:** a moment in one session of a group room when at least two people who were members of the group at that moment both have a seen stay (017). Viewers, guests and HTTP-only joins do not count.
- **Group week:** Monday 00:00 to the next Monday 00:00 in the group's `time_zone`.
- **Hit week:** a group week in which one session has at least **10 minutes** together, in one piece or several. Only the minutes inside that week count.

## Acceptance criteria

**Migration `backend/migrations/0014_group-rooms.sql`** (the next free number if 0014 is taken)
- [ ] `study_rooms.group_id` → `study_groups`, nullable, set null on delete; a check that a room with a group is `private`; a unique partial index on `group_id` where `status = 'active'`.
- [ ] `group_weeks`: `group_id` (cascade), `week_start` DATE, `created_at`; primary key `(group_id, week_start)`.

**The room**
- [ ] `POST /api/groups/:groupId/room` (any member) returns the active group room, or creates it: 201 when new, else 200. Two calls at once give one room.
- [ ] A new group room is private, `focus`, `intermediate`, for 12 people, titled with the group's name; its host is the group's owner. Creating it opens no session, adds no member row and changes nobody's `roomsJoined`, history or achievements, because nobody is inside yet.
- [ ] `GET /api/groups/:groupId/room` returns `{ room: Room | null }` with `state` and `participantCount` as in lists (025).
- [ ] **Entry policy (016):** one new input, `isGroupMember`. In the private-room row, a group member is let in like an active member, visibly or silently, over HTTP, socket, preview and message history. `BANNED`, `ROOM_CLOSED` and `ROOM_FULL` apply as before.
- [ ] Guests: the room's own invites (016b) keep working. A guest is not a group member.
- [ ] After the host closes the room, the next `POST` opens a new one.
- [ ] `RoomSnapshot` has `groupId: string | null`.

**When the group changes**, in the transaction of the group command:

| In the group | In its room |
|---|---|
| a member leaves or is removed | their active member row becomes `left` with role `member`, their stay is closed; after the commit all their sockets there get `member:removed` with the new reason `left_group` and are taken out as in 016b |
| handed over (also by deleting the owner's account) | the new owner is host, the old one a member; the room gets `participant:updated` and `room:controller` as after a role change |
| renamed | the room's title follows; its slug stays |
| deleted | the room is closed as with `POST .../close`; it and its sessions stay in the database without a group, so nobody loses study minutes |

- [ ] If any part fails, neither group nor room changes. A `room:join` in flight while a member is removed never ends with them in the room.

**Last session: `GET /api/groups/:groupId/last-session`**
- [ ] The newest **ended** session with at least 1 minute of study time (rounded, all stays merged per person and added), over all rooms the group ever had. None: `lastSession: null`.
- [ ] It holds start, end, goals done and set, questions asked and answered, and the current group members who attended, in order of arrival, with their focus minutes. Everyone else who attended is one number, `guestCount`. No goal text, no question text, no message.
- [ ] The numbers equal those of `GET /api/sessions/:sessionId/summary` for the same session. Any group member may read it, whether they attended or not. It is computed on request and writes nothing.

**Weekly streak: `GET /api/groups/:groupId/streak`**
- [ ] `{ weeks, thisWeek, timeZone }`: `weeks` counts hit weeks in a row, back from this week, or from last week if this one is not hit yet; `thisWeek` says whether this week is hit.
- [ ] `session.left` and `focus.completed` in a group room compute that session's hit weeks and insert them into `group_weeks`. Handling an event twice, late or in another order changes nothing. An open stay counts up to `last_seen_at`.
- [ ] A person counts from their `joined_at` in the group on. Someone who has left the group before the event is handled no longer counts.
- [ ] A hit week is never taken away: not when members leave, delete their accounts or the room closes.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- `groups` declares one port object and `rooms` supplies it in `main/container.ts`. Each function works on the open transaction and returns what to do after the commit, like the `releasers` of 026b:
```ts
type GroupRoom = {
  memberLeft(groupId: string, userId: string, tx: Database): Promise<() => void>
  sync(group: { id: string; name: string; ownerUserId: string }, tx: Database): Promise<() => void>   // title and host
  close(groupId: string, tx: Database): Promise<() => void>
}
```
- They reuse the steps of kick (016b), of passing a room on (026b) and of `closeRoom`; no second copy.
- `rooms` asks `groups.isMember` when it loads the facts for the entry policy, **after** taking the room's row lock. A removal takes the group row, deletes the member, then takes the room row, so one of the two always sees the other. Lock order: `study_groups`, `study_rooms`, `room_sessions`, `session_participants`.
- `rooms` exports `groupIdOf(roomId)` and `groupRoomIds(groupId)`; `sessions` serves last-session with the code behind `getSummary` (023); `progress` serves the streak and owns `group_weeks`.
- `sessions` exports `togetherWeeks(sessionId, people: { userId, since }[], timeZone, minMinutes, tx?): Promise<string[]>`. In SQL, with the multiranges of 019: each person's merged stays, cut at `since`; the union of the overlaps of all pairs; cut by week; weeks with enough minutes. At most 66 pairs.
- `progress/policy.ts`: pure `weekStreak(weeks, thisWeek)`. The 10 minutes are one constant there.

## Decisions (Opus's call, override if wrong)
- **At least 10 minutes together.** Two people who meet for a moment at the door have not studied together, and one pomodoro is well above it.
- **Presence counts, not focus time.** FR-36 asks for a session attended together, and a discussion evening is one.
- **Weeks are stored, not recomputed.** Past members' stays disappear with their accounts; what the group reached should stay. So `progress:rebuild` leaves `group_weeks` alone. Known limit: after a bug, repair means handling the old events again.
- **The streak moves when somebody leaves or a focus timer completes,** not in the middle of a talk. The UI must say so.
- **A group's moderator is not a moderator of its room.** The two roles have separate scopes; the host chooses moderators in the room (016b). Nothing in this spec is owner only: every member may open the room.
- **One room per group,** opened by whoever needs it first. The owner is its host even if they are away; 018 already lets others control the timer then.
- **Members see each other's focus minutes of the last session,** also if they were not there. That is what attendees see today; the UI says it before people join. Guests did not agree to that, so they are only counted.
- **`left_group` is a new reason,** because "You can join it again" would be false.
- **No notice when a room opens:** the page asks for the room's state again every few seconds, as Explore does.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{groups,rooms,sessions,progress}/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{identity,discussion}/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(033)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/week-streak.test.ts`: none, only this week, only last week, a gap, over New Year.
- `backend/tests/integration/db/together-weeks.test.ts`, fixed timestamps: 9 min 59 s and 10 min; two pieces of 5 minutes; three people of whom never the same two stay 10 minutes but always two are there; a guest; a member who joined the group in the middle; two stays of one person at once count once; Sunday to Monday with 10 minutes on one side and on both, in `Asia/Ho_Chi_Minh` and `America/New_York` with a clock change; an open stay.
- `backend/tests/integration/http/group-room.test.ts`: open, open again, two at once, stranger; no row or event for anybody; reopened after closing; rename; the entry policy for member, stranger, guest, banned member, full room, silent, preview, messages; not in Explore, topics or the knowledge feed.
- `backend/tests/integration/socket/group-room.test.ts`: leaving and being removed, by the owner and by a moderator, with two tabs and a viewer tab; what the others get; hand-over while both are in the room; the new host may close; the group is deleted while the last member is inside; removal against a `room:join` in flight, as in 016b; a failing room update (temporary trigger) leaves the group unchanged.
- `backend/tests/integration/http/group-last-session.test.ts`: equal to the summary; newest ended, not the live one; one under a minute is skipped; a guest and a former member are counted, not named; a closed room's session; none; a stranger.
- `backend/tests/integration/http/group-streak.test.ts`: a live flow with moved timestamps; events handled again; a member leaves the group or deletes the account afterwards; a room without a group writes nothing.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `group_weeks` belongs to `progress`.
- `entry-policy.test.ts`: the input `isGroupMember`.
- Exact `RoomSnapshot` comparisons gain `groupId: null`; `packages/contracts/tests/schemas.test.ts`: rows for new values.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `GET` and `POST /api/groups/:groupId/room`, `GET .../last-session`, `GET .../streak`, `RoomSnapshot.groupId`, the reason `left_group`, entry for group members.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Is 10 minutes together the right bar for a week? Default: yes; it is one constant.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_033`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_033 TEST_REDIS_URL=redis://127.0.0.1:6379/4 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_033?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/4 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Open issues / assumptions
- Where the entry policy asks for group membership (one place)

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
