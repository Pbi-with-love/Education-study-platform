---
area: fe
depends_on: [028, 016b, 026]
parallel_with: [026b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 029: Private rooms, invites, roles, removing and reporting (frontend)

## Goal
A host creates exactly the room they want and brings friends in with a link (FR-06, FR-07). Host and moderators keep the room safe, and anyone can report (FR-10, FR-11). Every refusal says in plain words what happened (FR-08).

## Words used here
- **I am the host:** my own participant entry has the role `host`; if I only watch, `hostUserId` of the room is me. The role wins, because a room can get a new host (026b).
- **Staff:** the host and the moderators.
- **Content:** a chat message or a question.

## Acceptance criteria

### Create a room
- [ ] The form in the lobby has: title (required, 160), topic (100, with suggestions from `GET /api/topics`; free text still allowed), description, level (Beginner, Intermediate, Advanced; default Intermediate), type (Focus, Discussion, Chill; default Focus; each with one line that explains it), who can enter (Public, Private; default Public), number of people (2 to 20, default 10).
- [ ] The explanations are true: Focus and Discussion have phases, Chill has none and its chat is always open. Public: "Everyone can find and join it." Private: "Only people with an invite link can see and join it. Admins of Nexus can look into this room when needed, as a viewer without a name. Each time is logged with a reason."
- [ ] Wrong input is shown at its field, before sending, and focus goes to the first wrong one. The missing title keeps its words, "Please add a room title.", but moves from the page alert to the field. A refusal by the server keeps what was typed.
- [ ] On success I am in the room at `/rooms/:slug`, with the camera and mic switches of 028. In a private room the "Invite" dialog opens by itself, once.

### Invite
- [ ] The room header has "Invite". In a public room, for everyone inside: a dialog with the room link and "Copy link". In a private room, for staff only.
- [ ] Private room: "Create invite link" makes one, shows `<origin>/rooms/<slug>?invite=<code>` and copies it. Every valid link is listed with its expiry date, "Copy link" and "Withdraw". Withdraw asks first: "People who already joined can stay. Nobody else can use this link."
- [ ] Copying says "Link copied". If the browser refuses the clipboard, the link is selected in its field, with "Press Ctrl+C to copy" (or Command+C).
- [ ] The dialog says: "Anyone with this link can join for 7 days, or until you withdraw it."

### Enter with an invite link
- [ ] `/rooms/:slug?invite=<code>` works logged out: after login the preview opens with the code still there. F5 keeps it.
- [ ] The page link uses `invite`; the API field and query are `inviteCode` (contract). A page link with `?inviteCode=` is not an invite link and gets no special handling.
- [ ] The code goes into the preview, the join, `room:join` as a viewer, every reconnect as a viewer, and requests for older messages if the app makes them. After entering, the URL is `/rooms/:slug` without the code.
- [ ] The code is never put into storage, the console, an error text or a link other than the invite itself.
- [ ] The preview screen of every room that is not public has the same line about admins, for everyone who sees the preview. Both places take it from `adminViewText(place)` in `lib/privacyTexts.ts`.
- [ ] A valid link shows the full preview of the private room. Without a code or with a bad one, only the reason shows, nothing about the room.
- [ ] A viewer whose link expires is sent to the lobby on the next reconnect with "This invite link no longer works. Ask the host for a new one."

### People
- [ ] The people list shows "Host" and "Moderator" as text next to every name that has the role (today "Host" stands only next to my own).
- [ ] Each person has a menu (`ui/dropdown-menu`, named "Actions for <name>") with only what I may do. One pure function gives the list:

| I am | Target | Actions |
|---|---|---|
| host | member / moderator | Make moderator / Remove as moderator; Remove from room; Ban; Report |
| moderator | member or moderator | Remove from room; Ban; Report |
| anyone in the room, viewers too | anyone else | Report |
| anyone | myself | no menu |
| moderator | host | Report |

- [ ] "Remove from room" and "Ban" ask first, with the name and the result: "They can come back." / "They cannot come back until you unban them." The buttons are busy until the answer and send once on a double click.
- [ ] A removed person disappears from the list. Nobody else gets a message about it.
- [ ] Role changes appear for everyone without a reload, and my own new or lost rights take effect at once, also in an open menu or dialog.

### Manage room (staff only)
- [ ] One dialog from the header with tabs "Banned", "Moderators" and "Reports". Lists load when opened, and again after each command and with "Refresh".
- [ ] Banned: each person with "Unban". Moderators: each with "Remove as moderator", for the host only.
- [ ] Reports: newest first, with kind (Message, Question, Person), the text as it was reported, the reason, the date, and the reported person. For an anonymous question: "Anonymous question. The person who asked is not shown." Actions: "Ban" if a person is shown and I may ban them, and "Delete" if the content is still on my screen.
- [ ] Nobody sees who sent a report: "Reports do not show who sent them." There is no number of reports outside the dialog.
- [ ] Honest empty states: "Nobody is banned.", "There are no moderators.", "No reports."

### Delete
- [ ] My own content, and for staff everybody's, has "Delete" in its menu. `canDelete({ isAuthor, isHost, isModerator, isWatching })` decides. The controller has no extra right, and whoever only watches cannot delete, host included.
- [ ] It asks first. For a message: "Delete this message for everyone?" For a question: "Delete this question for everyone? Its votes go too. Its answers stay in the chat."
- [ ] `message:deleted` removes the message, its reactions and its mark as an answer, for everyone. `question:deleted` removes the question, takes its `id` out of `askedIds` and `votedIds`, and turns its answers into normal messages. Both queue before the snapshot and are safe to apply twice. A menu or dialog open on something that is gone closes.
- [ ] **No text says who deleted something,** and for an anonymous question also not that the asker could have.
- [ ] Sending again (022b) a message that was deleted: `MESSAGE_NOT_FOUND`, "This message has been deleted."

### Report
- [ ] "Report" opens a dialog with what is reported (the text, or the name), four reasons (Harassment or hate, Spam, Inappropriate content, Something else) and a text field. The field is required for "Something else". The sent `reason` is "<choice>: <text>" or the choice alone, 500 characters at most.
- [ ] The dialog always says the same: "The host and moderators of this room and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves."
- [ ] After sending: "Thanks. Your report was sent.", also when I had reported it before. My own content and I have no "Report".
- [ ] **An anonymous question gives nothing away:** its report dialog and its refusals name nobody and do not differ, whoever asked it.

### Texts for error codes
- [ ] `lib/errors.ts` exports `errorText(error, overrides?)`: first the text for this place, then the general text of the `code`, then the server's `message`, then "Something went wrong. Please try again." Every alert, field error and toast of the room, lobby, preview, Explore and session summary uses it, in place of the raw `message` in `RoomProvider.tsx`, `roomConnection.ts` and `pages/StudyRoom.tsx`. Dashboard and Profile follow in 030; Login and Register stay. Fixed texts without an error object, such as "Failed to load explore data.", stay. No code compares a `message`.
- [ ] General texts exist for every code in `CONTRACTS.md` that a person can meet:

| Code | Text |
|---|---|
| `BANNED` | You are banned from this room. |
| `INVITE_REQUIRED` | This room is private. You need an invite link. |
| `INVITE_INVALID` | This invite link no longer works. Ask the host for a new one. |
| `ROOM_FULL` | This room is full right now. |
| `ROOM_CLOSED` | This room is closed. |
| `ROOM_NOT_FOUND` | We could not find this room. |
| `NOT_HOST` | Only the host can do this. |
| `NOT_MODERATOR` | Only the host and moderators can do this. |
| `NOT_CONTROLLER` | Someone else controls the room right now. |
| `INVALID_TARGET` | You cannot do this to the host or to yourself. |
| `MEMBER_NOT_FOUND` | This person is no longer in the room. |
| `INVITE_NOT_FOUND` | This invite link does not exist any more. |
| `NOT_A_MEMBER`, `NOT_IN_ROOM` | You are not in this room any more. Join it again. |
| `READ_ONLY` | You are only watching. Join the room to take part. |
| `CHAT_LOCKED` | Chat is closed in the Problem phase. It opens in the next phase or in a break. |
| `NOT_YOUR_MESSAGE`, `NOT_YOUR_QUESTION` | You cannot delete this. |
| `RATE_LIMITED` | Too many tries. Wait a moment and try again. |
| `INVALID_INPUT` | the server's `message`, which names the field |
| `UNAUTHENTICATED` | Please log in again. |
| `INTERNAL` | Something went wrong on our side. Please try again. |

- [ ] Texts of 022, 027 and 028 for a certain place stay as overrides with their words (`ROOM_MESSAGES`, `RECONNECT_REFUSAL_BY_CODE` and the functions in `features/room/state/messages.ts`). Login and Register keep showing the server's message. Reports, over the limit: "You sent many reports. Wait 10 minutes and try again."

### Quality
- [ ] At 375 px nothing overflows and dialogs scroll; menus and dialogs work by keyboard and give focus back, or move it to the list if the item is gone; controls are at least 44 px high; axe is clean; reduced motion is respected.
- [ ] The room keeps one `role="status"` region and `ChatPanel` its `<aside>` with one scrolling list; existing tests find both that way. "Invite" and "Manage room" fit the header limits of 028, in a menu if needed; "Leave" stays a button with exactly that text. The lobby keeps one visible primary button and its section order (`e2e/redesign-room.spec.ts`).
- [ ] `architecture.test.ts` and lint pass unchanged. Its rule h: `.tsx` files outside a `state/` folder import no service, `lib/http`, `lib/socket` or React Query, so dialogs get data and commands from hooks in `.ts` files or from `state/`.

## Design
```
features/room/state/moderation.ts        myRole, memberActions, canDelete, reportReason
features/room/components/create/          CreateRoomForm (out of StudyLobby; replaces CreateRoomFormState and initialCreateForm), validate in state/createRoom.ts
features/room/components/access/          InviteDialog, InviteList
features/room/components/moderation/      MemberMenu, ContentMenu, ConfirmDialog, ReportDialog, ManageRoomDialog
services/moderationService.ts             invites, access, members, reports
lib/errors.ts                             errorText
lib/privacyTexts.ts                       adminViewText(place), place: "this room" (038 adds "the group's room")
```
- `message:deleted` and `question:deleted` join `QueuedRoomEvent` in the reducer.
- One `ConfirmDialog` serves all questions; it starts with focus on "Cancel".
- Keys: `['rooms', id, 'access']`, `['rooms', id, 'reports']`, enabled only while the dialog is open. They leave the cache when I lose the role or the room.
- Dialogs and menus live inside the room view, so they close with it (021: only while `isActive`).
- Commit in this order: error texts, create, invites, people, delete, reports.

**Deleted items stay deleted (added after spec 027b)**
- [ ] The reducer keeps the ids from `message:deleted` and `question:deleted` for the whole stay in the room. Older pages, a gap fill and a snapshot that was already on its way never bring such a message or question back, and a `questionId` that points to a deleted question is dropped. Table-driven reducer tests cover a page that arrives after the delete event.

## Decisions (Opus's call, override if wrong)
- **The invite code is in the query, not in the hash.** The login redirect of 020 keeps path and query. The backend never logs queries (026b), and browsers send other sites only the origin as `Referer` by default.
- **"Invite" for a public room is just its link.** It needs no code, and everyone inside may share it.
- **The old types `mixed` and `private` cannot be chosen.** Existing rooms of these types show no type label.
- **Reason as fixed choices plus text:** the server takes free text, and choices are quicker on a phone.
- **No count of new reports in the header.** Only admins mark a report as handled (055), and the room's list does not say so; the number would never go down.
- **The texts already name the admins,** although 055 and 055b may be merged after this spec. They come before any release, and it is safer to announce a right too early than too late.
- **No notice to the room when someone is removed or something is deleted.** Public shaming, and it could point at an asker.
- **`Partial` table of codes with a fallback,** not one that the type checker forces to be complete: 026b adds a code while this spec runs, and must not break the build.
- **Room settings cannot be changed after creation.** No endpoint, and nobody asked.

## Scope
- May edit: `frontend/src/features/room/**`, `frontend/src/features/explore/**` (error texts only), `frontend/src/pages/{StudyRoom,Explore,SessionSummary}.tsx`, `frontend/src/features/session-summary/**` (error texts only), `frontend/src/app/**`, `frontend/src/lib/{errors,privacyTexts}.ts` (new), `frontend/src/services/{roomService,moderationService,queries}.ts`, `frontend/src/components/ui/**` (new variants, a `radio-group` copied as 021 describes), the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, Dashboard, Profile, Login; onboarding, export, account deletion (030)

## Tests (written test-first by the area worker)
Worker commits `test(029)` red first; tests are read-only after that commit, except the baselines below.

**New**
- `frontend/tests/room/moderation.test.ts`, table-driven: every row of the actions table, watching host, new host after the old one left, `canDelete` for all combinations including the controller; `reportReason` at 500 characters; reducer for both delete events: live, twice, queued, other room, an accepted answer, own `askedIds`.
- `frontend/tests/unit/errors.test.ts`: every row of the texts table, an override, an unknown code, no code, an error that is not from the server.
- `frontend/tests/room/create-room.test.tsx`: payload for each choice, limits (1, 2, 20, 21), refused with the input kept, the dialog after a private room; the line about admins stands at "Private" and not at "Public".
- `frontend/tests/room/invites.test.tsx` (`<App/>`): create, copy, refused clipboard, withdraw; the link logged out, through login, into the room; every request that needs the code has it; the URL afterwards; code absent from storage and console; expired while watching; the line about admins on the preview of a private room and not of a public one.
- `frontend/tests/room/moderation-ui.test.tsx`: menus per role, confirmations, double click, role lost while a dialog is open, the three tabs with data and empty, delete by author and staff, report for each kind with the text about who reads it.
- `frontend/tests/room/report-anonymity.test.tsx`: the host's report list and the member's report dialog for an anonymous question contain no participant's name, id or avatar, and are identical for two different askers. After a deletion by the asker and one by the host the page is identical.
- `frontend/e2e/access-safety.spec.ts`: private room, invite, second person enters, role, delete, report, ban, unban, by keyboard at 1440 px and at 375 px; axe and overflow on the form, all dialogs and menus.

**Allowed edits to existing tests, all in `test(029)`**
- Helpers and fixtures: roles, new endpoints and events.
- Error texts that change by the table, for tests of the room, preview and Explore. Login texts do not change.
- `tests/room/room-provider.test.tsx`, `tests/app/room-routing.test.tsx` and others that expect a server sentence as an alert: "Room not found." (twice in `room-routing.test.tsx`) becomes the text of `ROOM_NOT_FOUND` when the stub sends that code. Add the missing `code` to refusals in stubs.
- `tests/bugfix/closed-rooms-and-logout.test.tsx`: `makeStudyLobbyProps` passes `createForm` with three fields; change it to the new props of `StudyLobby`, the assertions stay.
- `e2e/shots.spec.ts` (runs only with `SHOTS_DIR`): the missing title is found at its field.
- Queries that now match more than one button or menu.
- Baselines that may be regenerated in the `feat(029)` commit: `06-study-lobby`, `07` to `09`, `10-study-after-leave` in `flows.spec.ts-snapshots/`, `pomodoro-menu` and `achievement-toast` in `ui-look.spec.ts-snapshots/`. Attach before and after.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type from 016b or 026 missing in `@nexus/contracts`
- Never: show or hint who reported, who deleted or who asked anonymously; decide a right only in the UI when the server refuses; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Someone who was banned or has left can still report through the API, but no screen leads there. Default: leave it; a "Report" next to the names in the session summary would be small to add.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/room tests/unit/errors.test.ts`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 026, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/access-safety.spec.ts`, screenshots in `artifacts/screenshots/029/`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`. Browsers A (host), B, C and D, each its own session.
1. A creates a private room for 3 people; the form says that admins can look in -> in the room, the Invite dialog opens. Create a link. Save `invite.png`. The room is not in B's Explore.
2. B, logged out, opens the link -> login -> full preview -> Join -> in the room, no code in the URL. Save `private-preview.png`. D opens the room without the code -> only "This room is private. You need an invite link." Save `private-refused.png`.
3. C joins by the link, then D tries -> "This room is full right now."
4. A makes B a moderator -> the badge shows everywhere, and B gets "Manage room". Save `roles.png`.
5. C writes a message and asks an anonymous question. B reports both and A deletes both -> gone in all browsers, no word about who. A's reports: both texts, no reporter; the question shows "The person who asked is not shown." Save `reports.png`.
6. C reports A as a person -> A's list does not have it, B's does.
7. B removes C from the room -> C is in the lobby with the message and can return by the link. B bans C -> the link says "You are banned from this room." Save `banned.png`. A unbans C -> C can join by the link again.
8. A withdraws the link -> D (new browser) sees "This invite link no longer works. Ask the host for a new one."
9. A creates a chill room for 2, public, with an existing topic picked from the suggestions -> no second topic with that name in Explore's filter; "Invite" shows the plain link, and it works for B.
10. Search the backend's log lines of this run for an invite code -> none (only if 026b is merged).
11. Flows 1, 4 and 5 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- `grep -rnE "\.message ===|message\.includes" frontend/src` prints nothing
- Before and after of regenerated baselines, screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
