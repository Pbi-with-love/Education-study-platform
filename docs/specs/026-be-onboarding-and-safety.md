---
area: be
depends_on: [025, 024b]
parallel_with: [027, 027b, 028]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 026: Onboarding, deleting messages and questions, reports (backend)

## Goal
Learn what a user studies and in which time zone they live (FR-02), so Explore can put matching rooms first and study days stop being UTC. Let people remove messages and questions and report abuse (FR-11). Export, account deletion and logs follow in 026b.

## Acceptance criteria

**Migration `backend/migrations/0013_onboarding-and-reports.sql`** (or the next free number)
- [ ] `user_profiles`: `topic_ids UUID[] NOT NULL DEFAULT '{}'` (at most 5), `study_level VARCHAR(20)` (`beginner`, `intermediate`, `advanced` or NULL), `study_goal VARCHAR(300)`. The existing `level` is the experience level and has nothing to do with it. `timezone` and `users.onboarding_stage` exist already.
- [ ] `questions.deleted_at TIMESTAMPTZ`, nullable.
- [ ] Table `reports`: `id` UUID key, `room_id` NOT NULL (cascade), `reporter_user_id` and `reported_user_id` (users, set null on delete), `target_type` (`message` | `question` | `user`), `target_id` UUID NOT NULL, `reason` VARCHAR(500) NOT NULL, `content` TEXT, `is_anonymous` BOOLEAN NOT NULL DEFAULT false, `created_at` NOT NULL. Unique `(reporter_user_id, room_id, target_type, target_id)`; index on `(room_id, created_at)`.

**Onboarding**
- [ ] `PUT /api/users/onboarding { topicIds, level, goal?, timeZone? }` saves 1 to 5 different topic ids in the given order, the level, and a goal of up to 300 characters (empty or missing clears it), and marks onboarding as done. Calling it again replaces the answers. An unknown or inactive topic, or an invalid time zone, is 400 and saves nothing.
- [ ] `PUT /api/users/onboarding { skip: true, timeZone? }` marks it as done and changes no answer.
- [ ] `GET /api/users/onboarding` returns `{ done, topics, level, goal, timeZone }`. Only the user themselves can read it. Existing users start with `done: false`.
- [ ] `GET /api/rooms?sort=for_you` lists rooms whose primary topic is one of the caller's topics first; inside both groups the order of 025 holds, and paging and filters work as before. Without topics, and with `sort=popular` (default), nothing changes.

**Time zone**
- [ ] `POST /api/auth/login`, `/register` and `/refresh` take an optional `timeZone` and store it if it is valid and different. An invalid one is ignored: it never blocks a login.
- [ ] Valid means: the rule of 019 (`validTimeZone` in `identity/profile.ts` gives the same name back: `UTC`, or a name with a `/` that `Intl.DateTimeFormat` accepts), and Postgres knows the name too (`pg_timezone_names`). Otherwise a zone that is newer than the database would make every later refresh of that user's numbers fail.
- [ ] A changed zone writes the event `user.timezone_changed` (user, no payload) in the same transaction. Its handler recomputes all of that user's days with `refreshUser(userId, null)`. The same zone again writes nothing. Without `timeZone` in the body, the three auth calls run no extra query.

**Deleting a message: `message:delete { roomId, messageId }`**
- [ ] Allowed for the sender, the host and an active moderator. Controlling the room gives no right to it: an ordinary member who holds the controls while the host is away can delete only their own. Anyone else: `NOT_YOUR_MESSAGE`. Access level `member`: lurkers get `READ_ONLY`.
- [ ] Sets `deleted_at`. The whole room, viewers too, gets `message:deleted { roomId, messageId }`, which does not say who did it. If the message was an answer, `question:updated` follows with the new `answerCount` and `acceptedAnswer`.
- [ ] A message that is not in this room is `MESSAGE_NOT_FOUND`. Deleting twice acks ok and sends nothing the second time.
- [ ] Afterwards its text is in no snapshot, join, history, knowledge feed, question or accepted answer.

**Deleting a question: `question:delete { roomId, questionId }`**
- [ ] Allowed for the asker, the host and an active moderator; anyone else, a stand-in controller too, gets `NOT_YOUR_QUESTION`. Access level `member`. A question that is not in the room's current session is `QUESTION_NOT_FOUND`.
- [ ] In one transaction, with the question row locked as in 024: set `deleted_at`, delete its votes, clear the accepted answer (`accepted_message_id`), and set `question_id` to NULL on its answers, which stay as ordinary chat messages. The text of the question stays stored.
- [ ] The whole room, viewers too, gets `question:deleted { roomId, questionId }`. The ack is a plain ok. Event and ack are the same whoever removed it, and nothing extra is sent to anyone (no `question:mine`), so neither shows who did it or that it was the asker.
- [ ] Afterwards it is in no snapshot, `myQuestions` or summary count, and vote, accept and answering give `QUESTION_NOT_FOUND`. Deleting twice acks ok for those allowed and sends nothing the second time.

**`POST /api/reports { roomId, targetType, targetId, reason }`**
- [ ] `reason` is 1 to 500 characters. 201 for a new report; the same reporter and target again is 200 and keeps the first. A user can be reported once per room.
- [ ] For a message or question, its text at that moment is copied into `content`; later deletion does not change the copy. A message or question that is already deleted can still be reported. For a user, `content` is null.
- [ ] Allowed for anyone who may watch the room now (025), and for anyone who has a member row in it, whatever its status, also after the room closed. So a banned person can still report what happened. Others get the refusal of the entry policy.
- [ ] The target must belong to that room (`MESSAGE_NOT_FOUND`, `QUESTION_NOT_FOUND`; a user needs a member row there, else `MEMBER_NOT_FOUND`). Reporting yourself or your own text is `INVALID_TARGET`.
- [ ] At most 10 reports per user in 10 minutes, then 429 `RATE_LIMITED`.

**`GET /api/rooms/:roomId/reports`**
- [ ] For the host and active moderators, with the checks and codes of `GET .../access` (016b). The newest 100.
- [ ] A report about the caller is not in their list, and nothing in the answer hints that one was left out.
- [ ] The reporter is never shown, to nobody.
- [ ] For an anonymous question: `isAnonymous: true` and `reportedUser: null`. The stored `reported_user_id` is never sent and never logged.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- **`identity`:** new file `onboarding.ts` (`createOnboardingService`). It declares a port for the active topics of a list of ids, supplied by `rooms` as a lazy function in `main/container.ts`, because `identity` is built first. `topicsByIds` exists but does not say whether a topic is active, and `getSkillTree` spreads its rows into its answer: do not add a field to them, give it an option for active topics only. Put the topics in the user's order in the caller. It exports `topicIds(userId): Promise<string[]>` for the sort in `rooms`. "Done" is `users.onboarding_stage = 'completed'`. One function `saveTimeZone(userId, zone, tx)` serves onboarding and the three auth calls. The rule of 019 stays in one function.
- **On refresh** save the zone before the token is rotated: a database error must not use the token up. `/refresh` has no `validate` today; a missing or bad body must still refresh.
- **`user.timezone_changed`** is handled in `progress/service.ts` through `live(...)`, which must then accept `null` as the start. Only `live` records `achievement.unlocked` for what the recomputation awards; `refreshUser` alone would lose it.
- **`rooms`:** new file `reports.ts` (`createReportService`), routes in `http.ts`. It declares one port, supplied by `discussion`: `reportedContent(type, id): Promise<{ roomId, authorUserId, text, isAnonymous } | null>`. This is the one new place that reads the author of an anonymous question (024). Who may report and who may list are pure functions in `rooms/policy.ts`. The error handler logs whole database errors, which could name an anonymous author: catch them here as `command` in `discussion/questions.ts` does, log only a label and the SQLSTATE, and throw `INTERNAL`.
- **`discussion`:** one pure function `canDelete({ isAuthor, isHost, isModerator })` in `policy.ts`, for messages and questions. Host and moderator come from `rooms.memberRoles(roomIds, tx)`, the asker from `isAsker` (024).
  - `question:delete` runs through `command` in `questions.ts`, which locks the session, then the question. `lockQuestion`, `questions`, `mine` and `questionCounts` must leave out deleted questions; the delete itself needs to find a deleted one, for the second ack.
  - `message:delete`: read `question_id` first, lock that question if there is one, then one conditional `UPDATE ... WHERE deleted_at IS NULL RETURNING question_id`. Send `question:updated` only for a question of the current session.
  - 024 already leaves deleted messages out of `answerCount`, the accepted answer, history, the feed and the retry of `chat:send`. Test it, do not build it again.
- **Snapshot replay (024):** `room:join` replays changes that arrive while the snapshot is read. Add `message:deleted` and `question:deleted` to `ReplayEvent` and its switch in `sessions/socket.ts`, or a join in that moment shows deleted text. `question:deleted` uses the key of `question:updated` for the same id, so the last one wins; `message:deleted` has its own key per message and is kept when the session ends, because messages belong to the room.
- **Lock order:** `study_rooms`, `room_sessions`, `session_participants`, `pomodoro_cycles`, `pomodoro_segments`, `session_goals`, `questions`, `room_messages`, then `domain_events` and the per-user advisory locks.
- **After waiting for a lock, read in a second statement:** roles, asker and `deleted_at` are read after the lock, not with it.
- **Emit after the commit. Never swallow a database error:** a caught one is logged without its details and answered as `INTERNAL`.
- `AppError` has no default status for `NOT_YOUR_MESSAGE`, `MESSAGE_NOT_FOUND`, `MEMBER_NOT_FOUND`, `INVALID_TARGET` and some others and would answer 500. `platform/**` is out of scope, so pass message and status, as `questions.ts` does.
- `/api/reports` is mounted with one `authenticate` in `main/app.ts`.
- The limits use the sliding-window helper of 015.

## Decisions (Opus's call, override if wrong)
- **Topic ids are an array in the profile,** not a new table: at most five, always read and written together.
- **The time zone is also taken on refresh.** Sessions renew themselves for weeks, so many users would never pass the login form again.
- **Changing the zone recomputes old days too.** A user has one zone, and a mix of two would count some hours twice or never. An achievement stays.
- **Deleting is a socket event,** because it concerns people who are in the room now. Reporting is HTTP, because it must work after leaving.
- **A stand-in controller runs the timer, not the people.** Removing what others wrote is only for the host and the moderators the host chose.
- **Known limit:** if neither host nor moderators are there, people can tell that the asker removed the question, but not who that is.
- **The text stays in the database after deletion,** unreadable for everyone. Otherwise someone could write an insult, delete it and be safe from a report. Account deletion removes it (026b).
- **Reports are stored, and the room's own host and moderators read them.** There is no admin role. Known limit: a report about the host is seen only by moderators, if there are any.
- **Hiding the reporter** protects them from the person who runs the room.
- **No "handled" mark, no counter, no automatic ban.** Nobody asked for them.
- **`reason` is free text;** the UI may offer fixed choices.

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{identity,rooms,discussion}/**`, `backend/src/modules/progress/service.ts` (one handler), `backend/src/modules/sessions/socket.ts` (only the two replay events), `backend/src/main/{app,container}.ts`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, the rest of `backend/src/modules/sessions/**`, `frontend/**`, `docs/**`; export, account deletion, logging (026b)

## Tests (written test-first by the area worker)
Worker commits `test(026)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/safety-policy.test.ts`: `canDelete`, who may report, who may list.
- `backend/tests/integration/http/onboarding.test.ts`: save, edit, skip before and after saving, every bad value (0 and 6 topics, a double, unknown, inactive), nothing saved on 400; `for_you` with and without topics, with filters and over two pages.
- `backend/tests/integration/http/time-zone.test.ts`: login, register and refresh with a valid, an invalid and the same zone; a stay around midnight moves to the other day after the change and `runJob('events')`, together with its streak day; a name `Intl` accepts but Postgres does not (test the check with a fake) is not stored.
- `backend/tests/integration/socket/message-delete.test.ts`: every caller (sender, host, moderator, member, viewer, outsider; a stand-in controller may delete their own message and is refused for another's); all receivers; an answer and an accepted answer; twice; another room; every place where the text must be gone; a retry of `chat:send` for it (018b); a delete while another socket's `room:join` reads its snapshot (as in `snapshot-order.test.ts`).
- `backend/tests/integration/socket/question-delete.test.ts`: every caller, as above; votes, accepted answer, answers, snapshot and summary afterwards; a vote and an answer sent at the same moment; a delete while another socket's `room:join` reads its snapshot; twice; an older session. **Anonymity:** delete one anonymous question as its asker and another as the host: ack and everything the others receive are equal apart from the ids, and contain nothing of the asker or the host.
- `backend/tests/integration/http/reports.test.ts`: each target; the copy after deletion; repeat; each refusal; reporting after a ban, after leaving and after closing; the eleventh report; the list for host, moderator, member, outsider; a report about the host is missing for the host and there for the moderator.
- `backend/tests/integration/http/report-anonymity.test.ts`: an anonymous question by a moderator is reported by a member. The host's list and every response and event to anyone but the asker contain none of the asker's id, username, display name or avatar. The asker's own list just lacks it. No response names the reporter.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `backend/tests/unit/architecture.test.ts`: `reports: 'rooms'` in the table owners.
- `backend/tests/integration/socket/access.test.ts`: rows for `message:delete` and `question:delete`, both `member`, placed so that the messages and questions the other rows need still exist.
- `packages/contracts/tests/schemas.test.ts`: rows for both events and the new bodies.
- These pass unchanged: `migrations` (`reports.target_id` has no foreign key), `http-outage`, `authService`, `snapshot-order`, `question-anonymity`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `GET` and `PUT /api/users/onboarding`, `timeZone` on login, register and refresh, `sort` on `GET /api/rooms`, "Deleting messages and questions", `NOT_YOUR_MESSAGE`, `NOT_YOUR_QUESTION`, `POST /api/reports`, `GET /api/rooms/:roomId/reports`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further place that would read the author of an anonymous question
- Never: send or log the author of an anonymous question or a reporter, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- `POST /api/reports` has no `inviteCode`, so someone who only watches a private room by invite gets `INVITE_REQUIRED`, although "anyone who may watch" may report. Default: build it as the contract says, without a code.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_026`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_026 TEST_REDIS_URL=redis://127.0.0.1:6379/7 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_026?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/7 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rnE "reported_user_id|reporter_user_id" backend/src`, with one line per hit saying why it cannot reach a client
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
