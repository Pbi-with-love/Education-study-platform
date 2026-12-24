---
area: fe
depends_on: [038, 034]
parallel_with: [035, 036, 040]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 039: Group chat, and mentions in both chats (frontend)

## Goal
A group talks on its page before, between and after sessions, with the last session pinned on top (FR-37). In the group chat and in the room chat, people mention each other with `@` (FR-38, first part).

## Acceptance criteria

### Group chat
- [ ] The group page gets two tabs (`ui/tabs`), "Chat" and "About", with the tab in the URL (`?tab=about`). Chat is first. "About" holds room, streak and members of 038; at desktop width they stand beside the chat instead, without tabs.
- [ ] **Last session stands on top of the chat** and stays there while the messages scroll. It folds to one line ("Last session: 24 Dec, 52 min, 3 people") and opens with a button; at 375 px it starts folded. Without a session it is not there. It is the block of 038: measured numbers, no summary text.
- [ ] Messages show sender, picture, time and text, days are separated by a date. Deleted accounts read "Deleted user".
- [ ] Sending works as in the room (027b): the message is there at once with "Sending...", then normal, never twice; "Not sent" with the reason, "Retry" and "Delete". Retry uses the same `clientMessageId`. No answer in 10 s: "We could not confirm this message."
- [ ] Waiting and failed messages survive a visit to another page and end with the login. Nothing is sent again by itself, except by Retry.
- [ ] Older messages: button and scrolling as in 027b, with the same texts, "Go to newest", and the view stays where it was.
- [ ] `group:message` adds a message by `id`, `group:message:deleted` removes it, both also while other pages are open. After a reconnect (037) the loaded pages are read again, so the list is one unbroken stretch and nothing deleted comes back.
- [ ] Menu on a message: "Delete" for my own, for the owner and moderators of the group (038) on every one, asked first: "Delete this message for everyone?" "Report" on those of others. Nothing says who deleted.
- [ ] "Report" for a message or a member: the dialog of 029 with this text: "The owner and moderators of this group and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves."
- [ ] The owner and the moderators have "Reports" on the page, as in the room (029), with "Delete", and "Remove from group" where 038 allows it for that person. It goes at once with the role; `NOT_MODERATOR` as in 038.
- [ ] In the admin list of reports (056) a report from a group names the group instead of a room, without a link; "Look into the room" and "Close room" are not offered there.
- [ ] Empty: "No messages yet. This chat stays when a session ends." The "Invite" dialog of 038 gets the line "New members can read all earlier messages."
- [ ] A refusal has clear words: `RATE_LIMITED` "You are writing very fast. Wait a few seconds.", `GROUP_NOT_FOUND` as in 038.

### Mentions
- [ ] Typing `@` at the start or after a space opens a list of people, filtered by what follows, by display name and username. Arrow keys move, Enter or Tab picks, Escape closes and leaves the text. It is a combobox with a listbox for screen readers, fits at 375 px above the keyboard, and Enter sends the message only when the list is closed.
- [ ] A pick writes `@<username> ` into the text. Sending gives the ids of the people whose `@username` is still in the text, also when it was typed by hand, at most 10.
- [ ] Who is in the list: in a group all members; in a room the people in the list of participants, and in a group's room also its members, if I am one. Never myself, and no viewers. Nothing marks anyone as the asker of a question.
- [ ] Names in `mentions` are highlighted in the text, by weight and colour. A message that mentions me also has the text "Mentions you". Only names in `mentions` are highlighted, so an `@` that reached nobody looks like plain text.
- [ ] Mentions work in answers to questions too, not in questions.
- [ ] The text of a message is always shown as text; nothing in it can become HTML or a link by this change.

### Quality
- [ ] At 375 px nothing overflows; controls are at least 44 px high and work by keyboard; dialogs and menus give focus back; axe is clean in every state (loading, empty, filled, failed); reduced motion is respected. `architecture.test.ts` and lint pass unchanged.
- [ ] The message list is not a live region; one status text speaks, as in 027b.

## Design
```
features/chat/     what room and group share, taken out of features/room: MessageList, MessageText, ChatInput with MentionList,
                   ContentMenu, ReportDialog, useChatScroll, outbox and history rules (pure), mentions.ts, index.ts
features/groups/   GroupChat.tsx, useGroupChat.ts, PinnedSession
services/groupService.ts   messages, reports
```
- First commit: `feat(039): move shared chat parts`, with `git mv` and import changes only; all room tests stay green. `features/chat` imports no other feature; it gets data, texts and callbacks as props.
- `mentions.ts`, pure: `query(text, caret)`, `insert`, `idsIn(text, people)`, `parts(text, mentions)`. Usernames may contain spaces: longest name first, compared without case.
- **The group's messages live in TanStack Query** as an infinite query (`['groups', id, 'messages']`), because they are server data that does not end with a stay. Live events change the cached pages; a reconnect invalidates them, and Query then reads the loaded pages in order from the newest.
- The outbox of the groups is kept in one small provider in `features/groups`, by group id, above the pages. The pure rules are the shared ones.

## Decisions (Opus's call, override if wrong)
- **Shared parts move into `features/chat`** instead of being copied or imported from the room: both chats then behave the same, and neither feature depends on the other.
- **No unread count for the group chat.** The server keeps no read marks, and nobody asked. A mention is what calls someone (040).
- **No reactions, answers or edits here** (034).
- **`@` typed by hand counts** if it names someone from the list. Otherwise only people who know the menu could mention.

## Scope
- May edit: `frontend/src/features/{chat,groups}/**`, `frontend/src/features/room/**`, `frontend/src/features/admin/**` (the place of a report), `frontend/src/pages/Group.tsx`, `frontend/src/app/providers.tsx` (one provider), `frontend/src/services/groupService.ts`, `frontend/src/lib/errors.ts`, the tests below
- Must not touch: any `package.json` or lockfile, any baseline image, `frontend/src/app/{layout,router}.tsx`, `frontend/src/components/**` (if a move seems to need it, ask), `frontend/src/features/{live,settings}/**`, `frontend/e2e/helpers/mock-api.ts`, `frontend/tests/helpers/fetch-stub.ts` (040 runs beside this), `packages/**`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(039)` red first; tests are read-only after that commit. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/chat/mentions.test.ts`, table-driven: query at the start, after a space, inside a word, with a space in the name; insert in the middle; ids for a name inside a longer one, twice, other case, 11 names; parts with none, two, neighbours and text like `<b>`.
- `frontend/tests/chat/mention-input.test.tsx`: the list by keyboard and touch, Escape, Enter with open and closed list, roles for screen readers, focus stays in the field.
- `frontend/tests/groups/group-chat.test.tsx` (`<App/>`): every line of "Group chat", with live events on another page, a reconnect with a deleted and a missed message, a lost answer, retry with the same id, two equal messages; the pinned session filled, folded, absent; reports as member, moderator and owner; a moderator deletes a message of the owner, and loses the role with the list open.
- `frontend/tests/admin/group-reports.test.tsx`: a report from a group chat in the admin list, with its actions.
- `frontend/tests/room/room-mentions.test.tsx`: who is in the list in a public room, a group's room as member and as guest; viewers are not; payload of `chat:send`; in an answer; highlight; the anonymity test of 027 with mentions in the answers.
- `frontend/e2e/group-chat.spec.ts`: two people write, mention, delete, report, load older, by keyboard at 1440 px and by touch at 375 px; axe and overflow with the list open.

**Allowed edits to existing tests, all in `test(039)`**
- `tests/helpers/{fixtures,fake-socket}.ts`, `e2e/helpers/fake-socket-io.ts`: `mentions: []` in messages, group events. New endpoints go into new files `tests/helpers/group-chat.ts` and `e2e/helpers/group-chat.ts`.
- Import paths of the moved parts. Exact `chat:send` payloads change only when there is a mention.
- Tests of 038: where room, streak and members now stand.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`
- Never: put message text into HTML by hand, hint at who asked an anonymous question, say who deleted something; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- None.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 034, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/group-chat.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/039/`. Browsers A (owner), B, C in one group; C is not in the room.
1. A and B write -> in both at once, once each. C opens the page later -> all of it. Save `group-chat.png`.
2. A types `@`, picks B by keyboard, sends -> highlighted in all three, "Mentions you" for B. Save `mention-list.png`, `mention.png`.
3. A types `@` and the name of a stranger -> plain text, no highlight.
4. B goes offline, sends, comes back, Retry -> once in A and B.
5. In the group's room, A mentions C, who is not there -> highlighted; a guest there does not see C in the list.
6. After a session with A and B, C sees it pinned above the chat, equal to B's summary. Save `pinned.png`.
7. Insert 120 messages with SQL -> C scrolls back to the start, each once, the view does not jump.
8. B reports a message of C, A deletes it from "Reports" -> gone for all, no word about who. A makes B a moderator -> B has "Reports" and "Delete" on every message; a report about B is not in B's list, but in A's.
9. A removes B -> A writes; B's browser receives nothing (WebSocket frames).
10. Flows 1, 2 and 6 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
