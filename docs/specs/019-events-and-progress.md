---
area: be
depends_on: [018b]
parallel_with: [020, 021, 022]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 019: Domain events, measured minutes and streak

## Goal
Sessions record what happened as events in the same transaction as the data, and `progress` turns them into measured study minutes, focus minutes and streak days (FR-23, NFR-06). The 75% estimate goes away. Achievements, topic progress and the activity feed follow in 019b.

## Words used here
- **Stay:** one `session_participants` row. It ends at `COALESCE(left_at, last_seen_at)`, so an open stay counts up to the last confirmed moment.
- **Study time:** all stays of a user, merged, so two rooms at once count once.
- **Focus time:** each stay cut with the segments of the `focus` cycles of the same session, then merged. A segment ends at `COALESCE(ended_at, the cycle's ends_at)`.
- **Attended:** the user's focus time inside a cycle is at least half of the time that cycle's timer ran.
- **Streak day:** a local day on which a `focus` cycle that the user attended was completed. The day is the one of the cycle's `ended_at`.

## Acceptance criteria

**Migration `backend/migrations/0007_domain-events.sql`** (the next free number if 0007 is taken)
- [ ] Table `domain_events`: `id` BIGINT identity key, `type` NOT NULL, `room_id`, `session_id`, `user_id` (nullable UUIDs, no foreign keys), `payload` JSONB NOT NULL default `{}`, `created_at` NOT NULL default `clock_timestamp()`, `processed_at`, `attempts` INTEGER NOT NULL default 0, `last_error`.
- [ ] A partial index on `(id)` where `processed_at IS NULL`, and an index on `pomodoro_cycles (session_id)`.

**Events** — written in the transaction that changes the data. If that transaction fails, there is no event; if the event cannot be written, the change is undone.

| Type | Written in | Ids | Payload |
|---|---|---|---|
| `session.joined` | the one function that inserts a stay (create, HTTP join, `room:join`); not when a stay continues | room, session, user | `{ joinedAt }` |
| `session.left` | `closeStays`, one per closed stay | room, session, user | `{ joinedAt, leftAt }` |
| `session.ended` | `endSession` | room, session | `{ endedAt }` |
| `focus.completed` | `completeDueCycles`, one per completed `focus` cycle; not for breaks | room, session | `{ cycleId, startedAt, endedAt }` |

- [ ] A repeated join, a viewer, a second tab, a cancelled cycle and a refused command write no event.

**Processing (`platform/events.ts`)**
- [ ] `recordEvents(tx, events)` inserts a list in one statement. `processEvents(pool, handlers)` handles waiting events in `id` order. The file names no event type and no module.
- [ ] Each event has its own transaction: pick one with `FOR UPDATE SKIP LOCKED`, run its handler on that transaction, set `processed_at`. An event without a handler is marked as processed.
- [ ] If a handler fails, its writes are undone, `attempts` goes up, `last_error` is stored, the failure is logged as `[event <type> <id>]`, and the same run goes on with the next event. After 5 attempts it is no longer picked; the last log line says so. Setting `attempts = 0` by hand tries it again.
- [ ] One run handles at most 100 events and tries each at most once.
- [ ] A ticker job `events`, every 1 s, calls it.

**Measured numbers**
- [ ] `session.left` and `focus.completed` recompute `user_daily_metrics` from the source tables: for the user who left, from the local day of `joinedAt`; for everyone with a stay in the session, from the local day of `startedAt`. Handling an event twice, or late, gives the same rows.
- [ ] Written per local day with study time: `total_study_minutes`, `focus_minutes` (each rounded once per day), `rooms_joined` (different rooms with study time that day), `streak_day_hit`. The other columns stay 0; nothing reads them.
- [ ] Days start and end at midnight in the user's time zone, also on days with 23 or 25 hours.
- [ ] A cancelled cycle and every pause count exactly the minutes that ran, for people who left before and after it. They need no event: `session.left` counts them, and open stays are measured on request (next block).
- [ ] The error against the real time is at most 1 minute per day and at most 1 minute in the totals.

**`GET /api/users/metrics?days=7`** (shape in `CONTRACTS.md`)
- [ ] `weeklyMinutes` has exactly `days` entries, oldest first, ending with today in the user's time zone; days without data are 0. `days` is a whole number from 1 to 90, default 7, else 400 `INVALID_INPUT`.
- [ ] `totalMinutes` and `focusMinutes` are all-time, merged and rounded once. Without data everything is 0. No estimate and no fallback is left in the code.
- [ ] `currentStreak` counts streak days in a row, back from today, or from yesterday if today is not one yet.
- [ ] While the user has an open stay, the days since it began are measured fresh, so the dashboard is right while they are still in the room. This read writes nothing.

**Rebuild**
- [ ] `npm run progress:rebuild` (in `backend/`) recomputes every user from the source tables and replaces their `user_daily_metrics`, one transaction per user. It can be repeated and can run beside a live server. It exits 0 with the number of users, or 1 with the error.
- [ ] A rebuild gives the same rows as the live handlers.
- [ ] `backend/migrations/README.md` says to run it once after this migration; until then older study days show 0.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks. Achievements on join behave as before.

## Design
**One function, `refreshUser(userId, since, tx)`** in `progress/service.ts`, is used by both handlers and the rebuild (`since = null`: all days).
1. Take a transaction lock per user: `pg_advisory_xact_lock(hashtextextended($1, 0))`. Then a rebuild cannot overwrite newer rows. A handler with several users goes through them in sorted order.
2. Read the time zone; `null` means there is no such user, and nothing is done.
3. `sessions.studyDays(...)`, then replace the user's rows from the first day on.

**`since` limits the days that are written, not the data they are computed from.** Whether a cycle was attended looks at all stays of the user in that cycle, also before midnight.

**New exports**
```ts
// sessions; studyMinutesByDay and totalStudyMinutes (014b) are removed
studyDays(userId: string, timeZone: string, since: Date | null, tx?: Database):
  Promise<{ date: string; studyMinutes: number; focusMinutes: number; rooms: number; streakDay: boolean }[]>
studyTotals(userId: string): Promise<{ studyMinutes: number; focusMinutes: number }>
openStaySince(userId: string): Promise<Date | null>            // the earliest open stay
sessionUserIds(sessionId: string, tx?: Database): Promise<string[]>
// from sessions/index.ts: type SessionEvent, the union of the four events above
// identity
timeZone(userId: string, tx?: Database): Promise<string | null>
userIds(): Promise<string[]>
// progress
eventHandlers                                                    // the container gives it to processEvents
rebuild(): Promise<number>
```
- **Interval sums in SQL** with multiranges: `range_agg(tstzrange(...))`, `*` for the overlap, `unnest` and `sum(upper - lower)`. This merges overlapping stays by itself. Local midnight is `(day::timestamp AT TIME ZONE $tz)`. Checked on Postgres 17.6 with two rooms at once, a running segment and midnight in `Asia/Ho_Chi_Minh`.
- **Running segments** use the cycle's `ends_at` as their end. The stay ends earlier anyway, so the overlap does not change when the segment is closed later.
- **Streak and gap filling** are pure functions in `progress/policy.ts`; they take `today` as a `YYYY-MM-DD` string. `createProgressModule` gets `now: () => Date`, default `() => new Date()`, used only for `today`.
- **Time zone** is `user_profiles.timezone`. It is `UTC` if empty, if it does not start with a letter, or if `Intl.DateTimeFormat` rejects it. Do not check it with `Intl.supportedValuesOf`: that list lacks `Asia/Ho_Chi_Minh`.
- The script `backend/scripts/rebuild-progress.ts` builds the container without listening and without the ticker, calls `rebuild`, and closes the connections.

## Decisions (Opus's call, override if wrong)
- **Split in two.** This spec is events, minutes, streak and rebuild; 019b adds what is built on them. The rebuild is here, because the dashboard needs it for older data on the first day.
- **No event for a cancelled cycle.** The stay's own end already fixes the right minutes, so an extra event would change no number.
- **Attended means half of the running time.** One minute at the end of someone else's cycle is not a study day, and a short drop must not cost the streak. Being there at the last second is not required.
- **No minimum length for a cycle.** Rule 5 asks for a completed focus cycle, nothing more.
- **A cycle over midnight** gives its minutes to both days and its streak day to the day it ended.
- **All-time totals come from the source tables,** because adding rounded days would drift by up to half a minute per day.
- **No foreign keys on `domain_events`.** `platform` knows no module, and an event may outlive its room.
- **Five attempts, one per second, no waiting time in between.** A lost database does not use up attempts, because that write fails too. After a bug, the rebuild repairs the numbers.
- **No clean-up of old events.** The rows are small.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `backend/migrations/README.md` (one step), `packages/contracts/src/**` (only if the query needs a schema), `backend/src/platform/events.ts` (new), `backend/src/modules/sessions/**`, `backend/src/modules/progress/**`, the two exports in `backend/src/modules/identity/**`, `backend/src/main/**`, `backend/scripts/rebuild-progress.ts` (new), one line in `scripts` of `backend/package.json`, `backend/tests/**` as listed
- Must not touch: dependencies, any lockfile, merged migrations, the rest of `backend/src/platform/**`, `frontend/**`, `docs/**`; achievements, topic progress and the activity feed (019b); goals (023), questions (024)

## Tests (written test-first by the area worker)
Worker commits `test(019)` red first; tests are read-only after that commit. Nothing waits for time: write or move timestamps with SQL, then `runJob('timer')`, `runJob('attendance')`, `runJob('events')`.

New:
- `backend/tests/unit/progress-policy.test.ts`: streak with today hit, only yesterday hit, a gap, none, over a month end; gap filling for 1, 7 and 90 days.
- `backend/tests/integration/db/events.test.ts`, with its own handlers: order; one failing event among three (the others are done, its writes are gone, `attempts` and `last_error` set); given up after 5 runs; no handler; more than 100 events; an event locked by another client is skipped; an event written by a handler is handled.
- `backend/tests/integration/db/study-days.test.ts` (NFR-06). Fixed timestamps written with SQL; exact expected minutes for days and totals:
  - full attendance, pause and resume, late join, early leave, drop and return in a second stay, a cancelled cycle (left before and after the cancel), breaks count as study only, a segment still running;
  - midnight in `Asia/Ho_Chi_Minh` and `America/New_York`, including its days with 23 and 25 hours; empty and invalid zones;
  - two rooms at once; a stay seen only over HTTP; 40 stays of 20 s spread over 40 days: the total is off by less than 1 minute;
  - attended at just under and exactly half; `since` in the middle of a cycle over midnight.
- `backend/tests/integration/socket/progress-events.test.ts`:
  - which events each action writes: create, join, repeated join, viewer, second tab, leave, stale, kick, room close, completed focus and break, cancel;
  - with a temporary trigger that rejects inserts into `domain_events`, a leave changes no row;
  - three people (one stays, one comes late, one leaves early): moving the timestamps by SQL, then the jobs, gives the right minutes and streak days; handling all events again (`processed_at = NULL`) changes nothing.
- `backend/tests/integration/http/metrics.test.ts`: `days` values and bad values; zeros for a new user; an open stay shows up before any event; the streak survives today without a hit; the date of today in the user's zone.
- `backend/tests/integration/db/rebuild.test.ts`: after a live flow with several users, days and zones, the table is saved, emptied and rebuilt by the npm script: equal; a second run changes nothing; wrong rows are replaced.

Edits to existing tests, all in the red commit, nothing beyond this list:
- Delete `tests/integration/http/users-metrics.test.ts` and the two metrics tests in `tests/unit/userService.test.ts` (they pin the estimate and the fallback; the files above replace them), and the `daily`/`fallback` test in `tests/integration/http/metrics-fixes.test.ts`.
- A test from 017 or 018 that reads `GET /api/users/metrics` may add `runJob('events')` before it.
- `architecture.test.ts`: the owner of `domain_events` is `platform`, and only `platform/events.ts` may name it.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `GET /api/users/metrics` (range, measured numbers).

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command and the rebuild.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Nothing writes `user_profiles.timezone` today, so every day is a UTC day for now. Default: a later profile or onboarding spec sends the browser's zone and calls the rebuild for that user when it changes.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_019`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_019 TEST_REDIS_URL=redis://127.0.0.1:6379/5 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_019?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/5 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`; the rebuild takes the same variables with `npm run progress:rebuild -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rnE "0\.75|studyMinutesByDay|totalStudyMinutes" backend/src` finding nothing, and the places that call `recordEvents`
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
