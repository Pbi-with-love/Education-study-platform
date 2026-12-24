---
area: be
depends_on: [019b]
parallel_with: [020, 021, 022]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/019-events-and-progress.md]
---

# Spec 023: Session goals and session summary (backend)

## Goal
Each participant sets 1 to 3 goals for the current session and ticks them off where everyone in the room can see it (FR-13). Whoever attended a session can read a summary of it, during and after (FR-22). All of it lives in the `sessions` module. Questions join the summary in 024.

## Words used here
- **Goal:** one row of `session_goals`: a text of one user for one session. It belongs to the user and the session, not to a stay, so leaving and coming back to the same session keeps it.
- **Attended:** the user has a stay in the session that was confirmed by a visible socket (`last_seen_at > joined_at`, the "seen stay" of 017). A viewer or an HTTP-only join has not attended.

## Acceptance criteria

**Migration `backend/migrations/0008_session-goals.sql`** (the next free number if 0008 is taken)
- [ ] Table `session_goals`: `id` UUID key, `session_id` and `user_id` (NOT NULL, cascade), `position` SMALLINT 1 to 3, `body` VARCHAR(200) NOT NULL, `is_done` BOOLEAN NOT NULL default false, `first_done_at` TIMESTAMPTZ, `created_at` NOT NULL. Unique `(session_id, user_id, position)`, `DEFERRABLE INITIALLY DEFERRED`, so the database also allows at most 3 and reordering works.

**`goal:set { roomId, goals: [{ id?, text }] }`** replaces the sender's whole list
- [ ] 1 to 3 goals, text 1 to 200 characters after trim, no `id` twice; else `INVALID_INPUT`.
- [ ] A goal with `id` keeps its tick and gets the new text and position. One without `id` is new and not done. A goal that is missing from the list is deleted.
- [ ] An `id` that is not a goal of the sender in this session acks `GOAL_NOT_FOUND`, and nothing changes.

**`goal:toggle { roomId, goalId, done: boolean }`**
- [ ] Sets the tick to `done`. If it already has that value: ack ok, nothing written or sent. Someone else's goal, or one of an older session: `GOAL_NOT_FOUND`.
- [ ] The first time a goal is ticked, the event `goal.completed` (room, session, user; payload `{ goalId }`) is written in the same transaction, and `first_done_at` is set. Untick, tick again and two ticks at once give no second event.

**Both**
- [ ] Access level `member`: lurkers get `READ_ONLY`, outsiders `NOT_IN_ROOM`. If the session has ended meanwhile: `INVALID_STATE`.
- [ ] After the commit, the whole room (viewers and the sender's other tabs too) gets `goal:updated { roomId, userId, goals: Goal[] }` with that user's full list in order.
- [ ] `RoomSnapshot.goals` is `[{ userId, goals: Goal[] }]`: everyone who has goals in this session, also those who have left; `[]` without a session. A new session starts without goals.

**Session end for viewers who stay**
- [ ] When a session ends while the room stays open, the room gets `session:ended { roomId, sessionId }`. Clients then drop the goals (and with 024 the questions). Not sent when the room is closed; `room:closed` covers that.

**`GET /api/sessions/:sessionId/summary`** (shape in `CONTRACTS.md`)
- [ ] Only for someone who attended. An unknown session and one the caller did not attend give the same 404 `SESSION_NOT_FOUND`. An attendee who is banned from the room now: 403 `BANNED`. A `sessionId` that is no UUID: 400.
- [ ] `me.studyMinutes` and `me.focusMinutes` are measured as in 019 for this session only and rounded once, so they equal the caller's `session_studied` feed row. An open stay counts up to `last_seen_at`.
- [ ] `me.goals` is the caller's own list. `room.goalsDone` and `room.goalsTotal` count everyone's goals. Nobody else's goal texts are in the response.
- [ ] `participants`: everyone who attended, once each, in order of first arrival, with their focus minutes in this session; the caller is included.
- [ ] Works while the session is live (`endedAt: null`) and after it ended, also after the room was closed. It is right at once, without waiting for the `events` job, and writes nothing.
- [ ] The number of queries does not grow with the number of participants.

**Finding it again**
- [ ] Rows of `GET /api/users/feed` also have `entity_id` (the column exists). For `session_studied` it is the session id.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- New file `sessions/goals.ts` (`createGoalService`): `setGoals`, `toggleGoal`, `goalsOf(sessionId)`. New file `sessions/summary.ts`: `getSummary(sessionId, userId)`. SQL stays in `sessions/repository.ts`. Neither knows Express or Socket.IO; `socket.ts` emits after the service returns.
- Each goal command is one transaction that first takes the open session's lock from 017 (`FOR NO KEY UPDATE`, `ended_at IS NULL`), then touches goals. This follows the lock order, serialises two tabs, and keeps goals out of an ended session.
- Room and session minutes: 019b's query behind `studySessions` gets a filter by user **or** by session. One SQL text for the overlap rule, not a second copy.
- `sessions` gets a second router, `sessionRoutes`, mounted at `/api/sessions` with one `authenticate` in `main/app.ts`.
- `rooms` exports one new function, `isBanned(roomId, userId): Promise<boolean>`. The title comes from `roomTitles`, names from `publicProfiles`, each one batch.
- `session:ended` is sent by the one function of 017 that announces the result of `closeStays`.
- The `SessionEvent` type gains `goal.completed`. No handler is added; 019 marks such an event as processed.

## Decisions (Opus's call, override if wrong)
- **One command replaces the list** instead of add, edit and delete: three texts fit in one form, and repeating it after a lost ack is almost always harmless.
- **`done` is sent as the wanted value,** not "flip it": a double click or a retry then cannot undo itself. The name `goal:toggle` stays, as in the plan.
- **Editing a ticked goal keeps the tick.** Fixing a typo should not cost it.
- **Goals are frozen when the session ends.** The summary is a record. Tick before leaving.
- **Goals of people who left stay in the snapshot.** The client shows them next to the participants it knows, so a returning person needs no extra event, and the room total does not shrink.
- **`session:ended` was not in the plan.** A viewer who stays would otherwise show the last session's goals beside the next session's people.
- **404 for "not yours",** so nobody can test which session ids exist. **Banned is 403,** so a banned person cannot watch who is in the room through a live summary.
- **Participants in order of arrival, not by minutes.** Sorted by minutes it would be a ranking nobody asked for.
- **No list endpoint for past sessions.** The dashboard already shows the activity feed, and `entity_id` leads from there to the summary. Known limit: the newest 20 entries, and no entry for a session under 1 minute. Upgrade when someone needs older ones.
- **No `questions` field yet.** 024 depends on this spec and adds the field together with its data. A 0 from here would be a made-up number.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/sessions/**`, `isBanned` in `backend/src/modules/rooms/**`, the feed query and mapping in `backend/src/modules/progress/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{discussion,identity}/**`, `frontend/**`, `docs/**`; an achievement or feed entry for goals; questions (024); a `SUMMARY` phase (025)

## Tests (written test-first by the area worker)
Worker commits `test(023)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`, as in 019.

New:
- `backend/tests/integration/socket/goals.test.ts`:
  - set, edit, reorder (swap 1 and 3), remove; bad lists (0, 4, empty text, 201 characters, an `id` twice); a foreign goal and one of an older session, for both commands;
  - `goal:updated` reaches another member, a viewer and the sender's second tab; a refused or repeated command sends nothing;
  - `goal.completed`: once after tick, untick, tick; once for two ticks at once from two tabs (hold the session row from a separate client, as in 017); with a trigger that rejects inserts into `domain_events` the tick is not saved;
  - snapshot: goals of present and departed people; still there after leaving and returning to the same session; empty in the next one;
  - `session:ended`: a staying viewer gets it once when the last participant leaves, and not when the room closes;
  - a goal command that waits for the lock while the session ends acks `INVALID_STATE`.
- `backend/tests/integration/http/session-summary.test.ts`:
  - three people (one stays, one late, one early) with a pause: exact minutes, order, goal counts; `me` equals the feed row after `runJob('events')`;
  - someone with two stays is listed once; live, ended, and after `POST /close`; a second session of the same room is not mixed in;
  - 404 with identical bodies for unknown, never there, viewer and HTTP-only join, who are also not in `participants`; 403 banned; 400; 401;
  - another person's goal text is nowhere in the body; same number of queries for 2 and 8 participants;
  - the feed row's `entity_id` opens the summary.

Edits to existing tests, all in the red commit, nothing beyond this list:
- 015's `access.test.ts`: rows for `goal:set` and `goal:toggle`.
- `architecture.test.ts`: `session_goals` belongs to `sessions`.
- `packages/contracts/tests/schemas.test.ts`: rows for both events.
- Exact `RoomSnapshot` comparisons gain `goals`; full lists of socket events may add `session:ended`; exact feed rows gain `entity_id`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `Goal`, `RoomSnapshot.goals`, "Goals" (`goal:set`, `goal:toggle`, `goal:updated`, `session:ended`), `GOAL_NOT_FOUND`, `SESSION_NOT_FOUND`, `INVALID_STATE` for goals, `GET /api/sessions/:sessionId/summary`, `entity_id` in `GET /api/users/feed`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- If the whole room is away for more than 30 s, the session ends and the next one starts without goals. Default: accept; copying goals over would make them count in two summaries.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_023`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_023 TEST_REDIS_URL=redis://127.0.0.1:6379/9 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_023?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/9 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- The one place that holds the SQL for focus overlap
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
