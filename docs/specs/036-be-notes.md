---
area: be
depends_on: [035]
parallel_with: [037, 038, 039, 040]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 036: Notes from good messages (backend)

## Goal
People pin a message or an answer that made something click, and keep it as a note with the contributor's name. It stays private or in the group, and becomes public only if the contributor agrees, who can take that back at any time (FR-35).

## Words used here
- **Note:** one pinned message of one user. It points to the message and holds no copy of the text.
- **Pinner:** who made the note. **Contributor:** who wrote the message.
- **Public:** readable by everyone who is signed in to Nexus.

## Two rules above the rest
1. **The asker of an anonymous question is never named, and nothing hints at them.** A note can show the question an answer belongs to, but never who asked, **for named questions too**. That there is no name then says nothing.
2. **The contributor decides about public.** Without their agreement at this moment, no one but the pinner (and the group, if shared) can read the note.

## Acceptance criteria

**Migration `backend/migrations/0017_notes.sql`** (the next free number if 0017 is taken)
- [ ] `notes`: `id` UUID key; `owner_user_id` → users, cascade; `message_id` → `room_messages`, cascade; `is_shared` BOOLEAN default false; `public_status` VARCHAR(10) default `none`, one of `none`, `asked`, `agreed`, `declined`; `public_at`; `created_at`. All NOT NULL but `public_at`. Unique `(owner_user_id, message_id)`; index on `(message_id)`, and on `(public_at DESC, id DESC)` where the status is `agreed`.
- [ ] `notifications.note_id` → `notes`, nullable, cascade.

**Pin**
- [ ] `POST /api/notes { messageId, share? }`. The message must be a live `text` message that I can read now: in a room by the silent entry policy (025, without an admin's pass of 055b), in a group as a member. Otherwise, for whatever reason, 404 `MESSAGE_NOT_FOUND`. Questions cannot be pinned.
- [ ] `share` is `private` (default) or `group`. `group` needs a message from a group's chat or a room that belongs to a group, and me as a member of that group; else 400.
- [ ] Pinning the same message again is 200 with the existing note, unchanged. The contributor is not told about a pin.
- [ ] `PATCH /api/notes/:noteId { share }` and `DELETE /api/notes/:noteId`: the pinner only. For everyone else a note they cannot see is 404 `NOTE_NOT_FOUND`.

**Read**
- [ ] `GET /api/notes?before=`: my notes, newest first, 20 per page.
- [ ] `GET /api/groups/:groupId/notes?before=`: notes shared with this group whose pinner is a member **now**. Members only.
- [ ] `GET /api/notes/public?before=`: public notes, last agreed first, 20 per page.
- [ ] A note shows the text as it is, when it was written, the contributor (name and picture, or "Deleted user"), the pinner and, for an answer, the question's text. **The public form leaves out the question, the room and the group:** the asker and the place agreed to nothing.
- [ ] The question's text is there only while the question is not deleted.
- [ ] `publicStatus` is `none` for everyone but the pinner, so a group does not see who refused.

**Public**
- [ ] `PATCH /api/notes/:noteId { public: true }` by the pinner: `none` becomes `asked`, and the event `note.public_asked` (user = the contributor, payload `{ noteId }`) is written in the same transaction. If the pinner is the contributor, it becomes `agreed` at once, without an event.
- [ ] From `asked` or `agreed`, `true` changes nothing. From `declined`, or if the contributor's account is deleted, it is 409 `INVALID_STATE`.
- [ ] `{ public: false }` by the pinner sets `none` from `asked` or `agreed`; `declined` stays.
- [ ] `PUT /api/notes/:noteId/consent { agree }`: the contributor only, for a note whose status is not `none`. `true` makes it `agreed`, `false` makes it `declined`, at any time and as often as they like. Someone else, or status `none`: 404 `NOTE_NOT_FOUND`.
- [ ] `GET /api/notes/about-me`: notes from my messages with status `asked`, `agreed` or `declined`: text, date, pinner, status. Private pins are not listed.
- [ ] At most 20 requests to make a note public per pinner in 24 hours, then 429 `RATE_LIMITED`.

**When things go away**

| What happens | The note |
|---|---|
| the message is deleted, by anyone | is gone from every list at once, for the pinner too |
| the contributor's account is deleted | stays for pinner and group as "Deleted user"; is no longer public, and cannot become so |
| the pinner's account is deleted | is deleted, also the public one |
| the pinner leaves the group | is no longer in the group; the pinner keeps it, if it came from the group too |
| the group is deleted | a note from its chat goes with the chat; one from its room stays private |
| the room closes, or the pinner is kicked or banned | stays |
| the question is deleted | loses the question's text |

**Notification**
- [ ] A sixth type `note_public_asked` (035): to the contributor, `actor` = the pinner, `noteId` set, `room` and `group` null. On by default and switchable. Once per note; asking again after taking the request back sends no second one.

**Reports**
- [ ] `POST /api/reports { noteId, reason }` (instead of `roomId` or `groupId`) works for anyone who can see the note as public. It is stored as a report about the message in its room or group, with everything 026 and 034 say. A note that is not public: 404 `NOTE_NOT_FOUND`. If the room's staff, or the owner or a moderator of the group, deletes the message, or an admin hides it (055), the note is gone; it is back if the admin restores the message. Admins read these reports like all others.

**Export**
- [ ] The export gains the caller's notes: dates, sharing and status; the text only if they wrote it themselves.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks. That includes 040, if it is merged, which shows an unknown type in a neutral way until 041.

## Design
- **`discussion` owns `notes`** (`notes.ts`, `createNoteService`, rules in `policy.ts`), next to messages and questions.
- **Visibility is one SQL condition,** used by all lists and commands: the message is live; for public also `public_status = 'agreed'` and the message still has a sender. So most rows of the last table need no code: the foreign keys and this condition do it. Only two things need a look at the group: membership of the reader and of the pinner, both from `groups`.
- One function builds the note for its readers, one the public form. The query for the question selects its text only, never `author_user_id`.
- The place of a message comes from the message; a room's group from `rooms.groupIdOf` (033).
- `rooms`' reports get the place and the text of a public note through the port they already have (`reportedContent`), with the target type `note`; the stored target is the message.
- `/api/notes` is mounted with one `authenticate` in `main/app.ts`. `about-me` and `public` come before `/:noteId`.
- The limit uses the sliding-window helper of 015.

## Decisions (Opus's call, override if wrong)
- **In `discussion`, not a new module.** A note is a view on a message: text, sender, deletion and the anonymity rule all live there. A module of its own would need every one of them exported, the asker's protection too.
- **A pointer, not a copy.** Whoever deletes their words takes them back everywhere. The pinner loses the note then; the UI says so before pinning.
- **Private is the default,** and the group is a choice only for words said in that group. Everyone who can read a shared note could have read the message.
- **The contributor is not told about private and group pins.** It is a bookmark on something they said to these people anyway.
- **Agreement is per note, not per message:** they agree to one pinner's request, and can answer another differently.
- **"No" stays.** The pinner cannot ask again for this note, only the contributor can change their mind. Known limit: deleting the note and pinning again allows a new question; the daily limit and the switch for this type keep that small.
- **The public form has no question text.** The person who asked did not agree, and asking an anonymous person for agreement would be one more thing that could give them away.
- **No own title or comment on a note.** Nobody asked.
- **Notes in public lists are for signed-in users.** There is no page for visitors.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{discussion,notifications}/**`, reports in `backend/src/modules/rooms/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{identity,groups,sessions,progress}/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(036)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/note-policy.test.ts`: every status with every command, by pinner, contributor, both in one, a stranger.
- `backend/tests/integration/http/notes.test.ts`: pin from a public room, a private one, a group room and a group chat; as member, viewer, stranger, banned; deleted, hidden and foreign messages, all 404 alike; an admin with a pass for a private room cannot pin from it; twice; share where it is allowed and where not; lists and paging with equal times; every row of "When things go away"; export.
- `backend/tests/integration/http/note-consent.test.ts`: ask, agree, take back, agree again; decline and ask again; the pinner takes it back; own message; deleted contributor; a third person tries everything; the public list after each step; the limit; `about-me` never shows a private pin; the notification, once, and switched off.
- `backend/tests/integration/http/note-anonymity.test.ts`: an answer to an anonymous question is pinned by the asker, by the answerer, by a third person, shared and public. No response to anyone but the asker's own export holds the asker's id, username, name or picture in connection with the question; with asker and another person swapped, all responses to the others are equal (method of 024); a named question looks the same; the public form has no question.
- `backend/tests/integration/http/note-reports.test.ts`: a stranger reports a public note from a private room: staff sees the text, the stranger learns nothing about the room; not public; own text; from a group chat; after the message was deleted; an admin sees the report, hides the message and restores it.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `notes` belongs to `discussion`.
- 035's tests: exact settings gain the sixth type, exact notifications gain `noteId: null`.
- The export test gains notes; `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Notes" with shapes and endpoints, `NOTE_NOT_FOUND`, `note_public_asked` and `noteId`, `noteId` in `POST /api/reports`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any place that would read the author of a question
- Never: send or log who asked a question, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should a contributor be able to see that someone pinned their message privately? Default: no.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_036`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_036 TEST_REDIS_URL=redis://127.0.0.1:6379/7 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_036?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/7 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Open issues / assumptions
- The one condition that decides whether a note is visible, and where it is used

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
