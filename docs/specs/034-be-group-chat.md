---
area: be
depends_on: [033]
parallel_with: [027b, 028, 029, 030, 031, 037, 038]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/018b-be-reliable-chat.md]
---

# Spec 034: Group chat and mentions (backend)

## Goal
Every group has a chat that stays after the session (FR-37), with the same rules for messages as the room chat: no doubles, paging, deleting, reporting. In both chats a message can mention people, but only people who can read it (FR-38, first part).

## One table, one set of rules
A group message is a row of `room_messages` with a `group_id` instead of a `room_id`. `discussion` owns the table and the rules for both. What differs is only the **place**, `{ roomId } | { groupId }`: who may read and write there, and how a message is delivered. Saving, recognising a repeat, paging, naming a sender, mentions and deleting exist once.

## Acceptance criteria

**Migration `backend/migrations/0015_group-chat.sql`** (the next free number if 0015 is taken)
- [ ] `room_messages.group_id` → `study_groups`, nullable, cascade; a check that a message never has both a room and a group; an index on `(group_id, created_at DESC, id DESC)` where `group_id` is not null.
- [ ] `message_mentions`: `message_id`, `user_id` (both cascade), primary key `(message_id, user_id)`. The old unused column `mentions` is not touched.
- [ ] `reports.room_id` becomes nullable; new `group_id` → `study_groups`, cascade; exactly one of the two is set; one report per reporter, group and target.

**Group chat** (all members, nobody else: 404 `GROUP_NOT_FOUND`)
- [ ] `POST /api/groups/:groupId/messages { body, clientMessageId, mentionIds? }`: body 1 to 4000 characters after trim, `clientMessageId` is required. 201 with the message. The same `clientMessageId` again: 200 with the first message, nothing written or sent; all rules of 018b hold, including two at once, another place (`INVALID_INPUT`) and a deleted first message (`MESSAGE_NOT_FOUND`).
- [ ] The limit of 5 messages per 5 s per user is **shared** with the room chat: 429 `RATE_LIMITED`.
- [ ] After the commit, `group:message` goes to every connected socket of the people who are members at that moment, in a room or not, and to nobody else.
- [ ] `GET /api/groups/:groupId/messages?before=`: 50 per page, order and `hasMore` as in 018b. New members can read the whole history.
- [ ] `DELETE /api/groups/:groupId/messages/:messageId`: the sender, the owner or a moderator of the group, else 403 `NOT_YOUR_MESSAGE`. Members get `group:message:deleted`, which does not say who did it. Repeating it is 200 and sends nothing. Afterwards its text is in no response.
- [ ] Group messages are never in the knowledge feed, a snapshot, a room's history, a session summary or `answerCount`, and their ids do not work for reactions, answers, `message:delete` or as `before` in a room; the other way round too.
- [ ] After someone leaves, their messages stay with their name. After they delete their account, "Deleted user", as in rooms (026b). Deleting the group deletes its chat.

**Mentions, in both chats**
- [ ] `chat:send` and the group `POST` take `mentionIds?: UUID[]`, at most 10, no repeats.
- [ ] The server keeps an id only if all of this is true, and silently drops it otherwise: the body contains `@<their username>` (ignoring case); it is not the sender; they can read this place:

| Place | Can be mentioned |
|---|---|
| group chat | members of the group |
| room | active members of the room who are not banned, and members of the group the room belongs to |

- [ ] An ack or answer does not say that an id was dropped; `mentions` in the message shows who is left.
- [ ] Every message, wherever messages are sent, has `mentions: [{ userId, username }]` (`[]` without any), read in one batch. A deleted account disappears from it.
- [ ] Each kept mention writes the event `message.mentioned` (room of the message if any, user = the mentioned person, payload `{ messageId }`), in the transaction of the message. A repeat of the message writes none.
- [ ] Questions cannot mention anyone. A mention in an answer to an anonymous question tells nobody anything about the asker.

**Reports**
- [ ] `POST /api/reports` takes `groupId` instead of `roomId`, with `targetType` `message` or `user`. For members only. Everything else is as in 026: the copy of the text, one per target, `INVALID_TARGET` for oneself, the limit.
- [ ] `GET /api/groups/:groupId/reports`: the owner and the moderators, else 403 `NOT_MODERATOR`; same shape and rules as the room list. Reports about the caller are left out, and nobody ever learns the reporter.
- [ ] Admins read these reports through 055 like all others: `AdminReport.group` is filled and `room` is `null`. Hiding a group message sends `group:message:deleted`; restoring it sends nothing.

**Export and numbers**
- [ ] The export (026b) also has the caller's group messages, with the group's id. `messagesSent` and `messages_50` count them, because they are messages the user sent.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks. The room chat's events and answers change only by the field `mentions`.

## Design
- `discussion/messages.ts` holds the shared core (`send`, `page`, `remove`, with a `place`), taken out of `service.ts`. `socket.ts` calls it for rooms, `groupChat.ts` and `http.ts` for groups. The repository turns a place into its column in one function.
- Order inside `send`: known `clientMessageId` → return it; may write here (chat lock for rooms, membership for groups); insert with mentions and events in one transaction. The group's limiter is the same limiter object as the one in the pipeline.
- `rooms` exports `mentionable(roomId, userIds)`; `discussion` imports `groups` for members.
- Delivery to a group: `emitToUsers` (032) with the members read after the commit. So a removed person gets nothing from that moment on, and there is no group channel to leave.
- `reports.ts` in `rooms` gets a place too. `rooms` may import `groups`.

## Decisions (Opus's call, override if wrong)
- **One table for both.** A second one would need its own copy of the unique key, paging, deletion, names, export and account deletion. The name `room_messages` stays: renaming touches every query for no gain.
- **Sending is HTTP, not a socket event.** The socket pipeline is about the room a socket is in. A group has no such state, and a repeat with the same id is safe over HTTP.
- **`clientMessageId` is required here,** because there is no old client.
- **The client names the mentioned people by id,** picked from a list; usernames may contain spaces, so the server cannot cut them out of a text. It checks that the name is really in the text, so nobody can be pinged invisibly.
- **Dropped ids are silent.** A refusal would tell whether a stranger is a member.
- **No reactions, answers, edits, files or read marks in the group chat.** Nobody asked for them.
- **The last session is not stored as a message.** It is measured on request (033), and the UI puts it on top.
- **Known limits:** a person who was removed from the group cannot report its messages any more. A report about the owner is read by the moderators and by admins.
- **Admins do not read group chats.** They see every room, and of a group chat only what was reported (055).

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/discussion/**`, reports and `mentionable` in `backend/src/modules/rooms/**`, the place of a report in `backend/src/modules/admin/**`, `backend/src/modules/groups/index.ts` (only if an export is missing), `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{identity,sessions,progress}/**`, `frontend/**`, `docs/**`; notifications (035)

## Tests (written test-first by the area worker)
Worker commits `test(034)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/integration/http/group-chat.test.ts`: send, limits of length, repeat (later, in parallel, other body, other place, deleted); six messages split over a room and the group; paging over 120 messages with equal times; `before` from a room or another group; delete by sender, owner, moderator, member, twice; stranger and former member on every endpoint; a new member reads old messages; account deletion; group deletion; message ids of one place used in the other, both ways.
- `backend/tests/integration/socket/group-chat-live.test.ts`: received once by each member in two tabs, in a room, in none; not by a stranger, nor by a member removed just before; deletion; the room chat's own events are unchanged.
- `backend/tests/integration/socket/mentions.test.ts`: every row of the table and its opposite, in both places: stranger, banned, former member, group member who is not in the room, oneself; name missing in the text, other case, a username with a space; 10 and 11 ids; one event per kept mention, none on a repeat or when the insert fails; `mentions` in ack, `chat:new`, snapshot, join, history; same number of queries for 2 and 50 messages.
- `backend/tests/integration/http/group-reports.test.ts`: message and user; copy after deletion; repeat; own text; both or neither of `roomId` and `groupId`; list as owner, moderator, member, stranger; a report about the owner is missing for the owner and there for the moderator and an admin; one about a moderator the other way round; hide and restore by an admin; the reporter in no response.
- `backend/tests/integration/db/group-chat-migration.test.ts`: the checks reject a message with both places and a report with none or both; old rows are unchanged.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `message_mentions` belongs to `discussion`.
- Exact comparisons of messages gain `mentions: []`; the export test gains group messages.
- 024's anonymity test: the scene also has a mention of the member in the asker's answer; nothing else changes in it.
- `packages/contracts/tests/schemas.test.ts`: rows for the new bodies and `mentionIds`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Group chat" (three endpoints, two events), "Mentions", `mentions` in every message, `groupId` in `POST /api/reports`, `GET /api/groups/:groupId/reports`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: log message text, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- None.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_034`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_034 TEST_REDIS_URL=redis://127.0.0.1:6379/5 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_034?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/5 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Open issues / assumptions
- The list of queries on `room_messages`, one line each saying which place they are limited to

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
