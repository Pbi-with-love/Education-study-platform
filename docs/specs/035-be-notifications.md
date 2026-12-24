---
area: be
depends_on: [034]
parallel_with: [027b, 028, 029, 030, 031, 037, 038, 039]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/019-events-and-progress.md]
---

# Spec 035: Notifications (backend)

## Goal
People learn inside the app when something concerns them: stored, read or unread, live on their own sockets, and switched on or off per type (FR-38). No email and no push, because no provider exists. Review reminders wait for the AI specs.

## The five types

| Type | From event | To | `actor` | Place |
|---|---|---|---|---|
| `mention` | `message.mentioned` | the mentioned person | the sender | room or group |
| `question_answered` | `question.answered` (new) | the asker | the person who answered | room |
| `answer_accepted` | `answer.accepted` | the person who answered | **always `null`** | room |
| `group_session_started` | `session.started` (new) | members of the group, except the starter and whoever is visibly in that room now | the starter | group and room |
| `group_invited` | `group.invited` | the invited person | who invited | group |

## The anonymity rule (024) for notifications
- `question_answered` goes to the asker's own sockets and to their own list, and nowhere else. Nobody else gets any event, count or changed answer because of it. The person who answered learns nothing: not that a notification was sent, not that the asker saw it.
- `answer_accepted` never says who accepted, for named questions too. If only named ones said it, its absence would say something.
- An answer by the asker to their own question makes no event and no notification, and nobody can see that it did not.
- No log line written by our code names the person who gets a `question_answered`.

## Acceptance criteria

**Migration `backend/migrations/0016_notifications.sql`** (the next free number if 0016 is taken)
- [ ] `notifications`: `id` UUID key; `user_id` NOT NULL, cascade; `type` VARCHAR(40) NOT NULL; `actor_user_id`, set null; `room_id`, `group_id`, `message_id`, `question_id`, all nullable, cascade; `source_key` VARCHAR(120) NOT NULL; `created_at` NOT NULL; `read_at`. Unique `(user_id, source_key)`; indexes on `(user_id, created_at DESC, id DESC)` and, for unread ones, on `(user_id)`.
- [ ] No text of a message, question or answer is stored in it.

**New events**, in the transaction of the change
- [ ] `session.started` (room, session, user = the starter; no payload), written by the one function that opens a session.
- [ ] `question.answered` (room, session, user = the asker; payload `{ questionId, messageId }`), when a new answer is saved. Not for the asker's own answer, and not on a repeat of the message.

**Making them**
- [ ] Each type has one handler. It makes at most one notification per person and source: handling an event again, or accepting the same answer twice, adds nothing.
- [ ] A type that the person has switched off is not stored and not sent. Switching it on later brings nothing back.
- [ ] `group_session_started`: only for rooms with a group, and at most one per person and group in 60 minutes, so a dropped session does not call everybody again.
- [ ] A new row is sent as `notification:new { notification, unread }` to all of that person's connected sockets, about 1 s after the event, and to nobody else. `unread` is their number of unread ones, the new one included.
- [ ] A failing handler changes nothing else: message, answer, accept, join and invitation are already saved.

**Reading**
- [ ] `GET /api/notifications?before=`: my own, newest first, 20 per page, with `hasMore` and `unread`. `before` is one of my notifications, else 400.
- [ ] `POST /api/notifications/read { ids }` (1 to 100) or `{ all: true }`. Foreign and unknown ids are ignored. `all` covers what existed when the request arrived. If anything changed, all my sockets get `notification:read { unread }`.
- [ ] Names, titles and pictures are read when asked for, in batches; the number of queries does not grow with the page.
- [ ] `room` is `null` if I can no longer enter it as a member (kicked, banned, left the group), `group` is `null` if I am neither a member nor invited. So a later name of a private place never reaches someone who is out. A closed room is still named.
- [ ] A deleted actor is `null`.

**Settings**
- [ ] `GET` and `PUT /api/notifications/settings`: one boolean per type, all on by default. `PUT` takes any part of them; an unknown type is 400. They are stored in `user_settings.notification_preferences`, which exists, and work for a user without a row there.

**Account (026b)**
- [ ] Deleting an account deletes its notifications; those it caused stay without an actor. The export gains `notifications`: type, date, read date and the settings.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- **New module `notifications`, last in the order.** It imports `identity`, `groups`, `rooms`, `sessions` and `discussion` for reads and must not import `progress`. Nobody imports it but `main`. Files `http.ts`, `service.ts`, `handlers.ts`, `policy.ts` (which types exist, their defaults), `repository.ts`, `index.ts`.
- `main/container.ts` gives `processEvents` the handlers of `progress` and of `notifications`. No event type has a handler in both today. If the container finds one that has, it must call both; one plain merge function with that rule.
- Insert with `ON CONFLICT (user_id, source_key) DO NOTHING RETURNING`, for all receivers in one statement; send only for the rows that came back. Source keys: `mention:<message>`, `answered:<message>`, `accepted:<message>`, `session:<session>`, `invited:<group>:<event id>`.
- Sending uses `emitToUsers` (032) from inside the handler, as `achievement:unlocked` does.
- `identity` exports `notificationSettings(userIds)` and `saveNotificationSettings(userId, partial)`; it does not know the types.
- `rooms` exports `placesFor(userId, roomIds)` (`{ id, slug, title }`, only rooms where the user is host, active member or member of its group); `groups` exports the same for groups; `sessions` exports who is visibly in a room now, if it does not yet.
- The sender of a mention comes from a narrow `discussion` export, `messageSender(messageId)`, so no event payload holds a second person's id (026b deletes events by their user). The inviter comes from `groups`; if the invitation is already gone, nothing is made.

## Decisions (Opus's call, override if wrong)
- **A module of its own.** It reacts to three modules, has its own table, endpoints and reason to change. Inside `progress` it would mix study numbers with messages between people; at the end of the order it needs no port.
- **No text in a notification.** It says who and where; the text is one click away. So a deleted message is really gone, and someone who was removed cannot read on.
- **Turned off means not stored.** "Hidden but counted" would need a second meaning of unread.
- **Everything is stored even if the person is in that room.** Their chat may be folded (Focus Mode). The client marks as read what it shows on screen.
- **No notification for every group message.** That is not in the list, and in an active group people would switch everything off.
- **One per answer, not per question.** Collapsing them needs a counter nobody asked for.
- **A live notification can rarely come twice** (same rule as 019b); the client ignores a known `id`, and after a server stop the list is right.
- **No notification for a new role** in a group or for an admin's action. Nobody asked.
- **No clean-up of old ones.** Mark it `shortcut: rows are kept forever, delete read ones after some months when the table gets big`.
- **Settings live in the existing column,** instead of a new table.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/notifications/**` (new), only the exports and the two events named above in `backend/src/modules/{identity,groups,rooms,sessions,discussion}/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/progress/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(035)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/integration/socket/notifications.test.ts`: each type end to end: receiver in two tabs, in the room, elsewhere, offline; who gets nothing; the same event handled again; accepting back and forth; several mentioned people; each type switched off, and on again; the 60 minutes; the starter and people already inside; a room without a group; a failing handler (temporary trigger).
- `backend/tests/integration/socket/notification-anonymity.test.ts`, with the scan and swap methods of 024:
  1. The asker asks anonymously, the member answers, the asker accepts. Nothing that host, member and viewer receive, in events or in any of their own endpoints, holds anything of the asker. The member's `answer_accepted` has `actor: null`.
  2. The same scene accepted by the controller: the member's notification is equal, apart from ids and times.
  3. The same scene for a named question: again equal.
  4. With asker and another person swapped, everything the others receive is equal.
  5. The asker answers their own question: nobody gets anything, and the others see what they would see for any answer.
  6. The captured log lines of the scene do not hold the asker's id in connection with it.
- `backend/tests/integration/http/notifications.test.ts`: paging over 45 with equal times; foreign `before`; read by id, foreign ids, all, twice; `notification:read` in the other tab; settings, partial, unknown, no row; places after a kick, a ban, leaving the group, a rename afterwards, a closed room; deleted actor; deleted message; deleted account and the scan of all columns; export; 401; same number of queries for 2 and 20.
- `backend/tests/unit/merge-handlers.test.ts`: one type in both maps runs both, in order.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `notifications` last in `order`, its table, and one new check with a planted example: only `main` imports `progress`, `admin` or `notifications`.
- 019's list of events per action gains `session.started`; 024's lists of domain events gain `question.answered`; 024's check "nobody gets an event because of the question" becomes "nobody but the asker and the person who answered, and they only `notification:new`".
- Full lists of socket events may add `notification:new`. The export test gains `notifications`.
- `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Notifications" with its shape, four endpoints and two events; the key `notifications` in the export.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further way in which someone could learn who asked an anonymous question
- Never: log who gets a notification about a question, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should a mention reach someone who switched mentions off, if the group's owner writes it? Default: no exceptions.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_035`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_035 TEST_REDIS_URL=redis://127.0.0.1:6379/6 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_035?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/6 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Open issues / assumptions
- One example of each notification as JSON, from the tests

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
