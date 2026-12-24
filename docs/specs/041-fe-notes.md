---
area: fe
depends_on: [039, 040, 036]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 041: Notes from good messages (frontend)

## Goal
When something clicks, people pin the message or answer and find it again under "Notes", with the name of the person who said it. Nothing becomes public without that person's yes, which they can take back (FR-35).

## The anonymity rule
A note can show the question an answer belongs to. It never shows, hints or explains who asked: no "Anonymous", no icon, no empty name, no "asked by you", and the same for named questions. The question is just a line of text: "Answer to: <text>".

## Acceptance criteria

### Pin
- [ ] The menu of every text message and answer, in room chat, under a question and in group chat, has "Pin as note", also for my own, also for viewers. A message with "Sending..." or "Not sent" does not have it, and nothing has it during an admin's logged visit (056), where the server refuses it.
- [ ] It opens a small dialog with the text, the contributor's name and "Who can see it": "Only me" (preselected) and, if the message is from a group's chat or room and I am a member, "My group <name>". Below: "If the message is deleted, this note goes too."
- [ ] After saving: "Pinned." with "Open notes". Pinned before: "You already pinned this." with the same link. `MESSAGE_NOT_FOUND`: "This message has been deleted."
- [ ] Nobody else sees that I pinned something, except the group if I share it.

### Notes page (`/notes`)
- [ ] Reached from the Sidebar ("Notes") and, on mobile, from Profile, as Settings is. Three tabs, in the URL (`?tab=`): "My notes", "About me", "Public".
- [ ] **A note** shows the text, "<contributor> said this on <date>", where it is from if it has a group, and "Answer to: <question>" if there is one. A deleted account reads "Deleted user". Long text folds with "Show more".
- [ ] **My notes:** newest first, "Load more". Menu: "Share with <group>" or "Only for me", "Make public" or "Stop showing publicly", "Delete note". Delete asks first.
- [ ] The state is text on the note: nothing for `none`; `asked` "Waiting for <contributor> to agree"; `agreed` "Public"; `declined` "<contributor> does not want this to be public."
- [ ] "Make public" explains first. For another person's words: "<contributor> is asked first. Until they agree, nobody else sees it. They can take it back at any time." For my own: "Everyone who is signed in to Nexus can read this, with your name."
- [ ] It is not offered for `declined` or a deleted contributor. `INVALID_STATE` and `RATE_LIMITED` ("You asked many people today. Try again tomorrow.") have their text at the note.
- [ ] **About me:** my words that someone wants to make public, each with who asks and the state. `asked`: "Agree" and "No". `agreed`: "Take back". `declined`: "Agree after all". Agree opens a dialog with the full text: "Everyone who is signed in to Nexus will be able to read these words with your name. Check that they name nobody else. You can take this back at any time."
- [ ] **Public:** notes with text, contributor, "Pinned by <name>" and date, and "Report" in the menu (dialog of 029): "The people who run the place where this was written and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves." My own words have "Take back" instead.
- [ ] Empty states: "No notes yet. Pin a message in a room or a group chat when something clicks." / "Nobody asked to make your words public." / "No public notes yet."

### Group
- [ ] The group page gets a third tab, "Notes" (`?tab=notes`; beside "About" at desktop width as fits), with the notes its members shared, and who pinned each. Empty: "No shared notes yet. Pin a message from this chat and share it with the group."

### Notification (035, 036)
- [ ] `note_public_asked`: "<name> asks to make your words public.", leads to `/notes?tab=about-me`, has a toast and a switch "Someone asks to make my words public" in Settings.

### Fresh data
- [ ] A change shows after the server's answer. `message:deleted` and `group:message:deleted` also load the note lists again, so the note goes. Opening the page or a tab loads it again, so a note taken back elsewhere goes.
- [ ] `NOTE_NOT_FOUND` after a click: "This note is no longer there.", and the list loads again.

### Quality
- [ ] At 375 px nothing overflows; controls are at least 44 px high and work by keyboard; dialogs and menus give focus back; axe is clean in every state (loading, empty, filled, failed); reduced motion is respected. `architecture.test.ts` and lint pass unchanged.

## Design
```
features/notes/   PinDialog, NoteCard, NoteMenu, MyNotes, AboutMe, PublicNotes, GroupNotes, rules.ts (noteActions, statusText), index.ts
pages/Notes.tsx, services/noteService.ts (calls and query options)
```
- `ContentMenu` of `features/chat` gets one optional callback, `onPin(message)`. The room and the group chat pass it and open `PinDialog` from `features/notes`; `features/chat` learns nothing about notes.
- The group of a room is `groupId` in the room state (from `RoomSnapshot`, 033); its name comes from `['groups']`.
- Keys: `['notes', 'mine' | 'about-me' | 'public']`, `['groups', id, 'notes']`. A note does not carry its message id, so a deletion event invalidates these lists instead of picking one out.
- One `NoteCard` for all lists. It has no prop for an asker, so no later change can fill one in by accident.

## Decisions (Opus's call, override if wrong)
- **"Only me" is preselected everywhere,** also in a group's chat. Sharing should be a choice.
- **"Notes" is in the Sidebar but not in the mobile bar,** which has five entries already.
- **The refusal is told in one plain sentence, only to the pinner.** No reason is asked for or shown.
- **No search, folders, comments, likes or export as a document.** Nobody asked.
- **The knowledge feed stays as it is.** It lists reacted messages of public rooms and has nothing to do with notes.

## Scope
- May edit: `frontend/src/features/notes/**` (new), `frontend/src/pages/{Notes,Group,Profile}.tsx` (`Notes` new; Profile only the link), `frontend/src/services/noteService.ts` (new), `frontend/src/app/**`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/components/ui/**` (missing variants only), `frontend/src/features/{chat,groups,room}/**` (the menu entry, the tab, invalidating), `frontend/src/features/notifications/**` (the new type), `frontend/src/lib/errors.ts`, `frontend/src/types/ui.ts`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, other features and pages

## Tests (written test-first by the area worker)
Worker commits `test(041)` red first; tests are read-only after that commit, except the baselines below. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/notes/rules.test.ts`: actions and texts for every status, own words, deleted contributor, with and without a group.
- `frontend/tests/notes/pin.test.tsx`: from room chat, answer and group chat; choice only where a group is; "Only me" preselected; pending and failed messages; twice; deleted meanwhile; as a viewer; not in a logged visit.
- `frontend/tests/notes/notes-page.test.tsx` (`<App/>`): the three tabs, each filled, empty, failing, more pages; every action with its text, refusal and double click; public, take back, agree after all; report with its text; F5 keeps the tab.
- `frontend/tests/notes/note-anonymity.test.tsx`: the note of an answer to an anonymous and to a named question, equal otherwise: the HTML is identical, for the pinner, the group and, without the question, the public. The page of the asker who pins has no "asked by you".
- `frontend/tests/notes/group-notes.test.tsx`: shared notes, empty, after leaving the group; a deletion event removes a note.
- `frontend/e2e/notes.spec.ts`: pin, share, ask, agree, take back, by keyboard at 1440 px and at 375 px; axe and overflow on tabs, dialogs, menus.

**Allowed edits to existing tests, all in `test(041)`**
- Helpers and fixtures: note endpoints, the sixth notification type.
- One more entry in the Sidebar and in message menus; a viewer now has a message menu with one entry besides "Report"; the group page has three tabs; the settings have six switches.
- Baselines that may be regenerated in the `feat(041)` commit: `03` to `10` in `flows.spec.ts-snapshots/` and all in `ui-look.spec.ts-snapshots/`, for the new Sidebar entry only. Attach before and after.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`
- Never: show, hint at or explain who asked a question; show a note as public before the server says `agreed`; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- None.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 036, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/notes.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/041/`. Browsers A, B, C: A and B in one group, C a stranger to it; all three in a public room, phase DISCUSSION.
1. B asks anonymously, C answers, B accepts. A pins the answer -> "Only me", no group choice. A's note: C's name, "Answer to: ...", nothing about B. Save `pin.png`, `my-note.png`. Search the answers of `/api/notes` for B's id and username -> none.
2. A makes it public -> "Waiting for C"; the "Public" tab of B does not have it. C's bell says 1 -> "About me" -> Agree. Save `consent.png`. Now B sees it under "Public", with C's name and without the question. Save `public.png`.
3. C takes it back -> gone for B after a reload; A reads that C does not want this. "Make public" is no longer there.
4. In the group chat A pins B's message and shares it -> B sees it in the group's "Notes", C cannot open the group. Save `group-notes.png`.
5. B deletes the message -> the note is gone for A and B.
6. A pins their own message and makes it public -> public at once. C reports it -> the room's host finds the report.
7. C deletes the account -> A's note from flow 1 says "Deleted user", and cannot be made public.
8. A leaves the group -> A's shared notes are gone from the group and still in "My notes".
9. Flows 1, 2 and 4 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Screenshot paths; before and after of regenerated baselines, if any
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
