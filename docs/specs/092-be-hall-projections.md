---
area: be
depends_on: ["091"]
parallel_with: ["088D1A", "088D1B"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/experience.md]
---

# Spec 092 — Hall tables, public seats and Friends locations

## Goal
Give public rooms their table in the hall, take tables back from rooms nobody studies in, and let each viewer read only the seats, names and friend locations they are allowed to see.

This spec is "still deep": it handles personal data. Test races with barriers.

## What is there today (091, migration 0033)
- `hall_table_placements` (room_id, map_version, anchor smallint 1–8 or null) is filled by the trigger `sync_hall_placement` on `study_rooms`. Nothing in `src/` reads it. A room without a table never gets one when a table comes free.
- `main/hall.ts` has `projectionStamp(scope, userId)` and `invalidate(scope, userIds)`. Nothing calls them yet.
- `sessions/repositories/seats.ts` `roomHolds(roomId)` reads the live holds of one room. `sessions/routes/socket.ts` `visible()` lists ready seated tabs with their `holdId`, in memory.
- `rooms/services/view.ts` `createListed` turns rows into the public `Room` shape with batched host names.

## Acceptance criteria
Exact shapes, errors and visibility rules: `docs/memory/CONTRACTS.md`, "R3 step 3 · seated hall, appearance and Friends".

**Placement**
- [ ] Halls and anchors come from one constant in `rooms/policies/halls.ts`: `[{ hall: 'library', mapVersion: 1, anchors: anchorIdSchema.options }]`. No other file in `src/` spells out a hall key, an anchor or the number of tables.
- [ ] Migration 0034 drops the trigger and its function and changes the table to: `room_id` primary key, `hall` text, `map_version`, `anchor` text (`T1`…), all not null, unique `(hall, map_version, anchor)`. Existing tables keep their room as hall `library`; rows without an anchor go. The Down part restores the 0033 table, function and trigger.
- [ ] A pure function in `rooms/policies/halls.ts` decides who gets which table from plain values and `now`:
  - Eligible: public, active, not a group room. Other rooms give their table up.
  - `studiedAt`: `now` while a confirmed stay is live, else the end of the last confirmed stay, but never earlier than the creation of the room. Active: `studiedAt >= now - 7 days`.
  - Waiting rooms are served by latest `studiedAt`, then earliest creation, then id. Free tables go to them first, in configured anchor order, also to idle rooms.
  - When no table is free, only an active waiting room may take one. The room that yields is idle and has no live hold of any kind; earliest `studiedAt` first, then creation and id. Nobody else moves.
- [ ] `placeTables` in `rooms/services/` applies that decision in one transaction. Running it twice, or after a restart, changes nothing the second time. The new holder and the old one are never both on a table, and a room that someone sits down in at that moment keeps its table.
- [ ] It runs after `sessions.attendance()` in the existing 10 s `attendance` job, and once after `createRoom` commits. A failure there is logged and never fails the creation. When any table changes hands, one `tables` invalidation goes out after commit.

**Reads**
- [ ] `GET /api/rooms/hall-rooms`: the rooms with a table for this viewer, as `Room`, in hall and anchor order, at most one per anchor.
- [ ] `GET /api/rooms/hall-seating`: 1–24 ids. Ineligible, unknown and banned rooms are left out alike. A locked preview gives `seats: []`. A room without a table gives `anchorId: null`.
- [ ] `GET /api/social/friends`: all mutual follows, minus suspended accounts, with a table only where the contract allows it.
- [ ] A seat appears only for a confirmed, unexpired hold with a ready tab. Its name appears only with saved Public consent. Every read uses a fixed number of queries, whatever the number of rooms, seats or friends.
- [ ] If the database cannot confirm the state: 503 `HALL_UNAVAILABLE`, and that scope is invalidated for the caller. Hall responses are `private, no-store`.

**Freshness**
- [ ] Every change in the table under Design advances exactly the listed scopes, after commit, also for people who just lost access. An answer that was being read during a change never carries the new revision.
- [ ] The 089 schemas and every existing response and event stay exactly as they are.

## Design
**Study times.** Sessions exposes one batched port for a list of room ids: last confirmed stay end, live confirmed stay, any live hold. Join `session_participants` through `room_sessions`: `session_participants.room_id` is empty for stays from before 0033. Confirmed means `last_seen_at > joined_at`; live means `left_at IS NULL` and seen in the last 30 s; an unswept expired stay ended at `last_seen_at`. Watch never writes a stay, so it cannot count.

**`placeTables`, in this order.**
1. Take `pg_advisory_xact_lock(9133,1)`.
2. Read eligible rooms and current tables. If no eligible room waits, only remove ineligible ones and stop, without reading study times.
3. Decide. If nothing changes, stop.
4. Lock the rooms in the plan with the existing `lockRooms` (by id, the lock admission takes), read again and decide again. If the plan differs, change nothing; the next run handles it.
5. Delete, then insert.

Never take lock 9133 while holding a room lock. Pass `now` in; only `container.ts` reads the clock.

**Who owns what.** Rooms owns placement, `hall-rooms`, `hall-seating` and the lookup of a friend's visible table, because it already receives sessions and identity as ports. Social owns `friends` and its mutual query. Identity gives a batched `publicNames(ids, tx)`: names of unsuspended accounts with saved `visibility = 'public'`. Hall seating and Friends use the same function to decide what is visible.

**Order inside a read.** Capture the stamp first, then room access, then holds, then names, and check `visible()` synchronously after the last `await`. A change in between then leaves the answer at the old revision, and the client drops it.

**Repeated `roomId`.** Express 4 turns more than 20 repeated query keys into an object (checked with the locked `qs` 6.16.3). Read them with `URLSearchParams` and reject other keys, so 21–24 ids work.

**Invalidation.** `hall.ts` gets one shared counter for `tables`, added to each account's own revision, so that a change in the public hall reaches every subscribed tab and also counts for accounts that subscribe later. Friends stay per account.

| Change | Hook on | `tables` | `friends` |
|---|---|---|---|
| Seat becomes ready, last tab drops, leave, expiry, kick, ban, suspension, close | sessions, after the commit or the tab change; not on a pending hold, a look save or a second tab | everyone, if the room is public | friends of these people |
| Viewer banned or unbanned | `changeMember` | that viewer | that viewer |
| Preview locked or unlocked, public room created or closed | `previewControl.set`, `createRoom`, close paths | everyone | friends of the people seated there |
| Visibility choice saved | `versions.committed` with `field === 'visibility'`, only if the value before or after is `public`; unset → private sends nothing (review, 2027-01-01) | everyone, if seated in a public room | their friends |
| Display name changed | `updateUserProfile` | same | their friends |
| Follow, unfollow, remove | social `change` | – | both people |
| Suspended, suspension lifted, account deleted | admin `suspension`, account `releasers` | by the seat row | their friends; read them before deletion |
| Table changes hands | `placeTables` | everyone | – |

## Decisions (Opus's call, override if wrong)
- Code places rooms instead of the trigger: the seven-day rule needs study times, and a trigger would repeat the list of anchors in SQL.
- A room without a table has no row. Waiting is worked out each time, so nothing stored can go stale.
- The primary key is `room_id` alone: a room has one table in all halls.
- An idle waiting room may take a free table. An empty table helps nobody, and an active room can still take it.
- A closed room's table is empty in every read at once, because reads check the room itself; the next room gets it within 10 s.
- `hall-rooms` leaves out rooms the viewer is banned from, as hall seating does. `GET /api/rooms` still lists them and does not change here.
- `hall-rooms` has no `HallStamp`: it holds only what `GET /api/rooms` already shows. The client reads it again on a `tables` invalidation.
- `tables` changes go to everyone subscribed, because all viewers look at the same tables. Mark it `shortcut: every viewer reads again on each change, group them per second above about 100 viewers`.

## Scope
- May edit: `backend/migrations/0034_hall_placements.sql`; `backend/src/modules/{rooms,sessions,social,identity,groups,admin}/`; `backend/src/main/`; `packages/contracts/src/http.ts` (add `HallRoomsResponse`, nothing else); `backend/tests/integration/092.test.ts`; `backend/tests/unit/092-halls.test.ts`.
- Must not touch: `packages/contracts/src/hall.ts`, merged migrations, `frontend/`, preview files, dependency manifests and lockfiles.
- Not in this spec: a second hall, an API that lists halls, the choice of 10 visible people.

## Tests (written test-first by the area worker)
Commit `test(092)` red first; both files are read-only after that. Go through HTTP and sockets, and check stored rows as well as replies.

`tests/integration/092.test.ts`, in this order of importance:
1. **Names.** Unset, private and public consent; a switch to private clears the name and the friend's table. Response keys are exactly those of the 089 schemas.
2. **Nothing to see.** Private room, group room, Watch, pending hold, dropped last tab, locked preview, banned viewer. Friends in each case get the same `table: null`; hall seating leaves out or empties the room as the contract says.
3. **Friends.** Mutual only, one-sided and removed follows out, suspended friend out, no ranking needed.
4. **Placement.** Two rooms created at once get different tables; a ninth waits with `null`; a closed room's table goes to the next one; a restart moves nobody.
5. **Seven days.** With all tables taken: an idle room stays while only idle rooms wait, yields to an active one, and gets no table back ahead of others when it becomes active again. A person who sits down in the yielding room while `placeTables` runs keeps the table there.
6. **hall-rooms.** A placed room outside the first page of `GET /api/rooms` is in the answer; a banned one is not; same `Room` shape. The number of queries does not grow with rooms.
7. **Order.** Hold a seating read open, save Private, release: the answer has the older revision. An invalidation reaches both tabs of an account, stops after unsubscribe, and a later subscriber gets the raised revision. A look save and a pending hold send none.
8. **24 ids** work, 25 give 400, a failed database read gives 503.
9. **Migration.** From a filled 0033 database: tables stay with their rooms; Down restores the trigger.

`tests/unit/092-halls.test.ts`: the decision function with a fixed `now`: exactly 7 days and 1 ms more, new room without study, live stay, pending hold protects, ties, a second run changes nothing, two halls in the input.

Rooms from earlier tests share the database, so archive them before a placement test. For old stays, write the rows with past times; never wait.

## Contract changes
- New: `GET /api/rooms/hall-rooms`.
- Changed rules, same shapes: placement (seven days, no permanent overflow, hall key), who receives `tables` invalidations.
- Implemented here: `GET /api/rooms/hall-seating`, `GET /api/social/friends`, `tables` and `friends` invalidations. `room:seating` and snapshot `seating` came with 091 and stay unchanged.

## Boundaries
- Always: tests first, `CONVENTIONS.md`, the smallest diff that passes, SQL only in the repository of the module that owns the table.
- Ask first (`orca orchestration ask`): new dependencies, edits outside scope, a frozen test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, read `.env`, use Cloud or remote databases, log names or friend lists, push or merge.

## Open questions
None blocking.

## Commands
From the worktree root, one at a time, with explicit local stores. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
createdb -h 127.0.0.1 education_online_test_092
export TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_092 TEST_REDIS_URL=redis://127.0.0.1:6379/3
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/integration/092.test.ts tests/unit/092-halls.test.ts tests/integration/091.test.ts tests/integration/090.test.ts tests/integration/090-put-outage.test.ts tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend
```
Run: `HOST=127.0.0.1 PORT=4000 npm run dev -w backend`, with local `DATABASE_URL` and `REDIS_URL` set in the shell.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), the Haiku verifier's result on the candidate SHA, store cleanup, contract needs, open issues. Say that the ERD lacks 0032, 0033 and 0034.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
