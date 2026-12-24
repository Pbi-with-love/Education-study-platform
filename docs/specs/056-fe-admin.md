---
area: fe
depends_on: [029, 030, 037, 055, 055b]
parallel_with: [032, 033, 034, 035, 036]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 056: Admin pages, watching any room, and the suspended screen (frontend)

## Goal
Admins read reports, act on them, suspend people and look into any room, and every action has a reason in the log. A suspended person sees one clear screen instead of errors. The texts about who can look into a private room are true everywhere.

## Words used here
- **Admin:** `role: 'admin'` in my own session (`SessionUser`). The UI only hides things by it; the server decides.
- **Logged visit:** watching a room that only an admin pass lets me into. The preview tells: I am an admin, `silent.allowed` is true, and `join.code` is `BANNED`, `INVITE_REQUIRED` or `INVITE_INVALID`. For everybody else, and for a room an admin could watch anyway, this combination does not exist.

## Acceptance criteria

### Where it is
- [ ] Routes `/admin` (Reports), `/admin/people`, `/admin/rooms`, `/admin/log`, with a row of links on top (`nav`, name "Admin", `aria-current`). Filters are in the URL; F5 and Back keep the place.
- [ ] Only admins see "Admin" in the Sidebar and, on mobile, the link on Profile beside Settings. The mobile bar stays as it is.
- [ ] For everyone else, also logged out, every `/admin` path shows the normal "Page not found", the same as an unknown address. No admin code is loaded (`React.lazy`) and no request to `/api/admin` is sent.
- [ ] `NOT_ADMIN` on any request loads `GET /api/auth/me` once. If I am no admin any more: the entry goes, the cached answers of the admin pages are removed, and "Page not found" shows. Someone who becomes an admin sees the entry after a reload.
- [ ] No page shows totals, charts or a number of open reports.

### Every command
- [ ] A dialog names the action and the person, room or text, and has one required field, 1 to 500 characters after trim, with a counter, and the line "All admins can read this in the log." Busy until the answer; two clicks send one request. After a refusal the dialog and the text stay, with the reason in it.
- [ ] After success the lists on the page load again and a polite status says what happened.

### Reports
- [ ] Choice "Open" (default), "Resolved", "Dismissed"; newest first, "Load more". Always there: "Reports about you are not shown here. Nobody sees who sent a report."
- [ ] A report shows kind (Message, Question, Person; an unknown one "Text"), the copied text as plain text ("The text when it was reported"), the reason, the date, the reported person, the room with title and "Private" or "Closed" if so, and the state of the text: "Still visible", "Hidden by an admin", or "Deleted". Long text folds with "Show more". A handled one also has who, when and the note.
- [ ] `reportedUser: null`: with `isAnonymous` "Anonymous question. The person who asked is not shown, to admins either."; else "Deleted account".
- [ ] Actions, from one pure function:

| Action | When | Extra text in the dialog |
|---|---|---|
| Resolve, Dismiss | open | "This is final. The text stays as it is." / the same |
| Hide text | `visible` | "For everyone it looks deleted. Nobody is told who did it." and for a question: "If you restore it later, its votes, its accepted answer and the links to its answers are gone." |
| Restore text | `hidden` | "It is back for everyone the next time they load it." |
| Suspend person | `reportedUser` is there | see People; sends `reportId` |
| Look into the room | a room that is not closed | a link to `/rooms/:slug`, no dialog |
| Close room | the same | "Everyone inside is sent out. This cannot be undone." |

- [ ] For an anonymous question nothing offers to suspend anyone, and nothing differs whoever asked it.
- [ ] `REPORT_HANDLED`: the dialog closes with "Another admin has already handled this report.", and the list loads again. `REPORT_NOT_FOUND`: "This report is no longer there.", the same. A text that is `gone` meanwhile: "This text has been deleted.", the same. If the report behind "Load more" is gone, the list starts again from the top.
- [ ] Empty: "No open reports." / "No resolved reports." / "No dismissed reports."

### People
- [ ] Choice "Search", "Admins", "Suspended". Search is by name or username, 1 to 50 characters, 300 ms after typing; an empty field sends nothing and says "Search by name or username." At 50 results: "Only the first 50 are shown. Type more of the name." No email anywhere.
- [ ] Each person: picture, name, username, "Admin", "You", "Joined <date>", and "Suspended until <date and time>" or "Suspended until an admin lifts it".
- [ ] **Suspend**: "1 day", "7 days" (preselected), "30 days", "Until an admin lifts it", and "They are logged out everywhere at once and see the end date, not your reason." Already suspended: "Change suspension" and "Lift suspension". Not offered for admins and myself; `INVALID_TARGET`: "Admins can't be suspended. Take the role away first."
- [ ] **Make admin**: "They can read every report, look into every room, suspend people and make other admins." Not offered for a suspended person; `INVALID_STATE`: "A suspended account can't become an admin. Lift the suspension first."
- [ ] **Take admin role away**, also my own. `LAST_ADMIN`: "This is the only admin. Make someone else an admin first." After my own: `/explore` with "You are no longer an admin."
- [ ] Empty: "Nobody found." / "Nobody is suspended."

### Rooms
- [ ] Search by title, "Active" or "Closed", pages with "Next". Each room: title, host, "Private" if it is, people online, created. Active ones have "Look into the room" and "Close room" as above. `ROOM_CLOSED`: "This room is closed already." Empty: "No rooms found."

### Log
- [ ] Read-only, newest first, "Load more": when, who ("Deleted account or the server" for `actor: null`), what in words, whom or what, the reason, and the end if there is one. An unknown `action` shows its name. No button changes anything. Above it: "Lines that belong to a report about you are not shown."

### Looking into a room
- [ ] An admin opens `/rooms/:slug` like everyone. If `silent.allowed` is false with `BANNED`, `INVITE_REQUIRED` or `INVITE_INVALID`, the preview screen has, below the usual reason, the button "Look into this room as an admin". Nobody else ever sees it.
- [ ] The dialog says: "You enter as a silent viewer. The people inside see that someone is watching, but not who, and not that it is an admin." and "This visit is logged with your name and your reason. It is open for 2 hours." After "Enter and log" I am in the room as a viewer (028).
- [ ] During a logged visit the room always shows the line "Admin visit. This entry is logged with your reason." On the preview screen of such a room, also after F5, the line "Your visit is already logged. You can watch until its 2 hours are over." stands beside "Watch silently"; joining stays disabled with its reason. An ordinary room or viewer never shows either.
- [ ] In a logged visit no menu has "Report" (the server refuses it there).
- [ ] If the way back into a logged visit is refused with an invite or ban code: lobby, "You can't watch this room any more. Open it again to enter a new reason."

### Suspended
- [ ] One screen takes the place of the whole app, whatever the address: "This account is suspended", then "You can use Nexus again on <weekday, date, time, time zone of this browser>." or "It stays suspended until an admin lifts it.", and "Your account and your data are kept. The reason is not shown here." Buttons "Try again" and "Log out".
- [ ] It appears for the code `SUSPENDED` from login, from the first refresh after opening or F5, from any later request or refresh, and from the ack of `room:join`. Outside a room and without a click it appears too, because the live connection (037) loses its socket and its refresh is refused.
- [ ] Then the session is over: token dropped, stay ended with camera and mic off and no text of its own, live connection closed, query cache cleared, nothing private left in the page. **Until a click no request and no socket attempt follows,** also when several requests were refused at once.
- [ ] "Try again" sends one refresh. Good: logged in, at the same address. Still suspended: the date is updated and a status says "Still suspended." 401: the login page. Anything else: "Could not check. Try again."
- [ ] "Log out" clears the cookie through `POST /api/auth/logout` and leads to the login page, so another account can log in.
- [ ] After a login with a wrong password nothing here shows (`INVALID_CREDENTIALS`, as today).

### True words for everybody
- [ ] 029 and 038 own the sentence about admins and private rooms, from one function `adminViewText` (029). Check that it stands where a private room is created and on the preview screen of a room that is not public, and that no text in `frontend/src` says that only invited people, members, or nobody else can see a private room without it beside it. Today the landing, login and room pages have no such sentence; list the search and its hits in the report, and correct any that came in since.

### Quality
- [ ] Desktop first; at 375 px everything can be used and nothing overflows (report and log lines become rows, no table that scrolls sideways). Controls are at least 44 px high and work by keyboard; dialogs give focus back, or move it to the list if the item is gone; axe is clean in every state (loading, empty, filled, failed); reduced motion is respected.
- [ ] Each list has its own loading state without invented content and "Could not load this. Try again." An `id` already shown is not shown twice.
- [ ] Style guide: `secondary` buttons in the lists, `destructive` only in the confirming dialog, state as text, no card in a card. `architecture.test.ts`, `style-rules.test.ts` and lint pass unchanged.

## Design
```
features/admin/   ReportList, PeopleList, RoomList, ActionLog, ReasonDialog, SuspendDialog, AdminNav,
                  rules.ts (reportActions, personActions, actionText, kindText), index.ts
features/suspension/  SuspendedScreen, index.ts
features/room/    AdminEntry (button and dialog on the preview screen), isLoggedVisit in state/entry.ts, the line in the room
pages/admin/      Reports, People, Rooms, Log (one lazy chunk)
services/adminService.ts
```
- One `ReasonDialog` serves every command. Texts per kind and action are `Partial` tables with a fallback: 034, 044 and 045 add kinds later (039, 047, 048 add the words).
- Keys start with `['admin']`. A command invalidates `['admin']`; hiding, restoring and closing also `['rooms']`.
- **One place notices a suspension:** `lib/http.ts` reads the code of every refused answer, the refresh included, and calls one listener that `SessionProvider` sets. The room calls the same listener for the ack. `SessionProvider` then renders the screen instead of its children, so everything below it unmounts and cleans up. No page handles `SUSPENDED` itself.
- `currentUser` becomes `SessionUser`; the session gets `reloadUser()`.
- The stay keeps `isLoggedVisit` from the preview answer with which it started. Nothing about a pass goes into storage.

## Decisions (Opus's call, override if wrong)
- **A Rooms page beside Reports, People and Log.** The user decided that admins see every room, and private rooms are in no other list. It is the smallest list the contract gives.
- **The reason is asked on the preview screen,** not in the lists. One place serves reports, the Rooms page and a pasted link, and the server has already said whether a pass is needed.
- **"Page not found" for logged-out people too,** without a way to the login. The address then says nothing. An admin whose login has ended logs in first.
- **Four fixed lengths, no date picker.** They cover "for a time" and "until lifted"; a wrong choice can be changed.
- **The suspended screen gives no reason and says so.** The contract sends only the date (055b), because a reason may point to whoever reported.
- **No automatic try when the date is reached.** A click is enough, and a screen that asks by itself is the endless retry we do not want.
- **Resolving does not hide the text or suspend anyone.** Each is its own command with its own line in the log.
- **No admin mark on anyone outside these pages.** The contract tells nobody who is an admin.

## Scope
- May edit: `frontend/src/features/{admin,suspension}/**` (new), `frontend/src/pages/admin/**` (new), `frontend/src/services/adminService.ts` (new), `frontend/src/services/{authService,queries}.ts`, `frontend/src/app/**`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/pages/{Profile,StudyRoom}.tsx` (the link; the entry), in `frontend/src/features/room/**` only the preview screen, `state/{entry,messages,roomConnection}.ts`, `RoomProvider.tsx`, the line in the room, the "Report" entry and `index.ts`, `frontend/src/features/live/**` (only if it keeps trying after `SUSPENDED`), `frontend/src/components/ui/**` (missing variants only), `frontend/src/lib/{http,errors}.ts`, `frontend/src/types/ui.ts`, `artifacts/screenshots/056/**`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, other features and pages. If the check of "True words" finds a wrong sentence elsewhere, that one sentence and its test may be changed; name it in the report

## Tests (written test-first by the area worker)
Worker commits `test(056)` red first; tests are read-only after that commit, except the baselines below. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/admin/rules.test.ts`: every row of the actions table for each status, content state, kind, anonymous, deleted account, no room, closed room; people: user, admin, myself, suspended; words for every action and an unknown one; `isLoggedVisit` for every `join` and `silent` code, as admin and as user.
- `frontend/tests/admin/access.test.tsx` (`<App/>`): each `/admin` path as nobody, user and admin; for the first two the HTML equals that of an unknown address and no request goes to `/api/admin`; the entry in Sidebar and on Profile; the role lost during a command and during a load; my own role given up.
- `frontend/tests/admin/reports.test.tsx`: the three lists, paging with a repeated `id` and a lost cursor, each action with its request, empty and 501-character reasons, double click, each refusal with the text kept, two admins on one report, empty, failed; an anonymous question by two different askers gives identical HTML and no way to suspend.
- `frontend/tests/admin/people-rooms-log.test.tsx`: search waiting, 50 results, each length of a suspension with a fixed clock, change, lift, grant, revoke, `LAST_ADMIN`, `INVALID_STATE`, `INVALID_TARGET`; rooms with filter, close, closed already; the log with every action, no actor, and no control but "Load more".
- `frontend/tests/room/admin-visit.test.tsx`: the button for an admin and not for a user, for each code, not for `ROOM_CLOSED`; dialog, request, entry as a viewer with `silent` and `lurk`; the line in the room and after F5; not for a public room, nor for an admin who is a member; no "Report"; refused return.
- `frontend/tests/app/suspended.test.tsx` (`<App/>`): from login, first refresh, a page's request, refresh after a 401, the ack, and the live connection without any click; three refusals at once give one screen; no request or socket in the next 60 s; camera stopped; cache empty; with a date and without one, in two time zones; every result of "Try again"; log out and log in as someone else.
- `frontend/e2e/admin.spec.ts`: reports, resolve, hide, suspend, visit, log, by keyboard at 1440 px and at 375 px; the suspended screen; axe and overflow on every page and dialog with 500-character texts without spaces; a user's visit to `/admin` loads no admin chunk.

**Allowed edits to existing tests, all in `test(056)`**
- Helpers and fixtures: `role: 'user'` in the session user, admin endpoints in new files `tests/helpers/admin.ts` and `e2e/helpers/admin.ts`.
- `frontend/tests/unit/errors.test.ts`: rows for `NOT_ADMIN`, `REPORT_NOT_FOUND`, `REPORT_HANDLED`, `SUSPENDED`.
- `e2e/shots.spec.ts`: `admin-reports`, `admin-people`, `admin-rooms`, `admin-log`, each also empty or long, `admin-visit`, `suspended`.
- Baselines: none. For a user nothing looks different.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; open the shots and fill in the checklist; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, a baseline that differs, a type missing in `@nexus/contracts`
- Never: show or hint at a reporter or at who asked anonymously; tell anyone outside the admin pages that a person is an admin or suspended; decide a right only in the UI; put a reason or a pass into storage, the URL or the console; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Should the suspended screen name an address to write to? Default: no, because the project has none, and we do not invent one.
- A suspended person can't download their data or delete the account (open in 055b). Default: the screen does not mention it.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/admin tests/app/suspended.test.tsx tests/room/admin-visit.test.tsx`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Sentence check: `grep -rnEi "only (people|members|you)|nobody|invite link|can (see|read|watch)|private" frontend/src`
- Shots: `cd frontend && SHOTS_DIR=../artifacts/screenshots/056 npx playwright test e2e/shots.spec.ts` (do not commit `html/`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 055b, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL`; make A an admin with the "First admin" command of 055 and that `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/admin.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/056/`. Browsers A (admin), B, C, each its own session.
1. B opens `/admin` -> "Page not found", no "Admin" in the Sidebar. A has the entry -> Reports, "No open reports." Save `not-found.png`, `reports-empty.png`.
2. In B's private room C writes a message and asks an anonymous question; B reports both -> A sees both, no reporter; the question names nobody and has no "Suspend person". Search the answer of `/api/admin/reports` for C's id and username -> only in the report of the message. Save `reports.png`.
3. A hides the message -> gone for B and C at once. A restores it -> back after a reload. A resolves the report with a note -> it stands under "Resolved" with A's name. Save `resolved.png`.
4. A opens the same report in two tabs and dismisses it in one -> the other says "Another admin has already handled this report."
5. A looks into B's private room -> the usual refusal and the button -> reason -> in the room as a viewer with the line; B sees "1 person is watching" and no name. Save `visit-dialog.png`, `visit.png`, `watched.png`. The log has one line with the reason. F5 -> the preview says the visit is logged.
6. C is in a room with the camera on. A suspends C for 1 day -> C sees the suspended screen within 5 s, the camera is off, and no request follows in 30 s; B only sees C leave. Save `suspended.png`. C presses F5 -> the same screen; "Try again" -> "Still suspended."
7. C logs out and logs in again -> the same screen. A lifts the suspension -> C "Try again" or login -> in.
8. A gives up the role -> refused as the only admin. A makes B an admin -> B sees the entry after a reload -> B takes A's role away while A is on Reports -> A's next click shows "Page not found".
9. A user creates a private room -> the sentence about admins stands in the form and on the preview for the invited person. Save `private-text.png`.
10. Flows 2, 5 and 6 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- The hits of the sentence check, with one line each saying why it is true
- Screenshot paths, the names of the built chunks
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
