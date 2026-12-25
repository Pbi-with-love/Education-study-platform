---
area: fe
depends_on: [046, 051, 052, 058]   # all merged; needs no code of 048 or 053
parallel_with: [048, 053]          # own worktree; the few shared files are under "Shared files"
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 054: Study profile: desk, achievements and share links (frontend)

## Goal
A learner arranges the desk with what they earned, sees which achievements there are, and shares a chosen few with a link that works without an account (insights S5, S9, E8, E20).

## Three rules above the rest
1. **Before something becomes visible, the page says to whom,** and a link is seen as visitors will see it before it is made.
2. **Items are decoration.** No "almost", "only 2 more", countdown, "come back", effect or toast. A day without a find is never mentioned.
3. **The share page knows nothing but the answer of `GET /api/shares/:code`.** It asks for nothing else and never guesses why a link does not work.

## What is there today (checked at eb33cd6)
- `features/profile`: `ProfileCard`, `AchievementsSection`, `VirtualDesk`, `ActivityFeedSection`, `EditProfileModal`, `constants.ts`. `pages/Profile.tsx` owns the queries and the edit form.
- **The edit form already sends only changed fields** (`handleSaveProfile`, test A3 in `tests/app/review-round-1-030.test.tsx`). Keep it so.
- `pages/Person.tsx` renders `PersonView` (046). `SocialProfile.desk` arrives and is not shown yet.
- `components/ui/badge.tsx` `rarityVariant` and `features/profile/constants.ts` `getRarityBadgeVariant` do the same.
- `@nexus/contracts` has `Desk`, `DeskItem`, `Slots`, `DeskResponse`, `OpenAchievement`, `UserAchievementsResponse.open`, `Share`, `ShareLink`, `CreateSharePayload`. There are no types for the answers of the share endpoints: declare those in `shareService.ts`.
- `architecture.test.ts`: a `.tsx` in `features/` may not import `services/`, `lib/http` or TanStack Query unless it is in a `state/` folder. Pages may.
- `refetchOnWindowFocus` of TanStack Query reacts when the tab becomes visible again. That is what "loads again" means below; add no focus listener.

## Acceptance criteria, in five pieces
Each piece is `test(054)` red, then `feat(054)`, and works alone.

### Piece 1: desk and items on Profile (S5, S9, E8)
- [ ] "Virtual Desk" is replaced by the card "Desk": the six places of `slots`, in order, each with emoji and name, or "Empty". Emoji are `aria-hidden`, names are not.
- [ ] Each place is a button that opens a menu; no dragging. The menu lists the items I have (`badgeItems` with `isMine`, then `found`), with "On place 4" at one that stands elsewhere and "Here now" at the current one, and "Take it off" if the place is taken. No items: "You have no items yet."
- [ ] Picking an item puts it there. If it stood elsewhere, the two places swap, so an item is never there twice. The current item sends nothing.
- [ ] Accessible name: "Place 3 of 6: Mug" / "Place 3 of 6: empty". After a change a polite status says "Mug is on place 3 now.", "Place 3 is empty now." or "Mug and Globe changed places." (a swap with an empty place: the first text).
- [ ] Each change is one `PUT /api/users/desk` with all six places as `slots`. Until the answer the old state stays and nothing else in the card can be changed. `INVALID_INPUT`: "This could not be saved. Your desk was loaded again."; else `errorText`.
- [ ] Under the places: "Items are decoration. They cannot be bought and give no advantage."
- [ ] **From achievements:** all `badgeItems`; mine with "Yours", others with "With 5 achievements" (1: "With 1 achievement").
- [ ] **Surprise items:** `found` in the order received: emoji, name, "Found on 24 Dec 2026" (`formatDateLabel`). None: "None found yet."
- [ ] The switch "Surprise items" (`surprisesOn`). On: "Once a day, when you complete a focus timer, there is a 1 in 3 chance to find an item you don't have yet. 5 are left." (`oneIn`, `left`; 1: "1 is left."). `left: 0`: "You have found all of them." Off: "Off. What you found stays yours."
- [ ] One rarity helper: `rarityVariant` of `badge.tsx`; `getRarityBadgeVariant` and its type go. `AchievementsSection` shows its date with `formatDateLabel` ("Earned 15 Dec 2026"); `formatEarnedDate` goes.

### Piece 2: the desk on my page (S9, E20)
- [ ] In the Desk card the switch "Show my desk on my page" (`isVisible`): "Everyone with an account can see the six places, except people you don't let follow you. They don't see your other items or when you got them. It shows only while you share at least one thing." and the link "What I share" to `/settings#sharing`.
- [ ] Person page: with `desk`, a card "Desk" with the same places below the header card, not clickable, empty ones `aria-hidden`. With `desk: null`, while loading or after a failed load: no card, heading or hint. My own page shows what the answer holds.
- [ ] The text of my own page (`personAction` in `features/social/rules.ts`) reads: "This is your page. Everyone with an account can open it. They see your name, username and picture and, while you share something, the two numbers and your desk if you switched it on."

### Piece 3: the share page, `/share/:code` (E20)
- [ ] It works signed out and signed in and looks the same for both, for the owner too: no Sidebar, Topbar or name of the reader. **Its only API request is `GET /api/shares/:code`, with `credentials: 'omit'` and no `Authorization`** (a CORS preflight does not count)**:** no refresh, no `me`, no socket, no picture from outside.
- [ ] It shows the Nexus mark, "<name> on Nexus" or, with `name: null`, "A learner on Nexus", then only what is not `null`: achievements with name, description and rarity; "Study time 12 h 5 min"; "Focus time 8 h"; "Streak 7 days"; and "As of 24 Dec 2026. Measured by Nexus in study rooms." Nothing says that something was left out. The day of `asOf` is the same in every time zone.
- [ ] One link, "What is Nexus?", to `/`. No prompt to register.
- [ ] `SHARE_NOT_FOUND`: "This link does not work." and the link to `/`, the same HTML for every code. `RATE_LIMITED`: "Too many requests. Wait a minute and try again." Anything else: "Could not load this." The last two with "Try again".
- [ ] It loads again when the tab is shown again. After any error, what was shown is gone from the page.
- [ ] In every state, loading and errors too, the page has `<meta name="robots" content="noindex, nofollow">` and `<meta name="referrer" content="no-referrer">`; no other page has them. The title stays "Nexus".
- [ ] A name like `<img onerror>` or `**x**` shows as typed.

### Piece 4: share links on Profile (E20, S9)
- [ ] A card "Share links" with "New link" and my links as received: what it shows in words ("Goal Getter, 7-Day Streak, study time 12 h 5 min, with your name"), "Made on <date>", "Copy link", "Open" (new tab, `noopener noreferrer`), "Take back". Empty: "No links yet. A link shows achievements or numbers you choose to people without an account."
- [ ] Under the list: "Deleting your account ends all links."
- [ ] "Take back" asks first: "The link stops working at once for everyone. Copies and screenshots stay. This cannot be undone."
- [ ] With 10 links "New link" is disabled with "You have 10 links, the most possible. Take one back first." `SHARE_LIMIT` in the dialog says the same and loads the list again.
- [ ] **The dialog "New link"** has checkboxes, all off at first: "My name", each earned achievement, "Study time", "Focus time", "Current streak", the three numbers with my value of now. At the two times: "All your rooms together, private ones too."
- [ ] My name: "Your display name. If you change it, the link shows the new one." Without a display name, or if it equals the username, it is disabled: "Add a display name that is not your username first."
- [ ] **Preview**, always there, headed "This is what visitors see": the component of the share page, filled from the choice. With nothing or only the name ticked: "Choose at least one achievement or number." and "Make link" is disabled.
- [ ] Above the button: "Anyone with the link can see this without an account, until you take it back. A copy or screenshot stays. The numbers are those of today and don't change."
- [ ] Opening the dialog loads the numbers again. If that fails, the three are disabled and count as not ticked: "Could not load your numbers." with "Try again"; achievements still work.
- [ ] After "Make link" the dialog shows the `share` of the answer (the server's numbers count), the address `<origin>/share/<code>`, "Copy link" and "Done". A refusal keeps the choice. Two clicks make one link.
- [ ] The code is in no storage and no console line of ours. After a new display name is saved, the list loads again.

### Piece 5: achievements not earned yet, and the final proof (S5)
- [ ] `AchievementsSection` gets below the earned ones "Not earned yet", folded at first: name, description and rarity of `open`, in the order received. No bar, number or percentage. `open` empty or not loaded: the part is not there.
- [ ] A name of 100 characters without spaces, 10 achievements in one link, 10 links and all 12 items: nothing overflows at 375, 768, 1024 and 1440 px, dialog and share page included.
- [ ] Controls are at least 44 px high and work by keyboard; axe is clean in every state; `architecture.test.ts` and `style-rules.test.ts` pass unchanged. Screenshots and the two baselines.

## Design note
**Look.** Existing components and tokens only, flat 2D. Profile keeps its one `default` button ("Edit Neural Profile"); "New link" is `soft`, the rest `secondary`. No card in a card.

**Layout**
- Profile, 1440 and 1024: left column (352 px) `ProfileCard`, then Desk; right column Topics, Achievements, Share links, Activity Feed. 375: one column, in the same DOM order.
- Desk card, top to bottom: title; places, always `grid grid-cols-3 gap-2` (3 by 2; six in a row are too narrow in 352 px); sentence; divider; "From achievements"; "Surprise items" with switch and list; divider; "Show my desk on my page". Place: `rounded-xl bg-surface-2 min-h-24`, emoji `text-2xl`, name `text-xs`, wraps. Items are rows with `divide-line`: emoji, name, meta text on the right.
- Link row: words and date, below them the three buttons; at 375 they wrap. Words wrap and are never cut.
- Dialog: `DialogContent` as it is (`max-w-md`, scrolls). Order: ticks, preview on `bg-surface-2 rounded-xl p-4`, sentence, "Cancel" and "Make link".
- Share page: `min-h-dvh`, one `Card` of `max-w-xl` in the upper third, `AuthBrandMark` above it, "What is Nexus?" below it. Same at all widths, `p-4` at 375.

**States**
- Loading: grey blocks as on Profile, `aria-hidden`, no digits; share page: spinner with "Loading...". First load failed: `LoadFailed` with the title of the card. A failed reload of desk or links keeps what is there.
- Saving: places and both switches get `aria-disabled` and ignore clicks, **not** `disabled`, or the focus is lost. `ConfirmDialog` and the new dialog block closing while busy.
- Locked item: emoji `opacity-50`, name and "With 5 achievements" in `fg-muted`; not a control. Empty place: "Empty" in `fg-muted`.
- Errors of an action: `role="alert"`, `bg-danger-tint`, in the Desk card above the places, in dialogs above the buttons.

**Focus.** Order is DOM order. Menu closed or item picked: the same place. Dialog open: first enabled checkbox; link made: "Copy link"; closed: "New link", or the title "Share links" (`tabIndex={-1}`) if that is disabled now. Taken back: "Copy link" of the next row, else the previous one, else "New link"; status "The link was taken back." Clipboard refused: `CopyLinkField` in that row or dialog, selected.

**Races**
- Every write: one in flight (a ref, not only state); after the answer `await cancelQueries` of the key, write the server's answer, invalidate the same key. After every error `cancelQueries` and reload too: the server may have saved it. One lock for the whole desk, because slots and switches share one answer.
- A desk write also invalidates `['social']`. `handleSaveProfile`: `await cancelQueries(['me','profile'])` before its write and invalidate `['me','shares']` after it; do **not** invalidate the profile.
- Two tabs: the last `PUT` wins for all six places. A link taken back in another tab: `DELETE` still answers ok.
- Share page: check `isError` before `data`, so an old answer never outlives an error.

**Structure**
```
features/profile/      Desk.tsx, DeskPlaces.tsx (read-only grid; exports the tile Desk uses too), DeskItems.tsx,
                       desk.ts (ownedItems, place), state/useDesk.ts; VirtualDesk.tsx and VIRTUAL_DESK_ITEMS go
features/share-links/  ShareCard.tsx (page, preview, made link), ShareLinks.tsx, NewShareDialog.tsx,
                       shares.ts (previewOf, canMake, describeShare), state/useShareLinks.ts, index.ts
pages/SharedAchievements.tsx; services/shareService.ts (calls, answer types, query options); desk calls in userService/queries
```
- Reuse: `DropdownMenu`, `Switch`, `Card`, `Dialog`, `ConfirmDialog`, `useCopyLink`, `CopyLinkField`, `Badge`, `rarityVariant`, `LoadFailed`, `formatMinutes`, `counted`, `formatDateLabel`, `errorText` with overrides, native `<details>` for the folded part.
- Keys `['me','desk']`, `['me','shares']`, `['share', code]` (`gcTime: 0`). `place(slots, index, key | null)` is pure and returns six keys. `asOf`: `formatDateLabel(asOf + 'T12:00:00')`, local noon, so no zone moves the day; the preview uses today's UTC date. Mount `NewShareDialog` only while open: that loads metrics again by itself.
- `App.tsx`, inside `AppProviders`: a small component with `useMatch('/share/:code')` renders the share page **instead of** `SessionProvider`. "What is Nexus?" is a plain `<a href="/">`: a full load, so no token is ever in memory on the share page. The page renders the two `<meta>`; React 19 moves them into the head.
- `pages/Person.tsx` reads `socialPersonQueryOptions` (same key as `PersonView`, one request) and shows `DeskPlaces`; `features/social` does not import `features/profile`.

| Case | Test |
|---|---|
| place, swap, take off, same item; ticks to preview; `canMake`; words | `tests/profile/desk-rules.test.ts`, `tests/share/share-rules.test.ts` |
| desk by keyboard and click, focus, exact bodies, double click, refusal, late old `GET`, switches, all states | `tests/profile/desk.test.tsx` |
| person page with desk, `null`, failed, own page | `tests/profile/desk-visibility.test.tsx` |
| share page: requests, `null` fields, errors, reload, meta, zones, markup | `tests/share/share-page.test.tsx` |
| list, dialog, limit, take back, copy fallback, numbers failing, other number in the answer | `tests/share/share-links.test.tsx` |
| folded, open, none left | `tests/profile/open-achievements.test.tsx` |
| whole flow, overflow, axe | `e2e/study-profile.spec.ts` |

## Decisions (Opus's call, override if wrong)
- **"Show my desk" is a switch in the Desk card, not in "What I share".** It is saved with the desk, and 053 edits that settings card now. The link leads there.
- **A menu per place, no drag and drop:** one way for mouse, touch, keyboard and screen reader. Saved at once, because a change is undone by another pick.
- **"This link does not work."** instead of "does not exist": the text of the contract, true for a revoked link and an unknown one.
- **The app keeps saying "achievements"** (GLOSSARY, `Badge`).
- **The preview is built in the browser,** because the API makes no drafts; the made link shows the server's answer.
- **Cut from the first version:** the switch and the line in "What I share"; the sentence in the delete dialog (one line under the links instead; the dialog already says that profile and achievements are erased); the long list of what is never in a link (the preview shows what is); a long date format; reload on plain window focus; new entries in `lib/errors.ts` and `types/ui.ts`.
- **Known limits:** `noindex` is set by script, so whoever hosts the frontend should also send `X-Robots-Tag: noindex` for `/share/*`. Chat apps show no preview card (052).

## Scope
- May edit: `frontend/src/features/profile/**`, `frontend/src/features/share-links/**` (new), `frontend/src/features/social/rules.ts` (the one text), `frontend/src/pages/{Profile,Person}.tsx`, `frontend/src/pages/SharedAchievements.tsx` (new), `frontend/src/services/shareService.ts` (new), `frontend/src/services/{userService,queries}.ts`, `frontend/src/App.tsx`, `artifacts/screenshots/054/**`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `frontend/index.html`, `frontend/playwright.config.ts`, `frontend/src/app/**`, `frontend/src/components/**`, `frontend/src/lib/**`, `frontend/src/features/{settings,posts,notes,groups,admin}/**`, `frontend/src/pages/Settings.tsx`, `packages/**`, `backend/**`, `docs/**`; LinkedIn, PDF, 3D, pictures to download

### Shared files
Everything else is disjoint from 048 and 053. Keep these edits to the lines named, so that git merges them.

| File | 054 | Also |
|---|---|---|
| `src/features/social/rules.ts`, `tests/social/{rules.test.ts,person.test.tsx}` | one sentence each | 053 |
| `tests/helpers/fetch-stub.ts`, `e2e/helpers/mock-api.ts` | one import and one line, data in `helpers/profile.ts`; put it at the top of `defaultRoutes`, and before the `/api/users/metrics` branch, not at the end | 048, 053 |
| `e2e/shots.spec.ts` | one new `describe` just before "Screenshots of the admin pages (Spec 056)", not at the end | 048, 053 |

## Tests (written test-first by the area worker)
Per piece `test(054)` red first; a test is read-only after its red commit, except the baselines. Fake timers, no real waiting in Vitest.

**New:** the files of the table above, plus the helpers `tests/helpers/profile.ts` and `e2e/helpers/profile.ts`. Must be in them:
- `desk.test.tsx`: in no state a text about a miss, "almost" or a missing number; desk failing alone while the rest of Profile stays.
- `share-page.test.tsx` through `<App/>`: exactly one request, `credentials` `omit`, no `Authorization`, no socket; the same HTML for an unknown, a revoked and a malformed code; `asOf` in `America/Los_Angeles` and `Pacific/Auckland`; both `<meta>` in every state and on no other page.
- `share-links.test.tsx`: preview and share page have the same text for the same `Share`.
- `e2e/study-profile.spec.ts`: desk by keyboard only; make, open signed out, take back, open again; at 1440 and 375; axe and overflow at 375, 768, 1024 and 1440 with the long data; no request from the share page to a host other than app and API.

**Outdated tests, approved to change, each in the `test(054)` commit of its piece**
- `tests/helpers/fetch-stub.ts` `defaultRoutes` and `e2e/helpers/mock-api.ts`: `GET /api/users/desk` (empty places, no items) and `GET /api/users/shares` (empty).
- `tests/app/profile.test.tsx`: "Virtual Desk" at line 119 becomes the heading "Desk"; at line 216 "Desk" **is** there, because it no longer hangs on the achievements; "Earned Dec 15, 2026" becomes "Earned 15 Dec 2026".
- `tests/app/honest-content.test.tsx` line 268: "Virtual Desk" becomes the heading "Desk".
- `tests/ui/review-round-1.test.tsx`: the `VirtualDesk` import and test become `DeskPlaces` with `grid-cols-3`.
- `tests/social/rules.test.ts` line 35 and `tests/social/person.test.tsx` line 100: the new sentence of my own page.
- Any test with an exact list of the requests of Profile: the two new `GET`s, nothing else.
- `e2e/shots.spec.ts`: `profile-desk`, `profile-desk-menu`, `share-dialog`, `share-made`, `share-page`, `share-gone`, `person-desk`; the first and `share-page` also empty and long.
- Baselines, regenerated in the last `feat(054)` commit: `05-profile` (`flows.spec.ts-snapshots/`) and `edit-profile` (`ui-look.spec.ts-snapshots/`). Attach before and after.
- Runner setup: none.

## Contract changes
- None. Contract needs: none.

## Boundaries
- Always: follow the design note, do not design again; branch on `code`; run the tests of the piece before its `feat` commit; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, a change to an existing test not listed, another baseline that differs, another text about who sees what or about the odds
- Never: show anything on the share page that is not in its answer; send a token or cookie from it; announce a find or a miss; store or log a share code; use `dangerouslySetInnerHTML`; write docs/memory or docs/specs; touch ports 3100 and 4100; read a `.env`; commit secrets; push or merge

## Open questions
- Should the share page invite people to register? Default: no, only the link "What is Nexus?".

## Commands
From the repo root, after `npm ci`. Several test files, builds and e2e go through `scripts/heavy.sh`.
- Once: `lsof -nP -iTCP:3154 -sTCP:LISTEN` (must be free), then `sed 's/3100/3154/g' frontend/playwright.config.ts > frontend/playwright.054.config.ts` (untracked; remove it at the end). In every shell with e2e: `export E2E_ORIGIN=http://127.0.0.1:3154`
- Per piece: `(cd frontend && bash ../scripts/heavy.sh npx vitest run --maxWorkers=2 <files of the piece>)`
- Test, at the end:
  - `npm run lint -w frontend && npm run typecheck -w frontend`
  - `(cd frontend && bash ../scripts/heavy.sh npx vitest run --maxWorkers=2 tests/profile tests/share tests/social tests/app tests/characterization/pages.test.tsx tests/ui/review-round-1.test.tsx tests/ui/style-rules.test.ts tests/unit/architecture.test.ts)` (`tests/app` because `App.tsx` changes)
  - `(cd frontend && HEAVY_ALONE=1 bash ../scripts/heavy.sh npx playwright test --config playwright.054.config.ts e2e/study-profile.spec.ts e2e/flows.spec.ts e2e/ui-look.spec.ts e2e/people.spec.ts)`
- Baselines: the last command with `e2e/flows.spec.ts e2e/ui-look.spec.ts --update-snapshots`; then commit only the two named files and restore any other
- Shots: `(cd frontend && SHOTS_DIR=../artifacts/screenshots/054 SHOTS_ONLY=<names> HEAVY_ALONE=1 bash ../scripts/heavy.sh npx playwright test --config playwright.054.config.ts e2e/shots.spec.ts)`, sizes 1440, 1024 and 375 (`captureSizes` takes them); do not commit `html/`
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4154 npx vite --host 127.0.0.1 --port 3154 --strictPort`
- Run BE (live check only): the `Run` command of spec 052 with `PORT=4154`, `CORS_ORIGIN=http://127.0.0.1:3154`, a fresh local database `education_online_test_054` and Redis database 10, after `npm run db:migrate -w backend` with the same `DATABASE_URL`

## Playwright
The worker's proof is `e2e/study-profile.spec.ts`. With the live backend the **shipper runs these at the Integrate step** on `http://127.0.0.1:3154`, screenshots in `artifacts/screenshots/054/`. A is the learner, B another user, V a browser without an account.
1. A new user opens Profile -> empty desk, no items, no links, the achievements to earn. Save `profile-empty.png`.
2. Give A 5 achievements and two found items with SQL -> A places three items by keyboard, swaps two, takes one off, presses F5 -> the same. Save `desk.png`.
3. A switches on "Show my desk on my page", sharing nothing -> B sees no desk. A shares "Goals reached" -> B sees the places and nothing else of the items. Save `person-desk.png`.
4. A completes a 1-minute focus timer and opens Profile -> no toast, nothing mentions a draw; the desk matches `GET /api/users/desk`. Surprises off -> stays off after F5.
5. A makes a link with name, one achievement and study time -> V opens it: the same as the preview, one API request, no cookie, no other host. Save `share-dialog.png`, `share-page.png`.
6. A studies more -> V still sees the old number. A changes the display name -> V sees the new one.
7. A takes the link back -> V reloads -> "This link does not work.", the same for `/share/abc`. Save `share-gone.png`.
8. Flows 2, 3, 5 and 7 at 375x812 with touch. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed; the SHAs of `test(054)` and `feat(054)` per piece; the commands with pass and fail counts
- The requests of the share page, signed out and signed in, and its `<head>`
- The diff of existing test files, showing only the approved edits; before and after of the two baselines
- Screenshot paths at 1440, 1024 and 375, and the honest weak points
- Every case without a test, departures from this spec, contract needs, what is left

## Failure semantics
Non-zero test exit or a test changed after its red commit (other than the listed baselines) = Task failed (not a deliverable).
