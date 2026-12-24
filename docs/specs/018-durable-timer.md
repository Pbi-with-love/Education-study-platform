---
area: be
depends_on: [017]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 018: Timer and phase in Postgres, and who controls the room

## Goal
Keep the timer and the phase in the database, so a restart or a network drop loses nothing and each cycle ends exactly once (FR-14, FR-16, NFR-05). Decide in one function who may use them while the host is away (FR-10).

## Acceptance criteria

**Migration `backend/migrations/0005_durable-timer.sql`** (the next free number if 0005 is taken)
- [ ] `room_sessions.phase`: `NOT NULL DEFAULT 'PROBLEM'`, one of `PROBLEM`, `DISCUSSION`, `SOLUTION`.
- [ ] `pomodoro_cycles.ends_at TIMESTAMPTZ`, `remaining_ms INTEGER`.
- [ ] Existing `running` and `paused` rows become `cancelled` with `ended_at = started_at`. They get no segment, so they add no minutes. This runs before the constraints.
- [ ] Checks: a `running` row has `ends_at` and no `remaining_ms`; a `paused` row has `remaining_ms` and no `ends_at`.
- [ ] Unique partial index `uq_pomodoro_cycles_live` on `(room_id)` where the status is `running` or `paused`; a partial index on `(ends_at)` where it is `running`.
- [ ] Table `pomodoro_segments`: `id` UUID key, `cycle_id` (cascade, indexed), `started_at` NOT NULL, `ended_at`, `ended_at >= started_at`, and at most one open segment per cycle (unique partial index).

**Timer commands** — each is one transaction that starts with one conditional write. If that write touches no row, the command acks `INVALID_STATE`, and nothing is written or sent.

| Command | Needs | Cycle | Segment | Room gets |
|---|---|---|---|---|
| start | an open session, no live cycle in the room | new `running` row, `ends_at` = start + duration | opens | `pomodoro:sync` |
| pause | `running`, `ends_at` in the future | `paused`, `remaining_ms` set, `ends_at` null | closes | `pomodoro:sync` |
| resume | `paused` | `running`, `ends_at` = now + `remaining_ms` | a new one opens | `pomodoro:sync` |
| cancel | `paused`, or `running` with `ends_at` in the future | `cancelled`, `ended_at` = now | closes | `pomodoro:ended { roomId }` |

- [ ] The cycle and its segment get the same moment, so the segments of a completed cycle add up to its duration (within 1 ms per pause).
- [ ] Two starts at once: one cycle, one open segment; the other acks `INVALID_STATE`.
- [ ] Payloads of `pomodoro:sync` and `pomodoro:ended` do not change.

**Completion**
- [ ] A ticker job `timer`, every 1 s, completes all due cycles with one `UPDATE ... WHERE sync_status = 'running' AND ends_at <= clock_timestamp() RETURNING`. In the same transaction the open segment closes. `ended_at` of both is `ends_at`, however late the job runs.
- [ ] `pomodoro:ended { roomId, cycleType }` is sent once per completed cycle, after the commit. If the database fails, nothing is sent and the next tick tries again.
- [ ] A cycle that is due but not yet completed can no longer be paused or cancelled.

**Session end** (inside `endSession` from 017)
- [ ] A due cycle is completed as above. Any other live cycle becomes `cancelled`, and it and its open segment end at the session's `ended_at`, never before their own `started_at`.
- [ ] Viewers who stay in the room then get `pomodoro:ended { roomId }` if a cycle was cancelled, and `room:phase:changed` with `PROBLEM` if the phase was another one. Not when the room is closed.
- [ ] A new session starts with phase `PROBLEM` and no timer.

**Phase**
- [ ] `room:phase:set` updates the open session's row; without an open session it acks `INVALID_STATE`. The chat lock of 015 reads the phase from the database.

**Who controls the room**
- [ ] One pure function in `sessions/policy.ts` returns one `userId` or `null`:
  1. the host, if any of their sockets is in the room (lurking too), or if they were last seen in the open session less than 2 minutes ago;
  2. else the connected moderator who has been there longest;
  3. else the connected person who has been there longest;
  4. else nobody.
- [ ] "Connected" means a visible socket. "Longest" is the earliest `joined_at` of the open stay; equal times are decided by `userId`. Viewers other than the host never control.
- [ ] `room:phase:set` and the four `pomodoro:*` events are allowed for that user only; anyone else acks `NOT_CONTROLLER`. It is computed from the database and the sockets when the command arrives and is not stored. When the host returns, they control again at once.
- [ ] `room:close` stays host only, with `NOT_HOST` and `room:close:error` as today.
- [ ] `RoomSnapshot` has `controllerUserId`. `room:controller { roomId, controllerUserId }` goes to the room after someone joins, leaves, drops or changes role, and from the 10 s `attendance` job to every room with a connected socket.

**Restart and clean-up**
- [ ] After a server restart: phase, running timer (same `endsAt`), paused timer and controller are the same in the next snapshot. A cycle that came due while the server was down is completed at its `ends_at`.
- [ ] `roomStore.ts` is gone. `grep -rnE "setTimeout|setInterval" backend/src/modules/sessions` finds nothing.
- [ ] `serverTime` in the snapshot comes from the database clock, the same one that sets `ends_at`.
- [ ] Today's frontend works without a change and `frontend/` typechecks. `architecture.test.ts` passes.

## Design
- **One place for 019.** `completeDueCycles(tx, roomId?)` is the only code that sets `completed`. The ticker calls it for all rooms, `endSession` for one. `endSession` and `closeStays` from 017 remain the other two points. Add no event code.
- **Lock order** continues 017: session, then cycle, then segment. Start takes the session lock first (`FOR NO KEY UPDATE`, still open), so a cycle can never appear in a session that is ending. Pause, resume, cancel and the ticker lock only the cycle and its segment.
- **Time** is `clock_timestamp()`, read after the lock and used for both rows. Compute `endsAt` for clients from the row that was written, never from `Date.now()`.
- `duration_minutes` stays the rounded-up whole number; `ends_at` uses the exact `durationMinutes`.
- **Access level:** the pipeline table from 015 gains the level `controller`. The role check in `main/container.ts` asks `sessions` for the controller only for events of that level.
- `controllerOf` gets plain values: host id, whether the host is present, how long ago the host was last seen (computed in SQL from the latest `COALESCE(left_at, last_seen_at)` of the host's stays in the open session), and the connected people with role and `joined_at`.
- The `attendance` job loads the stays of all live rooms in one query and the roles with one `memberRoles(roomIds)`.

## Decisions (Opus's call, override if wrong)
- **Start is refused while a cycle is live.** Today it silently replaces the running one. The frontend shows the start button only without a timer, and this makes a double click harmless.
- **Existing live rows are cancelled with zero length.** Their timers lived in the memory of a process that is gone, and the real end is unknown.
- **`room:controller` was not in the plan.** The host's 2 minutes run out without any other event, so without it nobody would learn that they now have the controls. Sending it on every 10 s beat needs no memory of what was sent before. The command check itself is never late.
- **During the host's 2 minutes nobody else controls,** as rule 8 says, also after an explicit leave.
- **One controller, not "all moderators":** the snapshot can name one person, and two people do not fight over the timer.
- **A dropped moderator or member loses control at once.** They cannot send commands anyway; only the host has a waiting time.
- **New code `NOT_CONTROLLER`,** because `NOT_HOST` would be wrong for a moderator who is waiting for the host.
- **A cancelled cycle keeps its segments,** so 019 can count the minutes that really ran.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts` (only if a row needs it), `backend/src/modules/sessions/**`, the access level in `backend/src/modules/rooms/policy.ts`, the phase read in `backend/src/modules/discussion/**`, `backend/src/main/**` (job, role check, wiring), `backend/tests/**` as listed
- Delete: `roomStore.ts`
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `frontend/**`, `docs/**`; focus minutes, streaks and domain events (019); a `SUMMARY` phase, breaks and chill rooms (025)

## Tests (written test-first by the area worker)
Worker commits `test(018)` red first; tests are read-only after that commit. Nothing waits for a timer: move `ends_at` with SQL, then `runJob('timer')`. For the 2 minutes, move the host's `joined_at` and `last_seen_at` back.

New:
- `backend/tests/unit/controller-policy.test.ts`, a table: host present, lurking, away 119 s and 120 s, never there; moderators by time; members by time; equal times; nobody.
- `backend/tests/integration/db/durable-timer-migration.test.ts`: on a database migrated up to the previous file, with old running, paused and completed cycles: the first two become cancelled with zero length, the third is unchanged; a second live cycle, a second open segment and a running row without `ends_at` are rejected.
- `backend/tests/integration/socket/timer.test.ts`:
  - every command in every state (none, running, due, paused, ended): ack, rows, events;
  - start, pause, resume, complete: two segments that add up to the duration;
  - completion: before the due time nothing happens; ten seconds late still gives `ended_at = ends_at`; running the job twice sends one event; two rooms at once;
  - a failing database (temporary trigger): logged, no event, cycle still running, completed by the next run after the trigger is dropped;
  - races, made certain with a lock held by a separate client and blocked backends as in 016: two starts from two tabs; pause against the job on a due cycle (completed once, pause gets `INVALID_STATE`); start against the last person leaving (no live cycle in an ended session);
  - session end by leave, stale stay, kick and room close: cycle and segment closed; a viewer gets `pomodoro:ended` and `room:phase:changed`.
- `backend/tests/integration/socket/timer-restart.test.ts`: `restart()` with a running cycle, a paused one and phase `SOLUTION`; a cycle that comes due during the restart; the whole room dropping for 200 ms.
- `backend/tests/integration/socket/controller.test.ts`: host drops, under 2 minutes others get `NOT_CONTROLLER`, after it the moderator may start the timer and set the phase, then without a moderator the longest-present member; the host returns and the other is refused; `room:controller` after join, drop, role change and from the job; a controller who is not the host cannot close the room.

Edits to existing tests, all in the red commit, nothing beyond this list:
- Delete `tests/unit/pomodoroEnd.test.ts` and the timer test in `tests/unit/realtimeService.test.ts` (they test timers in memory; `timer.test.ts` replaces them), and tests of the room store.
- `tests/integration/socket/pomodoro.test.ts`: the timed end moves `ends_at` with SQL and runs the job, instead of waiting 0.6 s.
- Spec 015's `access.test.ts` and its policy unit test: phase and pomodoro events answer `NOT_CONTROLLER` instead of `NOT_HOST`; any other test that starts a second cycle over a live one cancels first.
- `architecture.test.ts`: add `pomodoro_segments` to the tables of `sessions`.
- Exact `RoomSnapshot` comparisons gain `controllerUserId`; full event lists may add `room:controller`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `NOT_CONTROLLER` and the wider `INVALID_STATE`, who may send phase and pomodoro events, `controllerUserId` in `RoomSnapshot`, `room:controller`, "Timer and phase".

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- If the whole room is away for more than 30 s, the session ends and the timer is cancelled with it (rule 3). Default: accept; a restart takes a few seconds.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_018`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_018 TEST_REDIS_URL=redis://127.0.0.1:6379/4 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_018?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/4 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Output of the `grep` criterion, and the one place that sets `completed`
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
