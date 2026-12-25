---
area: fe
depends_on: ["046", "049", "050", "058"]
parallel_with: ["048", "054"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, frontend/docs/style-guide.md]
---

# Spec 053: Weekly goal, challenge and ranking among friends (frontend)

## Goal
A group sees its shared week and can agree on a friendly challenge with another group (insight E7), and friends who all want it see who focused most this week (S8). How things are measured and who sees what is said on the page.

**Beside 048 and 054.** 053 needs no code of either and shares no source and no existing test file with them, so all three can be built at once, each in its own worktree. Kept apart on purpose: challenge texts go into `features/groups/texts.ts`, not `lib/errors.ts`; screenshots come from this spec's own e2e files, not `e2e/shots.spec.ts`; `features/social/{rules.ts,FeedPost.tsx,FeedItem.tsx}`, `app/**`, `Sidebar`, `CommunityNav`, `types/ui.ts`, `tests/helpers/{app.tsx,fetch-stub.ts}` and `e2e/helpers/mock-api.ts` stay untouched. 048 and 053 both run `tests/social/leftovers.test.tsx` and `e2e/people.spec.ts`; only 053 may change them.

## Three rules above the rest
1. **No pressure.** No countdown, "time left", "still missing", "hurry", "you will lose", "last", flame, medal, confetti or red for the side with less. A lost challenge looks like a won one: same layout, colours and size.
2. **Say what is measured:** "timer time together", never "effort", "work" or "score". Every number comes from a loaded answer.
3. **Say nothing about others that the answer does not hold:** no guess who studied, who is not ranked, how many take part, or why someone or a group is missing (suspended, removed, deleted, switched off). Codes and flags decide, never `message`.

## Acceptance criteria

### Where it is
- [ ] No new route and no new Sidebar entry. In the About part of the group page two cards, "This week" and "Challenge", between "Study room" and "Members". `/people` gets a fifth tab, "Ranking" (`?tab=ranking`), after "Followers".
- [ ] With five tabs at 375 px the page does not scroll sideways. The row of tabs scrolls within itself, and the current tab is brought into view, also on opening the address.

"Owner" is `role: 'owner'`. A moderator sees and may do here what a member does.

### This week (every member)
- [ ] "3 h 20 min of timer time together" (`formatMinutes`); with a goal also "of 10 h", a bar that stops at full, and at or above the goal the text "Goal reached." Everything is readable without the bar.
- [ ] The dates in the `timeZone` of the answer, last day included (`endsAt` is exclusive): "Mon 21 Dec to Sun 27 Dec, Asia/Ho_Chi_Minh".
- [ ] Always visible: "This is the time a completed focus timer ran in your group's room while at least two members were there. It is time on the clock: 25 minutes with two people or with ten are both 25 minutes. Nobody's own minutes are shown."
- [ ] No goal: member "No weekly goal. The owner can set one."; owner the button "Set a weekly goal".
- [ ] Owner, with a goal: "Change goal". The dialog has one field, "Minutes per week" (whole number, 30 to 2400), below it the same in hours ("That is 10 h.") and "It stays for the following weeks until you change it."; "Save", "Cancel", and "Remove goal" if there is one. Otherwise "Enter a whole number from 30 to 2400." at the field, and nothing is sent.

### Challenge (every member)
- [ ] Always visible under the heading: "Two groups compare their timer time together for 7 days. At most 4 hours count per 24 hours. It measures the timer, not how hard anyone works."
- [ ] **Running:** "Runs from <startsAt> to <endsAt>" (day and time on my clock, "Mon 21 Dec, 18:30"). Two rows, ours first whoever has more, each with `GroupLogo`, name and its `minutes`. Then "Both totals are from <asOf>. They are updated once a day, so nobody can tell when the other group studies."
- [ ] While `asOf` equals `startsAt`, "The first totals come 24 hours after the start." stands in place of both numbers and the line about totals.
- [ ] `ourMinutesNow` stands apart below the rows: "Your group so far: 4 h 5 min. Only your group sees this."
- [ ] **Ended:** "Ran from <startsAt> to <endsAt>", the same rows with both totals, and the sentence. **Stopped:** "Started <startsAt>" (`endsAt` is not when it was stopped), the rows with "Both totals are from <asOf>.", and the sentence.

| State | Text |
|---|---|
| `won` | "Your group had more timer time together in these 7 days." |
| `lost` | "<them> had more timer time together in these 7 days. Your group studied together for <our minutes>." (at 0 without the second sentence) |
| `tie` | "Both groups had the same timer time together." At 0 to 0: "Neither group completed a timer together in these 7 days." |
| `stopped` | "This challenge was stopped early, so there is no result." With `asOf` equal to `startsAt` no totals |

- [ ] `challenge: null`: "No challenge right now." and for non-owners "The owner can agree on one with another group." This is also all that is said when the other group no longer exists.

### Challenge (owner)
- [ ] While none is running, also below an ended one: "Invite a group" and "I have a code".
- [ ] **Invite a group** opens a dialog that says before anything is made: "You get a code to pass on yourself. Whoever has it and owns a group can see your group's name and logo. If they accept, the challenge starts at once, and their group sees your total once a day. They never see your members, your goal, or who studied when." Then "Make a code".
- [ ] With a `link`: the code in the copy field (`CopyLinkField`), "Works until <date> for one group.", "Copy code" (toast "Code copied") and "Withdraw".
- [ ] **I have a code:** a field "Challenge code" and "Continue", then the preview with logo and name: "<name> would like a challenge with <my group>." and "It starts now and ends in 7 days. Both groups see each other's name, logo and one total a day. No members, no goals, not who studied when. Either owner can stop it at any time." Buttons "Start challenge" and "Not now". Nothing starts without that click; "Not now" closes and sends nothing.
- [ ] Spaces around a pasted code are dropped. A pasted code is in no address of the app, no storage, no console line and no query cache. (My own code is in the owner's challenge query with `gcTime: 0`, like the invite link. The API call of the preview carries the code, as the contract has it.)
- [ ] **Stop challenge** (while running) asks first: "It ends now for both groups, without a result. This cannot be undone."
- [ ] Refusals, at the control, what was typed stays: `CHALLENGE_INVALID` and `INVALID_INPUT` "This code does not work. Ask the other group for a new one."; `INVALID_TARGET` "This is your own group's code. Give it to another group."; `CHALLENGE_RUNNING` "Your group is in a challenge already."; `INVALID_STATE` "There is no challenge running."; `NOT_OWNER` "Only the owner can do this." Every refusal loads the block again.

### Ranking tab
- [ ] **Off:** "Compare focus time with friends who also want it. Friends are people who follow each other. It is off until you switch it on." with a link "What I share" to `/settings#sharing`. Nothing about who takes part.
- [ ] **On:** first "Your focus time this week: 3 h 5 min", with "You are in place 2." only if `me.place` is set. Without a place: no word about it.
- [ ] Then `top` as an ordered list in the order received: picture, name (leads to the person's page), "Place 1", minutes, and "You" on mine. Equal places have the same number. Places differ by number only.
- [ ] `top` empty: "No places this week yet. They show up when at least two people in this ranking have completed a focus timer, in any room, and the session has ended."
- [ ] Below, always when on: "Only places 1 to 3 are shown. What counts: completed focus timers in all rooms, private and group rooms too, after the session has ended, at most 4 hours a day. Friends see only the total, never where." and "This week: Mon 21 Dec to Sun 27 Dec. It starts for everyone on Monday 00:00 UTC." (dates in UTC)

### The switch (in "What I share", `SharingSettings`)
- [ ] A sixth switch after "Suggest me to others", "Ranking among friends", with: "Friends who also switched this on can see your name, picture and focus minutes of this week if you are in places 1 to 3. You see theirs. Friends are people who follow each other." / "Time in all rooms counts, private and group rooms too, from the moment you switch it on and after a session has ended, at most 4 hours a day. The week starts on Monday 00:00 UTC. Friends see only the total, never where. They can tell from it that you studied, also when it was in private." / "Switch it off and you are gone from it at once; switch it on again and you start at 0. It works on its own, whatever you share above."
- [ ] It behaves like "Suggest me to others": own load and own failure, busy, the server's value, no position before the first answer, one request for two clicks. It changes no other switch.

### Quality
- [ ] `group:changed` and a reconnect load both cards again (`reloadGroups`, nothing new needed). An open dialog keeps what was typed.
- [ ] Each card has its own loading state without digits and its own "Could not load this."; one failing does not hide another. A failed reload hides the old numbers.
- [ ] Group names of 60 characters, person names of 100 without spaces, 40 h and `top` with 6 people: nothing overflows at 375, 768, 1024 and 1440 px. A cut name has the full one in `title`.
- [ ] Controls are at least 44 px high and work by keyboard; axe is clean in every state; reduced motion is respected. `architecture.test.ts` and `style-rules.test.ts` pass unchanged.

## Design note
**Files.** A `.tsx` in `features/` may not import `services/` or react-query (rule h), so queries live in hooks.
```
features/groups/  WeekGoal.tsx (card + goal dialog)  Challenge.tsx (card + stop question)
                  ChallengeDialogs.tsx (make a code; use a code)
                  useWeekAndChallenge.ts (useGroupWeek, useGroupChallenge)
                  challenge.ts (outcomeText, showTotals, parseGoal)  texts.ts (+ challengeErrorText)
features/social/  Ranking.tsx  state/useRanking.ts  state/useSharing.ts + SharingSettings.tsx (key 'ranking')
services/         groupService.ts, socialService.ts (calls, query options)
lib/date.ts       formatWeek(startsAt, endsAt, timeZone), formatMoment(iso), msUntil(iso)
```
**Reuse.** `Card`, `BlockTitle` (icons `CalendarDays`, `Handshake`), `GreyLine`, `PartFailed`, `PartStatus`, `GroupLogo` `sm`, `useGroupCommands` (one instance per card), `Dialog`, `ConfirmDialog`, `Input`, `Label`, `CopyLinkField`/`useCopyLink`, `formatMinutes` and `LoadFailed` from `features/progress`, `PersonRow`, `RowsSkeleton`, `LINK_BUTTON`, `Switch`, `formatDateLabel`. The bar is the one of `TopicMinutes` (`h-2`, `bg-surface-3`, `bg-primary`, `aria-hidden`).
**Layout.** 1440 and 1024: both cards in the 352 px column of `pages/Group.tsx` (`aboutNode`), order Study room, This week, Challenge, Members, Reports. 375 (and below 1024): the same order, full width, in the tab "About"; Chat and Notes do not change. Card: `space-y-4`; big number `text-base font-bold tabular-nums`, dates and state `text-sm text-fg-muted`, rules `text-xs text-fg-muted max-w-prose`. Challenge rows: `divide-line`, logo, name `min-w-0 flex-1 truncate` with `title`, minutes right `shrink-0 tabular-nums`, both rows styled the same. Owner's buttons in `flex flex-wrap gap-3`: "Set a weekly goal" and "Invite a group" `soft`, the rest `secondary`, "Stop challenge" `ghost`; no new `default` button on the page. Ranking: within the `max-w-3xl` of People, one card with my minutes, one card with the list, the rules as plain text below; `PersonRow` gets "Place 1" (mine: "Place 1 · You") as child and the minutes as `action`. The list of tabs in `pages/People.tsx` gets `justify-start overflow-x-auto`, triggers `shrink-0`; on a change of tab the active trigger is scrolled into view (`inline: 'nearest'`, guard for jsdom as in `Settings.tsx`).
**States.**
| State | This week / Challenge | Ranking / switch |
|---|---|---|
| loading | heading, rules and `GreyLine`, no digit, no button | `RowsSkeleton`; a row placeholder in the switches |
| empty | 0 min without a goal / "No challenge right now." | the text for an empty `top`; my own minutes stay |
| failed (also a reload) | `PartFailed` in the card, rules stay | `LoadFailed` instead of the list; `PartMissing` for the switch |
| sending | that button disabled, "Saving...", "Making...", "Checking...", "Starting...", "Withdrawing...", "Stopping..."; field and dialog stay | switch disabled, `aria-busy`, old value |
| week over | the old dates stay with the old number until the new answer replaces both | the same |
| partner gone | `challenge: null`, the empty text, no reason | friend missing from `top`, no reason |
| nobody shares | - | the text for an empty `top` |
| off, or on without `me` yet | - | the off text / the skeleton |

**Focus.** DOM order is reading order. Every heading is `BlockTitle` with a ref (`tabIndex -1`). A dialog opens on its first field or button; closing returns to the opener, or to the card's heading if the opener is gone.
- Goal saved or removed: the one button whose label changes. Goal refused: the field, tied by `aria-describedby`.
- Code made: "Copy code". Withdrawn: "Make a code". Copy refused by the browser: the field, selected (`CopyLinkField` does it).
- Preview loaded: its first paragraph (`tabIndex -1`), then "Not now", then "Start challenge". A refused code, also at "Start challenge": back to the field with the code in it.
- Started or stopped: the heading "Challenge". Each card has one `role="status"` line (`text-sm text-fg-muted empty:sr-only`): "Goal saved.", "Goal removed.", "Challenge started.", "Challenge stopped."; the code dialog says "Code withdrawn." itself.

**Races, and what wins.** The server's newest answer, always.
- Action against an older load: inside the `call` given to `useGroupCommands.run`, await `cancelQueries` of that key and write the answer (`week`, `challenge`, `link`); `run` then reloads all groups, after an error too. The switch does the same in `useSharing`: cancel, write `{ on, me: null, top: [] }` into the ranking, invalidate `['social']`.
- Week change: nobody computes a week in the browser. `refetchInterval: (query) => msUntil(...)` with `week.endsAt` for the group week and the ranking (Monday 00:00 UTC), and `asOf` + 24 h + 60 s for a running challenge, else `false`. `msUntil` never returns less than 60 000, so a clock that is ahead does not ask in a loop. A goal saved across the change counts for the new week.
- Two owners at once: both accept or both stop; the second is refused and reloads. While no command of mine runs, a dialog whose ground is gone closes, and the status line says why: "Your role in this group has changed.", "Your group is in a challenge now." (both code dialogs), "This challenge is over." (stop question). As in `useGroupTools`: judge only when `busyKey` is null, and close on my own success in the same turn.
- The code was used or withdrawn between preview and start: the refusal at the field. An answer that comes after its dialog was closed changes nothing on screen except through the reload.
- The same owner in two windows: the last saved goal wins, and an open dialog keeps its text.

**Case -> test** (files under `frontend/tests/`)
| Case | Test |
|---|---|
| outcome table, totals shown or not, goal 29/30/2400/2401/empty/30.5 | `groups/challenge-rules.test.ts` |
| week dates in two zones, over a clock change and a year's end; `msUntil` in the past | `unit/date-week.test.ts` |
| goal: roles, reached, set, change, remove, refused, lost answer, older load | `groups/week-goal.test.tsx` |
| card alone loading or failing; week over; new totals | `groups/week-goal.test.tsx`, `groups/challenge.test.tsx` |
| each challenge state; won and lost differ only in words and numbers; rule 1 words | `groups/challenge.test.tsx` |
| make, copy, withdraw, preview, start, stop, refusals, focus, double click | `groups/challenge-owner.test.tsx` |
| dialog open while the role, the challenge or the code changes; no code left behind | `groups/challenge-owner.test.tsx` |
| off, on, place or none, ties, empty, failed, week over | `social/ranking.test.tsx` |
| the switch: failure alone, busy, refused, older load, the others untouched | `social/ranking-switch.test.tsx` |
| keyboard, axe, overflow, tabs at 375 | `../e2e/group-challenge.spec.ts`, `../e2e/ranking.spec.ts` |

## Order of work
Each piece: `test(053)` red, then `feat(053)`, green on its own. Look at its screenshots before the next one.
1. **This week and the goal** (both insights): `formatWeek`, `msUntil`, service, `WeekGoal`, the helpers and outdated group tests. Both group endpoints get their defaults in the helpers here.
2. **The challenge as every member sees it:** `challenge.ts`, `formatMoment`, `Challenge`.
3. **The owner's tools:** code, preview, start, stop; `e2e/group-challenge.spec.ts` for pieces 1 to 3. E7 is complete here.
4. **Ranking and its switch:** tab, switch, outdated social tests, `e2e/ranking.spec.ts`. S8 is complete here.

## Decisions (Opus's call, override if wrong)
- **A code to paste, not a link to click.** A link would need a page that asks an owner of several groups which one should play, and would put the code into histories. The contract speaks of a code.
- **"Won" and "lost" are not words on the page.** The sentence states what was measured; the wish was calm.
- **Our group stands first, and no two bars against each other.** The picture does not change with the score and does not look like a race.
- **The goal is typed in minutes** with the hours below: one field, the unit of the API.
- **The ranking's switch is in Settings,** because 046 made that the one place that says who sees what.
- **The switch names private and group rooms** (the user's decision of 2026-12-24 in 050: all rooms count), because the switches above it leave private rooms out.
- **The tab says that only three places are shown, not that the lowest one is left out.** Whoever misses their name should not read a hint in it.
- **A failed reload of the ranking hides the old list, and `gcTime` is 0:** a friend may have switched it off meanwhile.
- **Cut:** "New code" (withdraw and make one does the same); "which is Monday 07:00 for you" (UTC is named); entries in `e2e/shots.spec.ts`; general texts in `lib/errors.ts`; a list of past challenges, counts of wins, a message to the other group (the API has none).
- **Known limit:** crossing 1024 px with a dialog open mounts the cards anew and closes it.

## Scope
- May edit: `frontend/src/features/groups/{WeekGoal,Challenge,ChallengeDialogs}.tsx`, `frontend/src/features/groups/{useWeekAndChallenge,challenge}.ts` (all new), `frontend/src/features/groups/{index,texts}.ts`, `frontend/src/features/social/Ranking.tsx`, `frontend/src/features/social/state/useRanking.ts` (new), `frontend/src/features/social/{SharingSettings.tsx,index.ts,state/useSharing.ts}`, `frontend/src/pages/{Group,People}.tsx`, `frontend/src/services/{groupService,socialService}.ts`, `frontend/src/lib/date.ts`, `frontend/src/components/ui/copy-link.tsx` (only the text of the toast as an optional argument of `useCopyLink`), `artifacts/screenshots/053/**`, the tests below
- Must not touch: any `package.json` or lockfile, any baseline image, `packages/**`, `backend/**`, `docs/**`, `frontend/playwright.config.ts`, everything named under "Beside 048 and 054", other features and pages

## Tests (test first)
Tests of a piece are read-only after its red commit. Fake timers and fixed time zones, no real waiting in Vitest.
- **New:** the files of the table above. In `challenge-owner.test.tsx` also: the pasted code is in no `location`, storage, console call or query key. In `ranking.test.tsx` also: no text says that only public rooms count here, and without a place nothing hints at one.
- **e2e:** both files by keyboard at 1440 and at 375, axe and overflow at 375, 768, 1024 and 1440 with the long data; screenshots at 1440, 1024 and 375: week without goal, with goal, reached; challenge none, first day, running, ended with more, ended with less, stopped; each dialog; ranking off, on, empty, long; the switch.

**Approved edits of existing tests** (in the red commit of the piece; no need to ask)
- `tests/helpers/groups-app.tsx`: `week` (0 min, no goal), `challenge: null`, `link: null` in `GroupServer`, with their GET routes. `e2e/helpers/groups.ts` the same in `GroupWorld` (today it answers an unknown group path with 200 and no `week`, which would crash the card), and `e2e/helpers/group-chat.ts` two default GET answers (today 404).
- `tests/helpers/social.ts` (`defaultSocialRoutes`: ranking off) and `e2e/helpers/social.ts` (state and routes of the ranking).
- `tests/groups/group-page.test.tsx:61`: the headings become `['Study room', 'This week', 'Challenge', 'Members']`.
- `tests/notifications/{bell,toasts,leftovers}.test.tsx`: the two new GET routes of `group-1` beside its streak route.
- `tests/social/people-lists.test.tsx` ("has four tabs"): five, with 'Ranking' at the end.
- `tests/social/sharing.test.tsx` ("shows no switch position while loading"): the ranking is held back and fails too. The test of the switches off at first may name the sixth.
- `tests/social/leftovers.test.tsx:87,98`: 5 and 2 switches instead of 4 and 1, awaited.
- Anywhere in `tests/groups`, `tests/notes`, `e2e/{groups,group-chat,people}.spec.ts`: a query that now finds a second match may be narrowed to its card. The assertion stays the same.
- Any other change to an existing test: ask.

## Contract changes
- None. Do not touch `CONTRACTS.md`. All types are in `@nexus/contracts`: `GroupWeek`, `GroupChallenge`, `ChallengeLink`, `GroupWeekResponse`, `GroupChallengeResponse`, `Ranking`, `RankingResponse`, `RankingSwitchResponse`; the bodies of `weeklyGoalSchema`, `challengeCodeSchema`, `rankingSwitchSchema`.
- **Contract needs:** none.

## Boundaries
- Always: `docs/agents/astra-lead.md`, section "Sol"; the design is above, do not design again; branch on `code`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, another text about what is measured or who sees what
- Never: show a countdown; store or log a pasted code; name or count anyone the answer does not name; invent groups or people; write docs/memory or docs/specs; read a `.env` file; commit secrets; push or merge

## Open questions
- Should the result say "won" and "lost"? Default: no, only which group had more timer time.

## Commands
- `npm ci` at the repo root. Port 3153 (`lsof -nP -iTCP:3153 -sTCP:LISTEN` first); 3100 and 4100 belong to the demo.
- Once, in `frontend/`, untracked, removed at the end: `sed 's/3100/3153/g' playwright.config.ts > playwright.053.config.ts`. In every shell that runs e2e: `export E2E_ORIGIN=http://127.0.0.1:3153` (`e2e/helpers/origin.ts`).
- Test, from `frontend/`: `bash ../scripts/heavy.sh npx vitest run --maxWorkers=2 tests/groups tests/social tests/notifications tests/unit/date-week.test.ts tests/unit/date-label.test.ts tests/unit/architecture.test.ts tests/ui/style-rules.test.ts tests/ui/copy-link.test.tsx tests/room/invites.test.tsx`
- Then: `npm run typecheck && npm run lint`
- e2e, from `frontend/`: `HEAVY_ALONE=1 bash ../scripts/heavy.sh npx playwright test --config playwright.053.config.ts e2e/group-challenge.spec.ts e2e/ranking.spec.ts e2e/groups.spec.ts e2e/group-chat.spec.ts e2e/people.spec.ts`. The last three rewrite older screenshots: commit only `artifacts/screenshots/053/`.
- No whole suite and no build: they run once for the batch after the merge.
- Run by hand against the mocks: the e2e files; there is no mock server to start.

## Playwright
The worker's proof is the two e2e files. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/053/live/`. Stores: a fresh local database `education_online_test_053` (`npm run db:migrate -w backend` first) and Redis DB 10, passed explicitly as in `docs/agents/astra-lead.md` "Always"; `HOST=127.0.0.1 PORT=4000`; the frontend with `VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`. Group 1 has owner A and member B, group 2 owner C and member D. Time is moved with SQL in that database.
1. A sets 600 minutes -> B sees "of 10 h" without a reload. A and B complete a 1-minute timer in the group's room -> after coming back, the minutes match `GET .../week`.
2. A makes a code and pastes it into the own group -> "This is your own group's code." C pastes it -> name and logo of group 1 only, starts -> A and B see it running without a reload.
3. Start moved back by 25 hours -> both totals with their time. End moved into the past -> A and C read their sentences in the same layout. No answer to C or D holds a member, the goal or the id of group 1.
4. A new challenge, C stops it -> both read "stopped early".
5. A and B follow each other and switch on the ranking. A completes two timers in a private room, B one in a public room. While A's session runs, A's minutes stay 0; after both sessions end A has place 1 for both, and B sees the own minutes and no place. B switches it off -> gone for A after coming back to the tab.
6. Flows 2 and 5 at 375x812.

## Evidence required in worker_done (one consolidated report)
- `test(053)` and `feat(053)` SHAs per piece, files changed
- The commands above with pass and fail counts
- The diff of existing test files, showing only the approved edits
- Screenshot paths at the three sizes, and the honest weak points
- Every case without a test, departures, contract needs, what is left

## Failure semantics
Non-zero exit of the test, typecheck or lint command, or a test changed after its red commit = Task failed (not a deliverable).
