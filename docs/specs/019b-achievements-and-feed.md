---
area: be
depends_on: [019]
parallel_with: [020, 021, 022]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/019-events-and-progress.md]
---

# Spec 019b: Achievements, topic progress and activity feed from events

## Goal
Fill the skill tree and the activity feed from measured data, and award achievements from events instead of inside the join (FR-24). An award that fails can then no longer undo a join.

## Acceptance criteria

**One refresh**
- [ ] `refreshUser` from 019 also updates topic progress, achievements and the feed, in the same transaction. The handlers and `npm run progress:rebuild` both use it; there is no second path.
- [ ] `session.joined` gets the same handler as `session.left`, with `since = joinedAt`.

**Achievements**
- [ ] One table of rules in `progress/achievements.ts`. A rule is reached when the measured value is **at least** the target. Every rule that is reached and not yet earned is awarded, also several at once.

| Code | Name | Description | Rarity | `condition_type`, target | Value |
|---|---|---|---|---|---|
| `first_room`, `five_rooms`, `ten_rooms`, `twenty_five_rooms` | as today | as today | as today | `rooms`: 1, 5, 10, 25 | `rooms.countJoinedRooms` |
| `streak_3`, `streak_7` | as in `seed.ts` | as in `seed.ts` | as in `seed.ts` | `streak`: 3, 7 | longest streak ever |
| `messages_50` | as in `seed.ts` | as in `seed.ts` | as in `seed.ts` | `contributions`: 50 | `discussion.countMessages` |
| `focus_10_hours` | Deep Focus | Focused for 10 hours in total | `rare` | `hours`: 10 | all-time focus time |
| `focus_50_hours` | Focus Master | Focused for 50 hours in total | `epic` | `hours`: 50 | all-time focus time |

- [ ] Each achievement is earned once, however often an event is handled. Nothing is ever taken away. A missing `achievements` row is inserted from the rule, so no seed is needed; an existing row is not changed.
- [ ] `backend/scripts/seed.ts` takes its achievements from this table and no longer has its own list.
- [ ] A live award writes the event `achievement.unlocked` (user; payload `{ code, name, description, rarity }`) in the same transaction. Its handler sends `achievement:unlocked` with that payload to every connected socket of that user, in a room or not, and to nobody else. A rebuild awards without this event, so it sends no toast.
- [ ] `POST /api/rooms/:roomId/join` always answers `unlockedAchievement: null`. The port `unlockRoomMilestone` and its code are gone.
- [ ] If the achievement tables cannot be written, a join over HTTP and socket still succeeds and is saved. The event is tried again (019).

**Topic progress**
- [ ] Per user and topic, over all sessions in rooms whose primary topic it is: `total_minutes` (study time, rounded once), `sessions_joined` (different sessions), `last_studied_at` (the latest end of a stay). Rooms without a topic give no row.
- [ ] `proficiency_score` and `confidence_score` are never written and stay 0. `GET /api/users/skill-tree` keeps both fields and orders by `totalMinutes` descending, then name.

**Activity feed**
- [ ] Migration `backend/migrations/0008_activity-feed-key.sql` (next free number): `activity_feed.source_key VARCHAR(100)`, nullable, unique together with `user_id`. Existing rows keep NULL.

| `activity_type` | `entity_type`, `entity_id` | `source_key` | `summary` | `metadata` | `created_at` |
|---|---|---|---|---|---|
| `session_studied` | `session`, session id | `session:<session id>` | `Studied 42 min in <room title>` | `{ roomId, studyMinutes, focusMinutes }` | latest end of a stay |
| `achievement_earned` | `achievement`, achievement id | `achievement:<code>` | `Earned "<name>"` | `{ code, rarity }` | `earned_at` |

- [ ] One `session_studied` row per user and session, once it has at least 1 minute (rounded). Coming back to the same session updates that row.
- [ ] `user_id` and `actor_user_id` are the user. `GET /api/users/feed` keeps its shape and still returns only the caller's own rows, so a private room's title is seen only by someone who was in it.

**Rebuild and compatibility**
- [ ] After emptying `user_daily_metrics`, `user_topic_progress`, `activity_feed` and `user_achievements`, a rebuild gives the same rows as the live handlers, except generated ids, `updated_at`, `earned_at` and the `created_at` of `achievement_earned`. Run without emptying, it changes no value besides generated ids and `updated_at`.
- [ ] Today's frontend works without a change and `frontend/` typechecks. `architecture.test.ts` passes unchanged.

## Design
- `sessions` exports one new read, used for both topics and feed:
```ts
studySessions(userId: string, tx?: Database):
  Promise<{ sessionId: string; roomId: string; studySeconds: number; focusSeconds: number; lastEndedAt: Date }[]>
```
  It uses the words and the SQL of 019: merged stays, an open stay up to `last_seen_at`.
- `rooms` exports `primaryTopics(roomIds, tx?): Promise<Map<roomId, topicId>>`. `studyTotals`, `countJoinedRooms`, `countMessages` and `roomTitles` accept `tx?` where they do not yet, because a refresh runs in one transaction.
- Topic progress is replaced for all topics on every refresh (a user has few). Feed rows are written only if their `created_at` is not before `since`; a rebuild writes all.
- `refreshUser` returns the newly awarded achievements. The handler records the events; the rebuild ignores the result.
- `progress` declares the port `notifyUser(userId, achievement)`. `main/container.ts` supplies it by looping over the connected sockets whose `socket.data` user matches. Mark it `shortcut: one server process, use a Socket.IO room per user when a second one runs`.
- The condition of a rule is compared by a pure function `reachedRules(values, earnedCodes)`. Hours compare in minutes, without rounding to hours.

## Decisions (Opus's call, override if wrong)
- **Skill tree scores stay 0.** Nothing measures skill or confidence. Today's frontend draws its bar from `proficiencyScore` and would show `NaN%` without the field, so it now shows 0% for real topics until a frontend spec shows minutes instead.
- **Creating a room counts as joining it** for `first_room`. `roomsJoined` on the dashboard already counts it, and one count is better than two.
- **Longest streak, not current,** so a rebuild awards the same as the live path.
- **`messages_50` is checked when the user joins, leaves or finishes a cycle,** not when the message is sent. Chat writes no events.
- **A toast can come twice** if the server stops between sending and saving. The client ignores a repeated `code`. Someone who is offline gets no toast but sees the achievement and the feed row.
- **Only the primary topic counts,** so one minute is not counted for several topics of one room.
- **Known limit:** two rooms with the same topic open at the same time count twice in the topic minutes. Mark it with a `shortcut:` comment. Days and totals are merged correctly (019).

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**` (the new socket event), `backend/src/modules/progress/**`, `backend/src/modules/sessions/**` (the read, removing the port), the exports in `backend/src/modules/rooms/**` and `backend/src/modules/discussion/**` named above, `backend/src/main/**`, `backend/scripts/seed.ts`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `frontend/**`, `docs/**`; levels and reputation; goals (023), questions (024)

## Tests (written test-first by the area worker)
Worker commits `test(019b)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`, as in 019.

New:
- `backend/tests/unit/achievement-rules.test.ts`: every rule just below, at and above its target; several at once; earned ones are skipped; longest streak with a gap.
- `backend/tests/integration/socket/achievements.test.ts`:
  - the first join gives `first_room` by event to both tabs of the user, one of them outside the room, and to no other user; the HTTP answer has `null`;
  - a user who already has 6 rooms and no achievements gets `first_room` and `five_rooms` on the next join;
  - handling the events again awards and sends nothing;
  - with a temporary trigger that rejects inserts into `user_achievements`, HTTP join and `room:join` succeed and their rows are saved; after dropping it, the next run awards.
- `backend/tests/integration/http/progress-feed.test.ts`: skill tree minutes, sessions and order over several rooms and topics, a room without a topic; one feed row per session, updated after a return, none under half a minute; another user does not see it; the room title of a private room is only in the feeds of people who were there.
- `backend/tests/integration/db/rebuild-all.test.ts`: the rebuild criterion, that no `achievement.unlocked` event is written by it, and that older earned achievements get their feed row.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `tests/integration/http/rooms.test.ts` and `join-closed.test.ts`: `unlockedAchievement` is `null`.
- `tests/integration/http/users.test.ts`: run `runJob('events')` after the join and expect `first_room` from the profile and achievements endpoints; the hand-made topic row and feed row must fit the rows that now exist.
- Tests from 014b to 019 that expect an achievement in the join response, or fakes of `unlockRoomMilestone`: `null`, and the fake goes.
- Full lists of socket events may add `achievement:unlocked`; lists of domain events may add `achievement.unlocked`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `achievement:unlocked`, `unlockedAchievement` always `null`, `GET /api/users/skill-tree`, `GET /api/users/feed`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command and the rebuild.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Until a frontend spec listens to `achievement:unlocked`, no toast is shown in the room. Default: accept.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_019b`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_019b TEST_REDIS_URL=redis://127.0.0.1:6379/5 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_019b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/5 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rn "unlockRoomMilestone" backend/src` finding nothing
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
