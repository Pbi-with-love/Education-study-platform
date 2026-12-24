---
area: fe
depends_on: [038, 035]
parallel_with: [036, 039]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 040: Notifications (frontend)

## Goal
The bell in the Topbar works: it shows how many things concern me, opens a list, and leads to the place. New ones arrive live, and each type can be switched off (FR-38).

## The privacy rule
A `question_answered` tells that I am the asker, also of an anonymous question. Other people may see my screen, for example while I share it. So:
- It never makes a toast, a sound, a page title or a status text. Only the number on the bell goes up, as for every other type.
- Its text appears only in the list, which I open myself.
- An `answer_accepted` names nobody and says nothing about it: "Your answer was accepted." No "by someone", no "by an anonymous person".
- Notifications are never written to storage, the URL or the console.

## Acceptance criteria

### Bell
- [ ] The bell shows the number of unread ones, "99+" above 99, and nothing at 0. Its name is "Notifications" or "Notifications, 3 unread". While the number is unknown or could not be loaded, no number shows.
- [ ] The number comes from the server: `unread` of the list, `notification:new` and `notification:read`. Two tabs show the same.

### List
- [ ] The bell opens a panel (`ui/sheet`) on the right, on every page and in a room, without leaving it; full width at 375 px. Escape and "Close" close it, and focus returns to the bell.
- [ ] Each entry has an icon by type, a text and the time ("5 min ago", with the full date as `title`). It is one link or button for the whole row.

| Type | Text | Leads to |
|---|---|---|
| `mention` | "<name> mentioned you in <room or group>." | `/rooms/:slug` or `/groups/:id` |
| `question_answered` | "<name> answered your question in <room>." | `/rooms/:slug` |
| `answer_accepted` | "Your answer was accepted in <room>." | `/rooms/:slug` |
| `group_session_started` | "<name> started studying in <group>." | `/rooms/:slug` |
| `group_invited` | "<name> invited you to <group>." | `/groups` |

- [ ] `actor: null` reads "Deleted user" (not for `answer_accepted`). Without room and group the text says "in a place you can no longer open" and leads nowhere. An unknown type shows "Something new for you." and leads nowhere, so an older page survives a newer server.
- [ ] **Opening the list marks what it shows as read.** Entries that were unread keep the word "New" until the panel closes. More pages by "Load more"; they are marked when shown. An entry that arrives while the panel is open goes on top and is marked too.
- [ ] "Mark all as read" is there while something is unread beyond what is loaded.
- [ ] Empty: "Nothing yet. You see it here when someone mentions you, answers you or invites you." Failure: "Could not load this. Try again."
- [ ] A row leads through the normal pages: a room opens its preview unless I am in it, and nothing joins by itself.

### Live
- [ ] `notification:new` puts the entry into the list by `id`, without a request, and sets the number. A known `id` changes nothing. After a reconnect (037) the list is loaded again.
- [ ] A toast shows the same text, with "Open", for 6 seconds, for all types but `question_answered`. It goes through `useNotice` (037), so Focus Mode holds it back.
- [ ] No toast if I am on the page it leads to and the tab is visible, or while the panel is open.
- [ ] After a reload or a login, old ones make no toast.

### Settings
- [ ] The page `/settings` (030) gets a section "Notifications" with one switch per type:

| Type | Label |
|---|---|
| `mention` | Someone mentions me |
| `question_answered` | Someone answers my question |
| `answer_accepted` | My answer is accepted |
| `group_session_started` | A group of mine starts studying |
| `group_invited` | Someone invites me to a group |

- [ ] The text above says: "Switched off means you do not get them at all, also not in the list. Nexus sends no email." A switch is busy until the answer and shows the server's value; a refusal puts it back with a reason.
- [ ] The panel has a link to this section.

### Quality
- [ ] At 375 px nothing overflows; controls are at least 44 px high and work by keyboard; dialogs and menus give focus back; axe is clean in every state (loading, empty, filled, failed); reduced motion is respected. `architecture.test.ts` and lint pass unchanged.
- [ ] A new notification is announced politely once, by the toast; the number on the bell is no live region.

## Design
```
features/notifications/  NotificationBell (number, panel), NotificationList, NotificationRow, NotificationSettings,
                         texts.ts (type -> text, link, icon, toast yes or no), useNotifications.ts, index.ts
services/notificationService.ts   calls and query options
```
- `Topbar` is in `components/` and may not import features: the shell passes the bell in as a slot, in place of today's button.
- Key `['notifications']`, an infinite query; `unread` lives in its first page. `['notifications','settings']` for the switches.
- `texts.ts` is one `Partial` table over `NotificationType` with the unknown case as fallback, and the settings list its own five types. It must not be forced to be complete: 036 adds a sixth type to the contracts while or after this spec runs, and may not break the build (as in 029).

## Decisions (Opus's call, override if wrong)
- **Seen in the list means read.** A click for each entry would be work for nothing.
- **A panel, not a page:** people look at it in the middle of a session and must not leave the room.
- **No toast for an answered question,** for named questions too: a rule with an exception for anonymous ones would show which kind it was.
- **No browser notifications, sound or number in the tab title.** Nobody asked, and they cannot be held back by Focus Mode.
- **No entry is deleted by hand.** The server has no such command.

## Scope
- May edit: `frontend/src/features/notifications/**` (new), `frontend/src/services/notificationService.ts` (new), `frontend/src/components/layout/Topbar.tsx`, `frontend/src/components/ui/sheet.tsx` (copy it again as 021 describes if it is gone), `frontend/src/app/layout.tsx`, `frontend/src/pages/Settings.tsx`, `frontend/src/features/settings/**`, the tests below
- Must not touch: any `package.json` or lockfile, any baseline image, `frontend/src/features/{chat,groups,room}/**`, `frontend/src/app/providers.tsx`, `frontend/src/lib/errors.ts`, `frontend/tests/helpers/{fixtures,fake-socket}.ts`, `frontend/e2e/helpers/fake-socket-io.ts` (039 runs beside this), `packages/**`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(040)` red first; tests are read-only after that commit. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/notifications/texts.test.ts`: every type with room, group, neither, no actor, unknown type; `answer_accepted` never uses an actor, even if one is sent; toast yes or no.
- `frontend/tests/notifications/bell.test.tsx` (`<App/>`): 0, 3, 100, unknown, failed; open, read, "New", load more, live while open and closed, known `id`, two tabs through `notification:read`; reconnect; empty; each link; focus.
- `frontend/tests/notifications/toasts.test.tsx`: each type; on its page, in another tab state, in focus; nothing after a reload; for `question_answered` the whole page's HTML before opening the panel is the same as for any other type that shows no text, apart from the number.
- `frontend/tests/notifications/settings.test.tsx`: load, switch, refusal, double click.
- `frontend/e2e/notifications.spec.ts`: a live mention, the panel, the way to the place, the settings, by keyboard at 1440 px and at 375 px, in a room too; axe and overflow with the panel open.

**Allowed edits to existing tests, all in `test(040)`**
- `tests/helpers/fetch-stub.ts`, `e2e/helpers/mock-api.ts`: the notification endpoints, empty and with 0 unread by default. Live events go into new files `tests/helpers/notifications.ts` and `e2e/helpers/notifications.ts`.
- Tests that count all requests after login gain one.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`
- Never: show anything about an answered question before I open the list; name or hint at who accepted an answer; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- None.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 035, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/notifications.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/040/`. Browsers A (owner), B, C in one group, and a public room. Mentions and invitations can be made over HTTP if 039 is not merged yet.
1. A invites D by username -> within 2 s D's bell says 1 and a toast shows; the list leads to `/groups` with the invitation. Save `invited.png`.
2. A mentions B in the group chat while B is on Explore -> toast "A mentioned you in ..."; "Open" leads to the group. Save `mention-toast.png`.
3. A starts the group's room -> B and C get "A started studying in ..."; A does not. A leaves and starts again within the hour -> nothing new.
4. In the public room B asks anonymously, C answers -> B gets no toast, only the number; the list says "C answered your question". Look at the received WebSocket frames of A and C: nothing about B or a notification. Save `answered.png`.
5. B accepts -> C reads "Your answer was accepted in ...", and no word about who. Repeat with a named question, and with A as controller accepting -> the same text. Save `accepted.png`.
6. B switches mentions off -> A mentions B -> nothing, also not in the list. On again -> the next one comes.
7. B with two tabs: opens the list in one -> the number goes away in both.
8. B in focus with Focus Mode on; A mentions B -> the toast comes after focus.
9. A removes B from the group -> B's old entries say "in a place you can no longer open".
10. Flows 1, 2 and 7 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
