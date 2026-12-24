---
area: be
depends_on: [023]
parallel_with: [020, 021, 022]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 024: Questions with votes and an accepted answer (backend)

## Goal
Participants ask questions, anonymously if they want, vote for the ones they share, and the asker or whoever controls the room picks the best answer (FR-20, FR-21). All of it lives in the `discussion` module.

## The anonymity rule
Nothing the server sends to anyone but the asker may show or let them work out who asked an anonymous question: no HTTP response, socket event, ack, snapshot, summary or feed entry, and no side effect. The author id is stored for moderation; no endpoint reads it out. No log line written by our code names the asker of a question.

What this means here, beyond leaving out the name:
- The payload for others carries `isAnonymous: true` and `author: null`, and no field that differs per receiver. What belongs to one person (`askedIds`, `votedIds`) goes only to that person's own sockets.
- Votes are counts. Who voted is never sent: the one person who did not vote would be the asker.
- An accept is announced without saying who did it.
- **An asker's own answer is treated like any other,** in `answerCount`, in the summary and when it is accepted. Refusing it or leaving it out would tell the controller that its sender is the asker.
- `OWN_QUESTION` is acked only to the asker about their own question.
- Asking triggers no other event about the asker (no message, no presence or status change).

Known limit: in a small room people can still guess, from the topic, the style, or a question that everyone else voted for.

## Acceptance criteria

**Migration `backend/migrations/0010_questions.sql`** (the next free number if 0010 is taken)
- [ ] `questions`: `id` UUID key; `room_id`, `session_id` NOT NULL, cascade; `author_user_id`, set null when the user is deleted; `body` VARCHAR(1000) NOT NULL; `is_anonymous` BOOLEAN NOT NULL, no default; `accepted_message_id` → `room_messages`, set null on delete; `created_at` NOT NULL. Index on `(session_id, created_at)`.
- [ ] `question_votes`: `question_id`, `user_id` (both cascade), `created_at`; primary key `(question_id, user_id)`.
- [ ] `room_messages.question_id` → `questions`, nullable, set null on delete, with a partial index where it is not null.

**Commands**

| Event | Does | Refusals of its own |
|---|---|---|
| `question:ask { roomId, body, isAnonymous }` | adds a question to the open session. `body` 1 to 1000 characters after trim; `isAnonymous` is required | `RATE_LIMITED` over 5 per 60 s per user |
| `question:vote { roomId, questionId, vote: boolean }` | adds or removes the sender's vote | `OWN_QUESTION` |
| `chat:send { ..., questionId? }` | a chat message that answers the question | as chat today, plus `QUESTION_NOT_FOUND` |
| `question:accept { roomId, questionId, messageId }` | makes that answer the accepted one, in place of an earlier one | `NOT_ASKER`; `MESSAGE_NOT_FOUND` if the message is not a live answer to this question |

- [ ] A question of another room or an older session is `QUESTION_NOT_FOUND` everywhere, checked before the refusals above.
- [ ] Access level `member` for all: lurkers get `READ_ONLY`, outsiders `NOT_IN_ROOM`.
- [ ] Asking, voting and accepting work in every phase and while a focus timer runs. Answering follows the chat rule: `CHAT_LOCKED` in `PROBLEM`, and the chat limit counts it.
- [ ] Accept is allowed for the asker, or for the user who controls the room at that moment (018). A refusal is the same whether or not the question is anonymous.
- [ ] A command that changes nothing (same vote, same answer) acks ok, and nothing is written or sent.

**What is sent** (shapes in `CONTRACTS.md`)
- [ ] `question:updated { roomId, question: Question }`, identical for the whole room, after a new question, vote, answer or accept; always the full question.
- [ ] `question:mine { roomId, askedIds, votedIds }`, full lists for this session, to all sockets of the sender in this room and to nobody else, after their own ask or changed vote.
- [ ] `chat:new`, and the messages in the snapshot, in the HTTP join response and in `GET /api/rooms/:roomId/messages` (018b), have `questionId: string|null`.
- [ ] `RoomSnapshot.questions`: the newest 100 questions of the session, oldest first (`shortcut:` comment for the cap). `RoomSnapshot.myQuestions`: `{ askedIds, votedIds }` of the joining user. Both are empty in a new session.
- [ ] Deleted messages (`deleted_at`) are not counted and not shown as accepted.
- [ ] The number of queries for a snapshot does not grow with the number of questions.

**Events**, in the same transaction as the change, with `recordEvents` from 019

| Type | User | Payload |
|---|---|---|
| `question.asked` | the asker | `{ questionId, isAnonymous }` |
| `answer.accepted` | the sender of the accepted answer | `{ questionId, messageId }` |

- [ ] No handler is added. No achievement, feed entry or number changes because of a question.

**Summary**
- [ ] `GET /api/sessions/:sessionId/summary` gains `questions: { total, answered }` for the whole session. Answered means at least one live answer, whoever sent it. Nothing per person.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- New file `discussion/questions.ts` (`createQuestionService`), so chat and questions do not share a service file. Rules go into `discussion/policy.ts` as pure functions: `canVote`, `canAccept({ isAsker, isController })`.
- **The author does not leave the repository by accident.** The query that loads questions for sending selects `CASE WHEN is_anonymous THEN NULL ELSE author_user_id END`. The real id is read only by a second, narrow method that answers "did this user ask it?" and by the `askedIds` query. One function builds the `Question` for every sender (event and snapshot).
- Each command is one transaction that locks the question row first (`FOR NO KEY UPDATE`), then writes, then loads the `Question` in the same transaction. Emit after the commit. Two votes at once then cannot send an old count last.
- The controller comes from the `sessions` function that the pipeline's level `controller` already uses; `sessions/index.ts` exports it if it does not yet. `discussion` may import `sessions`.
- Two ports, declared by `sessions` and supplied by `discussion` in `main/container.ts`: `roomQuestions(sessionId, userId)` for the snapshot and `questionCounts(sessionId)` for the summary.
- Names come from `publicProfiles`, one batch for authors and answer senders.
- The ask limit uses the sliding-window helper of 015.

## Decisions (Opus's call, override if wrong)
- **After 023, not beside it.** The code is in another module, but both change the snapshot, the summary, the socket schemas and the container, and migrations must merge in number order.
- **Asking while chat is locked is allowed.** `PROBLEM` is the phase for finding out what people are stuck on, and during focus a written question interrupts nobody and stops the asker from forgetting it. Answers are conversation, so they wait for the chat.
- **One server event for new and changed questions.** The client replaces by `id`; there is no separate "new" case to get wrong.
- **`isAnonymous` has no default.** A client that forgets it gets an error instead of exposing someone.
- **`vote` is the wanted value,** as `done` in 023, so a retry cannot flip it back.
- **An answer is a normal chat message.** It is not shown twice and needs no second store. Known limit: after a reconnect only answers among the last 50 messages come back; `answerCount` and the accepted answer are always complete.
- **A lurking host cannot accept.** The level is `member` for all question events; joining visibly takes one click.
- **The accepted answer can be changed, not taken back.** Nobody asked for it.
- **The answerer is credited by name on the accepted answer.** Counting contributions in `progress` waits for the spec that shows them; everything needed is in the tables. That spec must not count an answer accepted on the sender's own question, and must show counts only to the user themselves if they could point to an asker.
- **No closing, editing, deleting or reporting of questions.** Reports come with the moderation spec; until then the author can be found only in the database.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/discussion/**`, the two ports and the export in `backend/src/modules/sessions/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{identity,rooms,progress}/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(024)` red first; tests are read-only after that commit.

New:
- `backend/tests/integration/socket/question-anonymity.test.ts`. People: a host (controls the room), the asker, a member, a viewer; each records every event and ack. An account is given a display name, username and avatar that appear nowhere else.
  1. **Scan.** After everyone has joined, start recording. The asker asks anonymously, asks again with a bad body, votes on their own question, answers it, gets an answer from the member, accepts one and changes it; the host accepts too. Nothing the other three received in that time contains the asker's id, username, display name, avatar or any of their `socketId`s, except the `chat:new` of the asker's own answer and an `acceptedAnswer` that shows it.
  2. **Swap.** Run the same scene in two rooms with the same people joining in the same order, but with asker and member in swapped roles for the question only (leave out the answer by the asker). For host and viewer, compare everything received, a fresh `room:snapshot`, the summary, `/access`, the lobby, the knowledge feed and their own activity feed: after replacing times and all ids except user ids with numbered placeholders, both runs are equal. This also catches side effects a scan cannot see.
  3. `question:mine` reaches both tabs of the asker and nobody else; another person's snapshot has empty `askedIds`.
  4. Accepting the asker's own answer: the host gets a plain ok, `answerCount` and the summary count it.
  5. A failing insert (temporary trigger) acks `INTERNAL`, sends nothing to others, and the asker's id is not in the `Question` or any ack.
  6. After `runJob('events')`: nobody gets an event because of the question, and `progress` tables are unchanged.
- `backend/tests/integration/socket/questions.test.ts`: a named question shows its author; every command and refusal in the table, for asker, controller, member, viewer and another room; ask, vote and accept in each phase and with a running timer; answer locked in `PROBLEM`; vote twice, remove, remove twice; two votes at once give 2; sixth ask in 60 s; change the accepted answer; a stand-in controller may accept, the host who lost control may not; a deleted answer; the two domain events and none for refused or repeated commands; snapshot after reconnect and in a new session; same number of queries for 2 and 20 questions.
- `backend/tests/unit/question-policy.test.ts`: `canVote`, `canAccept`.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `no-ai.test.ts`: drop the `question:ask` line, because the event exists again with a new payload. `question:upvote` stays without a response.
- 015's `access.test.ts` and `packages/contracts/tests/schemas.test.ts`: rows for the three new events and `questionId` in `chat:send`.
- `architecture.test.ts`: `questions` and `question_votes` belong to `discussion`.
- Exact comparisons gain the new fields: `RoomSnapshot` (`questions`, `myQuestions`), messages and `chat:new` (`questionId`), the summary of 023 (`questions`).
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `Question`, the snapshot fields, "Questions" (`question:ask`, `question:vote`, `question:accept`, `question:updated`, `question:mine`), `questionId` in `chat:send`, `chat:new` and messages, the codes `QUESTION_NOT_FOUND`, `OWN_QUESTION`, `NOT_ASKER`, `questions` in the summary, the note under "Removed (spec 004)".

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any new place that would read the author of an anonymous question
- Never: send or log the author of an anonymous question, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- None.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_024`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_024 TEST_REDIS_URL=redis://127.0.0.1:6379/10 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_024?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/10 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rn "author_user_id" backend/src`, with one line per hit saying why it cannot reach another user
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
