---
area: fe
depends_on: [037, 056, 033]
parallel_with: [034, 035, 036]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 038: Study groups (frontend)

## Goal
People make a group, bring friends in, open its room with one click, and see the weeks they kept going and what the last session really was (FR-36). The group's chat follows in 039.

## Acceptance criteria

### Groups page (`/groups`)
- [ ] The Sidebar (and the mobile bar) gets "Groups". The page lists my groups with logo, name, "N of 12 members" and my role, "Owner" or "Moderator" (nothing for a member). Each opens `/groups/:groupId`.
- [ ] Waiting invitations are on top: logo, name, members, "<name> invited you", with "Join" and "Decline". `invitedBy: null` reads "You were invited".
- [ ] "Create a group" opens a dialog: name (required, 60), an icon and a colour. Both are radio groups with a text name for each choice ("Rocket", "Green"), and a preview of the logo. The first choice of each is preselected. The dialog has the line about admins of 029 for "the group's room": "Admins of Nexus can look into the group's room when needed, as a viewer without a name. Each time is logged with a reason." After saving I am on the group's page.
- [ ] No groups: "You are in no group yet. Make one for the people you study with." and nothing else that pretends to be content.

### Logo
- [ ] One component draws it everywhere from `icon` and `color`. The icon has at least 3:1 contrast on its colour. It is decoration beside the name; colour alone never carries a meaning.

### Group page (`/groups/:groupId`)
- [ ] Header: logo, name, number of members, streak. Below it "Study room", "Last session" and "Members". At 375 px they stand under each other in this order.
- [ ] **Study room:** one button, "Open the study room", or "Go to the study room" if there is one. It calls `POST .../room` and goes to the preview of 028 at `/rooms/:slug`; nobody enters without seeing that screen. If the room is open: its state as in Explore ("Focusing", "On a break", "Open") and "N people online", loaded again every 5 s while the page is visible.
- [ ] Beside it always: "Members see who was in the last session and how long each one focused." and the line about admins.
- [ ] **Streak:** "3 weeks in a row" or "No streak yet.", with the line "A week counts when at least two members study together for 10 minutes in one session of this group. Weeks start on Monday, <time zone>." If this week does not count yet and `weeks` is above 0: "This week is still open." No flame that grows, no threat of loss.
- [ ] **Last session:** date, length, goals "3 of 5 done", questions "2 of 4 answered", and the members who were there with their focus minutes, in the order received; "and 1 guest" if `guestCount` is not 0. No ranking, praise or sentence about what was discussed. None: "No session yet. The last one shows up here." Goals or questions that were not used read "No goals were set.", "No questions were asked."
- [ ] **Members:** name, picture, "Owner" or "Moderator" as text, "You".

### Owner and moderators
- [ ] What each role is offered, from one pure function (`role` in `Group`, never the room's role):

| Tool | Owner | Moderator | Member |
|---|---|---|---|
| Edit group; Make owner; Make moderator, Remove as moderator | yes | no | no |
| Invite, both ways, and take back any invitation | yes | yes | no |
| Remove from group | everyone else | ordinary members | no |

- [ ] A moderator of the group has no extra right in its room, and "Make moderator" says so: "They can invite people, remove members, delete messages and read reports in this group. In the group's room they have no extra rights."
- [ ] "Edit group" (same form), and "Invite" with two ways:
  - link: "Create invite link" shows `<origin>/groups/<id>?invite=<code>`, copies it, says until when it works, with "Copy link", "New link" ("The old link stops working.") and "Withdraw". The clipboard fallback is that of 029;
  - by username: a field and "Send invitation". `USER_NOT_FOUND`: "There is no user with this username.", at the field; `ALREADY_MEMBER`: "This person is already in the group." Waiting invitations are listed with "Take back".
- [ ] Each member I may do something with has a menu with only that; without an entry there is no menu. "Make owner" and "Remove from group" ask first and say what follows: "You stay in the group as an ordinary member." / "They leave the group and its room at once. The invite link stops working."
- [ ] Refusals because my role has just changed: `NOT_OWNER` "Only the owner can do this.", `NOT_MODERATOR` "Only the owner or a moderator can do this.", `INVALID_TARGET` "You can't do this to this person."; the group loads again.
- [ ] A full group shows "This group is full (12 people)." instead of the ways to invite.

### Everybody
- [ ] "Leave group" asks first. The owner of a group with others sees "Choose a new owner first." with the way to the members. The last member sees "You are the last member. Leaving deletes the group and its chat. Your study minutes stay."
- [ ] After leaving: `/groups` with "You left <name>."

### Coming by a link
- [ ] `/groups/:groupId?invite=<code>` works logged out and keeps the code through login and F5. A newly registered user goes straight there, without the onboarding screen, like for a room link (030).
- [ ] A person who is not a member sees logo, name, owner and number of members, with "Join group" and: "Members can see your name, when you study in the group's room, and your focus minutes there." and the line about admins. Nothing joins by itself.
- [ ] Already a member: the group page opens, and the code leaves the URL. After joining too.
- [ ] `INVITE_INVALID`: "This invite link no longer works. Ask the group's owner or a moderator for a new one." `GROUP_FULL`: "This group is full (12 people)." `GROUP_NOT_FOUND`: "This group does not exist, or you are not in it." with "Back to groups", and nothing about the group.
- [ ] The code is never in storage, the console or an error text.

### Live
- [ ] `group:changed` and a reconnect (037) load the list and the open group again. If I was removed while on its page: `/groups` with "You are no longer in <name>." Someone who left by themselves gets only their own message.
- [ ] In the group's room, `member:removed` with `left_group` ends the stay with "You are no longer in the group this room belongs to."
- [ ] My rights follow at once when the owner or my role changes, also in an open menu or dialog.

### Quality
- [ ] A number is shown only from a loaded answer; a part that fails has its own "Could not load this. Try again."
- [ ] At 375 px nothing overflows; controls are at least 44 px high and work by keyboard; dialogs and menus give focus back; axe is clean in every state (loading, empty, filled, failed); reduced motion is respected. `architecture.test.ts` and lint pass unchanged.

## Design
```
features/groups/   GroupList, GroupForm, GroupLogo, GroupHeader, RoomCard, StreakLine, LastSession, MemberList,
                   InviteDialog, JoinGroup, rules.ts (memberActions, leaveResult, streakText), index.ts
pages/Groups.tsx, pages/Group.tsx, services/groupService.ts (calls and query options)
```
- Keys: `['groups']`, `['groups', id]`, `['groups', id, 'room' | 'last-session' | 'streak']`. Invalidating `['groups']` covers all.
- `ConfirmDialog` and the copy-link field of 029 are needed here too: move them with `git mv` to `components/ui/{confirm-dialog,copy-link}.tsx`, the one shared folder that features may import (022b, rule e), and only change imports. They get texts and callbacks as props.
- Icon and colour maps are typed by the enums of `@nexus/contracts`, so a missing one fails the type check.
- `adminViewText` (029) gets the place "the group's room". Texts for a group's `NOT_MODERATOR`, `INVALID_TARGET` and `MEMBER_NOT_FOUND` ("This person is no longer in the group.") are overrides; the general ones speak of a room.
- Texts of new codes go into the table of `lib/errors.ts`.
- Commit in this order: list and form, page, owner's tools, joining, live.

## Decisions (Opus's call, override if wrong)
- **Entering the group room goes through the preview** like every room: one place for camera, mic and silence.
- **The streak explains itself on the page.** Without the rule, people would wonder why an evening did not count.
- **What members can see is said before joining and at the room button,** because focus minutes are personal.
- **No search for groups, no public groups.** A group is known only to those who were invited.
- **"Last session" is a block here;** 039 moves it to the top of the chat, where FR-37 wants it.

## Scope
- May edit: `frontend/src/features/groups/**` (new), `frontend/src/pages/{Groups,Group}.tsx` (new), `frontend/src/services/groupService.ts` (new), `frontend/src/app/**`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/components/ui/**` (the two moved files, missing variants), `frontend/src/lib/{errors,privacyTexts}.ts`, `frontend/src/types/ui.ts`, in `frontend/src/features/room/**` only the moved parts, the text for `left_group` and `index.ts`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, Topbar, other features and pages

## Tests (written test-first by the area worker)
Worker commits `test(038)` red first; tests are read-only after that commit, except the baselines below. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/groups/rules.test.ts`: actions of owner, moderator and member for every role as target and for oneself; leaving as member, owner, last one; streak texts for 0, 1, 3 with and without this week.
- `frontend/tests/groups/groups-page.test.tsx` (`<App/>`): list, empty, invitations with join, decline and a full group; form by keyboard, limits, refusal keeps the input.
- `frontend/tests/groups/group-page.test.tsx`: each block loading, filled, empty and failing alone; room closed and open; opening goes to the preview and joins nothing; no sentence about content of the session; the tools as owner, moderator and member, and every refusal; making and unmaking a moderator; the line about admins in the form, at the room button and on the join screen; two clicks send once.
- `frontend/tests/groups/join-link.test.tsx`: logged out through login and through register; member already; each code; the code in no storage and no console; nothing sent before the click.
- `frontend/tests/groups/live.test.tsx`: `group:changed`, a reconnect, removed on the page and elsewhere, new owner and a lost moderator role with an open dialog, `left_group` in the room.
- `frontend/e2e/groups.spec.ts`: create, link, second person joins, owner's tools, leave, by keyboard at 1440 px and at 375 px; axe and overflow on page, dialogs, menus, join screen; contrast of all 8 colours.

**Allowed edits to existing tests, all in `test(038)`**
- `tests/helpers/**` and `e2e/helpers/**`: group endpoints and events.
- The number of entries in Sidebar and mobile bar; error table rows; import paths of the two moved files.
- Baselines that may be regenerated in the `feat(038)` commit: `03` to `10` in `flows.spec.ts-snapshots/` and all in `ui-look.spec.ts-snapshots/`, for the new Sidebar entry only. Attach before and after.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`
- Never: write a sentence about what happened in a session; show a number that was not received; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- None.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 033, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/groups.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/038/`. Browsers A, B, C, each its own session.
1. A creates "DSA Club" with an icon and a colour -> its page, honest empty blocks. Save `group-empty.png`.
2. A creates a link; B, logged out, opens it -> register -> join screen, no onboarding -> Join -> the page, no code in the URL. Save `join.png`. A sees B appear without a reload.
3. A invites C by username -> C sees the invitation on `/groups` -> Join.
4. A stranger D opens `/groups/<id>` -> "This group does not exist, or you are not in it."; the network answer holds no name.
5. A opens the study room -> preview -> joins; B sees "Open", "1 person online" within 5 s, goes in without an invite. D opens the room's link -> only "This room is private. You need an invite link."
6. A and B set goals, run a 1-minute focus timer (as in 030, flow 3) and leave. Move the stays back with SQL in the local test database so that they overlap by 11 minutes, before the last one leaves -> last session shows the same numbers as B's session summary, the streak says "1 week in a row". C, who was not there, sees the same. Save `group-filled.png`.
7. A removes B while B is in the room -> B is out with the message, sees no group; the old link says it no longer works. Save `removed.png`.
8. A makes C a moderator -> C has "Invite" and may remove members, but sees no "Edit group" and no menu at A. Save `moderator.png`. A hands over to C -> C has the owner's tools at once. A leaves; C leaves -> the group is gone, and A's dashboard minutes are unchanged.
9. Flows 1, 2 and 6 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Screenshot paths; before and after of regenerated baselines, if any
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
