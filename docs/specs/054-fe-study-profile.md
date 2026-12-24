---
area: fe
depends_on: [051, 052, 053]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 054: Study profile: desk, achievements and share links (frontend)

## Goal
A learner arranges the desk with what they earned, sees which achievements there are, and shares a chosen few with a link that works without an account (insights S5, S9, E8, E20).

## Three rules above the rest
1. **Before something becomes visible, the page says to whom,** and a link is seen exactly as visitors see it before it is made.
2. **Items are decoration.** No "almost", "only 2 more", countdown, "come back", effect or toast. A day without a find is never mentioned.
3. **The share page knows nothing but the answer of `GET /api/shares/:code`.** It asks for nothing else and does not guess why a link does not work.

## Acceptance criteria

### Desk on Profile
- [ ] "Virtual Desk" (030) is replaced by "Desk": the six places of `slots`, in order, each with emoji and name, or "Empty". Emoji are hidden from screen readers, the name is not.
- [ ] **Each place is a button that opens a menu; there is no dragging.** The menu lists the items I have (found ones and `isMine`), with "On place 4" at one that stands elsewhere, the current one marked, and "Take it off" if the place is taken. Mouse, touch and keyboard use the same way.
- [ ] Picking an item puts it there. If it stood on another place, the two places swap, so an item is never there twice. The current item changes nothing and sends nothing.
- [ ] The accessible name says place and content: "Place 3 of 6: Mug" / "Place 3 of 6: empty". After a change focus is on the same place and a polite status says: "Mug is on place 3 now." / "Place 3 is empty now." / "Mug and Globe changed places."
- [ ] Each change is one `PUT` with all six places. Until the answer the desk shows the old state, and the places do not open. `INVALID_INPUT`: "This could not be saved. Your desk was loaded again."
- [ ] No items yet: the menu says "You have no items yet."
- [ ] Below: "Items are decoration. They cannot be bought and give no advantage."

### Items
- [ ] **From achievements:** all of `badgeItems`; mine with "Yours", the others with "With 5 achievements". Never how many are missing.
- [ ] **Surprise items:** `found`, newest first, with emoji, name and "Found on 24 Dec 2026". A new find simply stands first; nothing announces it. None: "None found yet."
- [ ] Beside the switch "Surprise items", always visible while it is on: "Once a day, when you complete a focus timer, there is a 1 in 3 chance to find an item you don't have yet. 5 are left." (numbers from `oneIn` and `left`). At `left: 0`: "You have found all of them." Off: "Off. What you found stays yours."

### Who sees the desk
- [ ] The card says "Only you see your desk." or "Your desk is on your page.", with "What I share".
- [ ] "What I share" (046) gets the switch "My desk": "Everyone with an account can see the six places on your page, except people you don't let follow you. They don't see your other items or when you got them. It works while you share at least one thing above." It behaves like the others there.
- [ ] Under it one line: "Links you made for people without an account are on your Profile." with a link.
- [ ] On the person page: `desk` as "Desk" with the same places, not clickable, empty ones not read out. `desk: null`: nothing in its place, no heading, no hint. My own page shows what the answer holds.

### Achievements on Profile
- [ ] The section of 030 (earned: name, description, rarity, date) gets below it "Not earned yet", folded at first: name, description and rarity of `open`, in the order received. No bar, number or percentage. `open` empty: the part is not there.

### Share links on Profile
- [ ] A section "Share links" with "New link" and my links, newest first: what it shows in words ("Goal Getter, 7-Day Streak, study time 12 h 5 min, with your name"), "Made on <date>", "Copy link", "Open" (new tab, `noopener noreferrer`) and "Take back". Empty: "No links yet. A link shows achievements or numbers you choose to people without an account."
- [ ] "Take back" asks first: "The link stops working at once for everyone. Copies and screenshots stay. This cannot be undone." Then the row goes, and focus moves to the next row or to "New link".
- [ ] With 10 links "New link" is disabled with "You have 10 links, the most possible. Take one back first." `SHARE_LIMIT` says the same and loads the list again.

### Making a link
- [ ] A dialog with checkboxes, all off at first: my name, each earned achievement, "Study time", "Focus time", "Current streak". The three numbers show my value of now. At the two times: "All your rooms together, private ones too."
- [ ] Name: "Your display name. If you change it, the link shows the new one." Without a display name, or if it equals the username, the checkbox is disabled: "Add a display name that is not your username first."
- [ ] **Preview**, always in the dialog, headed "This is what visitors see": the same component as on the share page, filled from the choice. Before anything but the name is ticked: "Choose at least one achievement or number." and "Make link" is disabled.
- [ ] Above the button: "Anyone with the link can see this without an account, until you take it back. A copy or screenshot stays. The numbers are those of today and don't change." and "Rooms, groups, goals, questions, your picture and your username are never in it."
- [ ] Opening the dialog loads the numbers again. If that fails, the three are disabled with "Could not load your numbers. Try again."; achievements still work.
- [ ] After "Make link" the dialog shows the `share` of the answer with the link, "Copy link" (clipboard fallback of 029) and "Done". The server's numbers count: if one differs from the preview, the new one is shown. A refusal keeps the choice.
- [ ] Two clicks make one link. The address is `<origin>/share/<code>`; the code is in no storage and no console line.

### The share page (`/share/:code`)
- [ ] It works signed out and signed in, looks the same for both, for the owner too, and has no Sidebar, Topbar or name of the reader. **It sends one request, `GET /api/shares/:code`, without cookies:** no refresh, no `me`, no socket, no picture from outside.
- [ ] It shows the Nexus mark, "<name> on Nexus" or, with `name: null`, "A learner on Nexus", then only what is not `null`: achievements with name, description and rarity; "Study time 12 h 5 min"; "Focus time 8 h"; "Streak: 7 days in a row" (1: "1 day"); and "As of 24 December 2026. Measured by Nexus in study rooms." Nothing says that something was left out. The day of `asOf` is the same in every time zone.
- [ ] One link, "What is Nexus?", to `/`. No prompt to register and no button.
- [ ] `SHARE_NOT_FOUND`: "This link does not exist." and the link to `/`, nothing else, whatever the code looks like. `RATE_LIMITED`: "Too many requests. Wait a minute and try again." Anything else: "Could not load this. Try again."
- [ ] It loads again on focus; if the answer is then `SHARE_NOT_FOUND`, what was shown is gone from the page.
- [ ] In every state, loading and errors too, the page has `<meta name="robots" content="noindex, nofollow">` and `<meta name="referrer" content="no-referrer">`. Leaving it removes both; no other page has them. The page title stays "Nexus" and holds no name.
- [ ] A name like `<img onerror>` or `**x**` shows as typed.

### Delete account (030)
- [ ] The dialog also says: "Your desk is erased and your share links stop working."

### Quality
- [ ] Desk, items, achievements, links: each has its own loading state without digits or invented items, and its own "Could not load this. Try again."; the desk loads again on focus and when Profile opens. Dates and numbers only from a loaded answer.
- [ ] A name of 100 characters without spaces, 10 achievements in one link, 10 links and all 12 items: nothing overflows at 375, 768 and 1440 px, dialog and share page included.
- [ ] Controls are at least 44 px high and work by keyboard; buttons in rows say which link they belong to; dialogs and menus give focus back; axe is clean in every state; reduced motion is respected. `architecture.test.ts`, `style-rules.test.ts` and lint pass unchanged.
- [ ] Style guide: at most one filled primary per screen (a dialog counts alone), no card in a card. The desk is a grid of 3 by 2 where six in a row would be under 44 px.

## Design
```
features/profile/       Desk, DeskPlaces (also read-only), DeskItems, desk.ts (ownedItems, place), OpenAchievements;
                        VirtualDesk and VIRTUAL_DESK_ITEMS go
features/share-links/   ShareCard, ShareLinks, NewShareDialog, shares.ts (previewOf, canMake, describe), index.ts
pages/SharedAchievements.tsx, pages/{Profile,Person,Settings}.tsx
services/{userService,shareService}.ts
```
- **The share page stands outside the session:** in `App.tsx` a route `/share/:code` inside `AppProviders`, before `SessionProvider` and everything else that connects. Inside the app no link opens it in the same tab, so it never ends a stay in a room.
- Its request uses `lib/http.ts` with `credentials: 'omit'` and `skipAuthRetry: true`; its query has `gcTime: 0` and a key outside `['me']`. On an error it shows the error, not old `data`.
- The two `<meta>` are rendered by the page itself; React 19 moves them into the head. No library.
- `asOf` is a date text: format its parts, do not go through the browser's time zone.
- Keys `['me','desk']`, `['me','shares']`. The answer of `PUT desk` goes into the query. The switch in Settings also invalidates `['social']`.
- `place(slots, index, key | null)` is pure and gives the six keys, with the swap.
- `pages/Person.tsx` puts `DeskPlaces` into the person page; `features/social` does not import `features/profile`.
- Commit in this order: desk and items, visibility and person page, achievements, share page, making links.

## Decisions (Opus's call, override if wrong)
- **A menu per place, no drag and drop.** One way that works for mouse, touch, keyboard and screen reader, with a component we have. Dragging would come on top of it and add nothing.
- **Saved at once, no "Save" button.** A change is one pick, and undone by another.
- **The app keeps saying "achievements".** Dashboard, Profile, feed and settings use that word; "badge" would be a second name for the same thing.
- **The desk switch is in "What I share"** (046: one place says who sees what). The switch for surprises is at the desk, because it concerns nobody else and belongs beside the odds.
- **A new find gets no "new" mark.** The date tells it, and a mark would need to be stored.
- **Links are on Profile,** next to what they show; there one also sees them all to take them back.
- **"This link does not exist." for every wrong code,** as asked; the contract forbids guessing.
- **The preview is built in the browser,** because the API makes no drafts. It uses the visitor's component, and the made link shows the server's answer.
- **Known limits:** `noindex` is set by script, so a crawler that runs no scripts sees only the empty shell without a name; whoever hosts the frontend should also send `X-Robots-Tag: noindex` for `/share/*`. Chat apps show no preview card (052).

## Scope
- May edit: `frontend/src/features/profile/**`, `frontend/src/features/share-links/**` (new), `frontend/src/features/social/**` (the switch and the line), `frontend/src/features/settings/**` (the sentence), `frontend/src/pages/SharedAchievements.tsx` (new), `frontend/src/pages/{Profile,Person,Settings}.tsx`, `frontend/src/services/shareService.ts` (new), `frontend/src/services/{userService,queries}.ts`, `frontend/src/App.tsx`, `frontend/src/app/**`, `frontend/src/components/ui/**` (missing variants only), `frontend/src/lib/errors.ts`, `frontend/src/types/ui.ts`, `artifacts/screenshots/054/**`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `frontend/index.html`, `packages/**`, `backend/**`, `docs/**`, other features and pages; LinkedIn, PDF, 3D, pictures to download

## Tests (written test-first by the area worker)
Worker commits `test(054)` red first; tests are read-only after that commit, except the baselines below. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/profile/desk-rules.test.ts`: `place` for empty, taken, swap with a taken and an empty place, take off, same item; owned items; `previewOf` for each tick alone, all, no display name, one equal to the username; `canMake` with nothing and with only the name; `describe`.
- `frontend/tests/profile/desk.test.tsx` (`<App/>`): place, swap, take off by keyboard and by click with status and focus; the exact body of each `PUT`; refusal; double click; no items, all items; `left` at 5 and 0; switch on, off, refused; no text about a miss, "almost" or a missing number in any state; failing alone.
- `frontend/tests/profile/desk-visibility.test.tsx`: the switch in Settings; the person page with a desk, and with `null` the same HTML as before this spec; my own page.
- `frontend/tests/profile/open-achievements.test.tsx`: folded, open, none left.
- `frontend/tests/share/share-links.test.tsx`: list, empty, 10 links; every tick in the preview; **preview and share page give the same HTML for the same `Share`**; numbers failing; another number in the answer; limit; take back with focus; copy fallback; the code in no storage and no console.
- `frontend/tests/share/share-page.test.tsx` (`<App/>`): signed out and with a session cookie: the same HTML and exactly one request, no socket; each field `null` alone; not found, malformed, limited, failed; gone on focus; both `<meta>` in every state and gone after leaving; `asOf` in `America/Los_Angeles` and `Pacific/Auckland`; markup as text.
- `frontend/e2e/study-profile.spec.ts`: arrange the desk with keyboard only and with touch only; make, open signed out, take back, open again; at 1440 px and at 375 px; axe and overflow at 375, 768 and 1440 on every state, menu and dialog, with the long data; on the share page no request to another host than app and API.

**Allowed edits to existing tests, all in `test(054)`**
- Helpers and fixtures: desk, shares, `open`, `desk: null`, all empty by default. New data goes into `tests/helpers/profile.ts` and `e2e/helpers/profile.ts`.
- What tests say about "Virtual Desk" and its four items; the new sections on Profile; one more switch and line in "What I share"; one more line in the delete dialog.
- `e2e/shots.spec.ts`: `profile`, `profile-desk-menu`, `share-dialog`, `share-made`, `share-page`, `share-gone`, `person-desk`, the first and `share-page` also empty and long.
- Baselines that may be regenerated in the `feat(054)` commit: `05-profile` in `flows.spec.ts-snapshots/` and `edit-profile` in `ui-look.spec.ts-snapshots/`. Attach before and after.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; open the shots and fill in the checklist; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`, another text about who sees what or about the odds
- Never: show anything on the share page that is not in its answer; send a token or cookie from it; announce a find or a miss; store or log a share code; use `dangerouslySetInnerHTML`; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Should the share page invite people to register? Default: no, only the link "What is Nexus?".

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/profile tests/share`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Shots: `cd frontend && SHOTS_DIR=../artifacts/screenshots/054 npx playwright test e2e/shots.spec.ts` (do not commit `html/`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 052, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/study-profile.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/054/`. A is the learner, B another user, V a browser without an account.
1. A new user opens Profile -> empty desk, no items, no links, the list of achievements to earn. Save `profile-empty.png`.
2. Give A 5 achievements and two found items with SQL -> A places three items by keyboard, swaps two, takes one off, presses F5 -> the same. Save `desk.png`.
3. B opens A's page -> no desk. A switches on "My desk", sharing nothing else -> still none for B. A also shares "Goals reached" -> B sees the places and nothing else of the items. Save `person-desk.png`.
4. A completes a 1-minute focus timer and opens Profile -> no toast; the desk matches `GET /api/users/desk`, and nothing on the page mentions a draw. Switch surprises off -> stays off after F5.
5. A makes a link with name, one achievement and study time -> V opens it: the same as the preview, one API request, no cookie sent, no other host. Save `share-dialog.png`, `share-page.png`.
6. A studies more -> V still sees the old number. A changes the display name -> V sees the new one.
7. A takes the link back -> V changes focus -> "This link does not exist.", the same for `/share/abc`. Save `share-gone.png`.
8. Flows 2, 3, 5 and 7 at 375x812 with touch. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The list of requests of the share page, signed out and signed in, and its `<head>`
- The diff of existing test files, showing only the allowed edits
- Shot paths at the three sizes, the checklist per screen, and the honest weak points; before and after of regenerated baselines
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
