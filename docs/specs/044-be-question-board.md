---
area: be
depends_on: [026b, 035, 036, 043]
parallel_with: [037, 038, 039, 040, 041]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/024-be-questions.md]
---

# Spec 044: Question board (backend)

## Goal
A question that found no answer in its room can go on a common board, where any signed-in learner can answer it (insight S7). Only the person who asked can put it there.

## Words used here
- **Room question:** a question of 024. **Board question:** what its asker published from it, with its own id and its own text.
- **Publish / withdraw:** the asker puts it on the board / takes it off.
- **Covered:** reported by enough people. Clients show a cover first and the text after a click.

## Three rules above the rest
1. **Only the asker publishes,** one question at a time. Nothing is published, offered to others or announced automatically, and the room is not told.
2. **An anonymous question stays anonymous.** The anonymity rule of 024 holds for the board: no response, notification, side effect or log line shows anyone else who asked. The author is stored; only the narrow checks named below read it, and no endpoint gives it out.
3. **The board never names or hints at the room or group:** no id, title, slug, visibility, or time of asking, and no topic that only non-public rooms use.

## Acceptance criteria

**Migration `backend/migrations/0020_question-board.sql`** (the next free number if 0020 is taken)
- [ ] `board_questions`: `id` UUID key; `question_id` unique, nullable → `questions`, set null; `author_user_id` → users, set null; `is_anonymous` BOOLEAN NOT NULL, no default; `topic_id` NOT NULL → topics; `body` VARCHAR(1000) NOT NULL; `hidden_at`; `created_at` NOT NULL. Indexes on `(created_at DESC, id DESC)`, `(topic_id, created_at DESC, id DESC)` and `(author_user_id)`.
- [ ] `board_answers`: `id` UUID key; `board_question_id` NOT NULL, cascade; `author_user_id` → users, set null; `body` VARCHAR(4000) NOT NULL; `is_accepted` BOOLEAN NOT NULL default false; `removed_at`; `hidden_at`; `created_at` NOT NULL. Unique `(board_question_id, author_user_id)`; at most one accepted per question (partial unique index); indexes on `(board_question_id, created_at DESC, id DESC)` and `(author_user_id)`.
- [ ] `reports`: the target types `board_question` and `board_answer`, which have neither room nor group (the old types still have exactly one); one report per reporter and board target; `is_counted` BOOLEAN NOT NULL default false; an index on `(target_type, target_id)` where `is_counted`.
- [ ] `notifications.board_question_id` → `board_questions`, nullable, cascade.

**Publishing**
- [ ] `GET /api/board/publishable`: my own room questions that are not deleted, whose session has ended, that have no accepted answer and are not on the board; the newest 50. `room` is given only if I can still enter it (`placesFor`, 035). `topic` is the room's primary topic if it may be shown on the board, else `null`.
- [ ] `POST /api/board/questions { questionId, body, topicId }`: `body` is the text as the asker wants it, 1 to 1000 characters after trim. Whether it is anonymous is copied from the room question; the request cannot choose it.
- [ ] A question that is unknown, deleted or someone else's is the same 404 `QUESTION_NOT_FOUND`. A running session or an accepted answer is 409 `INVALID_STATE`. Already on the board: 200 with what is there, unchanged. Two at once make one.
- [ ] `topicId` must be a topic that `GET /api/topics` could list (active, not used only by non-public rooms), else 400.
- [ ] Questions from private rooms and group rooms can be published too, also by someone who has left or was banned. Nothing in any other person's response tells them apart.
- [ ] At most 5 per user in 24 hours, then 429 `RATE_LIMITED`.
- [ ] `DELETE /api/board/questions/:id` withdraws: the asker only, else 403 `NOT_YOUR_QUESTION`. The board question and all its answers are erased. The room question is untouched and can be published again.

**Reading**
- [ ] `GET /api/board/questions?topicId=&unanswered=true&mine=true&before=`: newest first, 20 per page, filters can be combined. `unanswered` means no answer on it now. `mine` are those I published.
- [ ] `GET /api/board/questions/:id?before=`: the question, and its answers newest first, 20 per page. The accepted one is always in the question, on every page.
- [ ] Paging is as in 042: `nextCursor`, equal times neither lost nor repeated, a bad cursor 400. The number of queries does not grow with the page.
- [ ] A named asker and every answerer are shown with name and picture. For an anonymous question `author` is `null` and `isAnonymous` is `true`, for its asker too; `isMine` tells the asker, and only them.

**Answering**
- [ ] `POST /api/board/questions/:id/answers { body }`: 1 to 4000 characters after trim, plain text, always with the answerer's name. One per person and question, else 409 `ALREADY_ANSWERED`. At most 10 per user in 10 minutes, then 429.
- [ ] The asker may answer their own question. It shows their name and is treated like any other answer, everywhere (024).
- [ ] `PUT /api/board/questions/:id/accepted { answerId }`: the asker only, else 403 `NOT_ASKER`, the same for named and anonymous questions. It replaces an earlier one; the same one again changes nothing. An answer that is not on this question is 404 `ANSWER_NOT_FOUND`.
- [ ] `DELETE /api/board/answers/:id`: its author, or the asker of the question; else 403 `NOT_YOUR_ANSWER`. By the author it is erased, and they may answer again. By the asker it is gone from every response, and its author cannot answer this question again (`ALREADY_ANSWERED`, the same body). They are not told. An accepted answer stops being accepted.

**Reports**
- [ ] `POST /api/reports { boardQuestionId, reason }` or `{ boardAnswerId, reason }`, exactly one target, by anyone signed in. The copy of the text, 200 on a repeat, `INVALID_TARGET` for one's own and the limit are as in 026. Not on the board: `QUESTION_NOT_FOUND` / `ANSWER_NOT_FOUND`.
- [ ] A report counts if the reporter's account was at least 7 days old when it was sent. From the third one that counts, `isCovered` is `true`, for everyone alike. Nothing is removed, hidden from the list or refused because of reports, and no response has a number of them. A report that an admin dismissed (055) no longer counts, so dismissing can take the cover away.
- [ ] These reports are in no list of a room or a group. Admins read them through 055, with `room` and `group` `null`; for an anonymous question the author is as hidden from them as from everybody.

**Hidden by an admin** (055, `PUT /api/admin/reports/:reportId/content`)
- [ ] A hidden question is, with its answers, in no response but the admin's report, for its asker too, and every command on it is 404 `QUESTION_NOT_FOUND`. Publishing the same room question again is 409 `INVALID_STATE`, and `publishable` leaves it out.
- [ ] A hidden answer is in no response and stops being accepted. Its author cannot answer this question again (`ALREADY_ANSWERED`), as after a removal by the asker.
- [ ] Restoring brings either back as it was, an answer not as the accepted one. Neither the author nor the asker is told; nothing says that an admin did it.
- [ ] Hidden questions and answers stay when their author's account is deleted, without the author, like all others. If they went, an admin could work out who had asked.

**Notification** (035)
- [ ] An answer by someone else writes the event `board.answered` (user = the asker, payload `{ boardQuestionId, answerId }`) in its transaction. An own answer, and an answer to a question without an author, writes none.
- [ ] A seventh type `board_question_answered`: to the asker only, `actor` = the answerer, `boardQuestionId` set, all other places `null`. On by default and switchable. If the answer is gone by then, nothing is made.

**Account (026b)**
- [ ] After an account is deleted, its board questions and answers stay without their author: "Deleted user" for named ones; an anonymous question looks exactly as before. Accepted stays accepted. Its answers that an asker had removed are erased.
- [ ] The export part `discussion` gains my board questions and my answers with text and dates. It does not say that an asker removed one, and has nothing of others.
- [ ] Deleting a room question, room or group later leaves the board question as it is.

**Logs**
- [ ] The log line of every `/api/board` request leaves out `userId`, as 026b does for `question:*`: with it, the time of a line would name the asker.

**Compatibility**
- [ ] Rooms, their events and the summary do not change. Today's frontend works without a change and `frontend/` typechecks.

## Design
- **`discussion` owns both tables:** `board.ts` (`createBoardService`), rules in `policy.ts` (`canPublish`, `canRemoveAnswer`, `isCovered(count)`), routes under `/api/board`, mounted with one `authenticate` in `main/app.ts`. `publishable` is a path of its own, so it cannot be read as an id.
- One function builds a `BoardQuestion`. Its query selects `CASE WHEN is_anonymous THEN NULL ELSE author_user_id END`, and `author_user_id = $me` as `isMine`. The real author is read only by the check "did this user ask it?", the event, the report port and the export of the caller.
- New reads: `sessions` exports `openSessionIds(sessionIds)`; `rooms` exports `listedTopicIds(ids)` (the condition of `GET /api/topics`, written once) and `reportCounts(targetIds)` (reports that count, one batch); `identity` exports `accountCreatedAt(userId)`. Names come from `publicProfiles`, topics from `topicsByIds`.
- Reports stay in `rooms/reports.ts`. The port `reportedContent` learns the two target types and answers without a place.
- Answering takes the question row `FOR KEY SHARE`, accepting and removing `FOR NO KEY UPDATE`; withdrawing deletes the row. So an answer and a withdrawal at once end as 404 or as erased, never as a 500.
- The handler for the new type lives in `notifications`, source key `board:<answerId>`. The answerer comes from a narrow `discussion` export `boardAnswerAuthor(answerId)`; the payload holds no second person's id.
- The HTTP log middleware in `platform` takes a list of path prefixes without `userId`; `main` passes `['/api/board']`.
- Limits use the sliding-window helper of 015, the cursor the pattern of 042.

## Decisions (Opus's call, override if wrong)
- **In `discussion`, not `social`.** The asker, the anonymity rule, names and the report port are there. `notifications` must read the answer, and it may import `discussion` but not `social`.
- **Private rooms are allowed.** The question is the asker's own words, and they choose text and topic themselves. Refusing would tell them only that the room is private, and groups would lose the feature. The UI asks them to take names out of the text first.
- **"Without an answer" means without an accepted one.** Otherwise a single "no idea" would keep a question off the board.
- **Only after the session.** Before that, the room may still answer.
- **Anonymity is copied, not chosen.** A named question cannot become anonymous: the room saw the name.
- **Withdrawing erases the answers too.** Without the question they make no sense, and "taken back" should be true. To change the text, withdraw and publish again. The UI says how many answers go with it.
- **Questions of deleted accounts stay,** as in rooms. If they vanished with the account, that would show who had asked. The UI tells people to withdraw first.
- **The board has no moderators of its own.** Admins read its reports and can hide a text (055). The asker removes bad answers under their own question. Reports only cover: a few accounts working together cost a reader one click but cannot silence anyone, and accounts made for it must wait 7 days.
- **One answer per person.** It stops floods and, after a removal, the next try; no block list is needed.
- **The asker's own answer is not refused.** Otherwise everyone who answers would be ruled out as the asker.
- **No votes, comments, edits, search or live events,** and no notification for an accepted answer. Nobody asked for them.
- **Known limits:** people from the room may recognise the question. Withdrawing and publishing again removes a cover. An answer under the question of a deleted account can only be covered, or hidden by an admin.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{discussion,notifications}/**`, reports and the exports named above in `backend/src/modules/{identity,rooms,sessions}/**`, the new target types in `backend/src/modules/admin/**`, the HTTP log middleware in `backend/src/platform/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, the rest of `backend/src/platform/**`, `backend/src/modules/{groups,progress,social}/**`, `frontend/**`, `docs/**`; posts (045)

## Tests (written test-first by the area worker)
Worker commits `test(044)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/board-policy.test.ts`: `canPublish`, `canRemoveAnswer`, `isCovered` at 2 and 3.
- `backend/tests/integration/http/board.test.ts`: `publishable` for every condition and its opposite; publish from a public, a private and a group room, after leaving and after a ban; each refusal; edited text; twice, and two at once; the sixth in a day; a topic that is inactive, unknown, or only in private rooms; each filter alone and together; paging over 45 with equal times, questions and answers; answer, second answer, the eleventh in 10 minutes; accept, change, repeat, an answer of another question; delete by author, asker and a stranger, then answer again; withdraw, publish again; withdraw against answer, both orders, with a held row lock; same number of queries for 2 and 20; 401 on every endpoint.
- `backend/tests/integration/http/board-anonymity.test.ts`, with the scan and swap methods of 024:
  1. An anonymous question is published, answered by its asker and by others, accepted, reported, and its asker's account is deleted. Nothing that others receive (every board endpoint, notifications, socket events, reports of the room) holds anything of the asker, except the name on their own answer.
  2. With asker and another member swapped, everything others receive is equal. Refusals to a stranger are equal for a named and an anonymous question.
  3. Members and host of the room receive nothing when it is published or withdrawn.
  4. A scan of every board response for ids, titles and slugs of rooms, groups, sessions and room questions, and for the name of a topic used only by a private room: no hit, except in the asker's own `publishable`.
  5. No log line of the scene for `/api/board` has a `userId`, and none holds the asker's id in connection with the question or its notification.
- `backend/tests/integration/http/board-reports.test.ts`: both targets; the copy after withdrawal; repeat; own; both or no target; reports 2 and 3; an account of 6 days does not count, also when it is older later; a reporter's account is deleted; staff lists of the room do not have it; an admin's list does, for an anonymous question without anything of its asker.
- `backend/tests/integration/http/board-hidden.test.ts`: an admin hides and restores a question, an answer and an accepted answer; every endpoint and command in between, as asker, answerer and stranger; publish again while hidden; a dismissed third report takes the cover away; the asker's account is deleted while hidden: the admin's report looks the same.
- `backend/tests/integration/http/board-account.test.ts`: deletion of asker and answerer with the scan of all columns (026b); export; the room's group is deleted.
- `backend/tests/integration/socket/board-notification.test.ts`: both tabs of the asker and nobody else; switched off; own answer; the event handled again; the answer deleted before the handler ran; withdrawn afterwards.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: the two tables belong to `discussion`.
- 035's and 036's tests: exact settings gain the seventh type, exact notifications gain `boardQuestionId: null`.
- The export test gains the board; `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Question board" under Release R3 with shapes and eight endpoints, `ANSWER_NOT_FOUND`, `NOT_YOUR_ANSWER`, `ALREADY_ANSWERED`; the two targets in `POST /api/reports`; `board_question_answered` and `boardQuestionId` in notifications.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further place that would read the author of a question
- Never: send or log the author of an anonymous question or a reporter, publish anything without a request of its asker, add sample questions, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- May the asker remove other people's answers under their question? Default: yes.
- Should questions from private and group rooms be allowed on the board? Default: yes, by their asker only.
- Should board questions go when their author's account is deleted? Default: no, they stay without a name.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_044`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_044 TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_044?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/15 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rn "author_user_id" backend/src`, with one line per hit on the board tables saying why it cannot reach another user
- An anonymous board question as JSON, as its asker and as a stranger get it
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
