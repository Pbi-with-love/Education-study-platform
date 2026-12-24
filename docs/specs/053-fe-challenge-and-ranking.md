---
area: fe
depends_on: [048, 049, 050]
parallel_with: [052]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 053: Weekly goal, challenge and ranking among friends (frontend)

## Goal
A group sees its shared week and can agree on a friendly challenge with another group (insight E7), and friends who all want it see who focused most this week (S8). How things are measured and who sees what is said on the page.

## Three rules above the rest
1. **No pressure.** No countdown, "time left", "still missing", "hurry", "you will lose", "last", flame, confetti or red for the side with less. A lost challenge looks like a won one: same layout, colours and size.
2. **Say what is measured:** "timer time together", never "effort", "work" or "score". Every number comes from a loaded answer.
3. **Say nothing about others that the answer does not hold:** no guess who studied, who is not ranked, how many take part, or why something is missing. Codes and flags decide, never `message`.

## Acceptance criteria

### Where it is
- [ ] No new Sidebar entry and no new route. In "About" of the group page (039), after the streak: "This week", then "Challenge". `/people` gets a fifth tab, "Ranking" (`?tab=ranking`), after "Followers".
- [ ] With five tabs at 375 px the page does not scroll sideways; the row of tabs may scroll within itself, and the current tab is brought into view.

"Owner" below is `role: 'owner'` of the group (038). A moderator sees and may do here what a member does.

### This week (every member)
- [ ] "3 h 20 min of timer time together" (`formatMinutes`), and with a goal "of 10 h", a bar that stops at full, and at or above the goal the text "Goal reached." The same is readable without the bar.
- [ ] The week as dates in the group's `timeZone`, last day included: "Mon 21 Dec to Sun 27 Dec, Asia/Ho_Chi_Minh".
- [ ] Always visible: "This is the time a completed focus timer ran in your group's room while at least two members were there. It is time on the clock: 25 minutes with two people or with ten are both 25 minutes. Nobody's own minutes are shown."
- [ ] No goal: member "No weekly goal. The owner can set one."; owner the button "Set a weekly goal".
- [ ] Owner, with a goal: "Change goal". The dialog has one field, "Minutes per week" (whole number, 30 to 2400), with the same in hours below ("That is 10 h."), and "It stays for the following weeks until you change it." "Save", and "Remove goal" if there is one. Out of range: the reason at the field, nothing is sent.

### Challenge (every member)
- [ ] The heading has the line: "Two groups compare their timer time together for 7 days. At most 4 hours count per 24 hours. It measures the timer, not how hard anyone works."
- [ ] **Running:** "Runs from <starts> to <ends>" (date and time on my clock). Both groups with logo (038) and name, ours first whoever has more, each with its `minutes`, and "Both totals are from <asOf>. They are updated once a day, so nobody can tell when the other group studies."
- [ ] While `asOf` equals `startsAt`, "The first totals come 24 hours after the start." stands in place of both numbers.
- [ ] `ourMinutesNow` stands apart from the comparison: "Your group so far: 4 h 5 min. Only your group sees this."
- [ ] **Ended or stopped**, with both totals as above and the sentence:

| State | Text |
|---|---|
| `won` | "Your group had more timer time together in these 7 days." |
| `lost` | "<them> had more timer time together in these 7 days. Your group studied together for <our minutes>." (at 0 without the second sentence) |
| `tie` | "Both groups had the same timer time together." At 0 to 0: "Neither group completed a timer together in these 7 days." |
| `stopped` | "This challenge was stopped early, so there is no result." With `asOf` equal to `startsAt` no totals |

- [ ] `challenge: null`: "No challenge right now." and for members "The owner can agree on one with another group."

### Challenge (owner)
- [ ] While none is running, also below an ended one: "Invite a group" and "I have a code".
- [ ] **Invite a group** opens a dialog that says before anything is made: "You get a code to pass on yourself. Whoever has it and owns a group can see your group's name and logo. If they accept, the challenge starts at once, and their group sees your total once a day. They never see your members, your goal, or who studied when." Then "Make a code".
- [ ] With a `link`: the code with "Copy code" (the copy field of 038), "Works until <date> for one group.", "New code" ("The old code stops working.") and "Withdraw".
- [ ] **I have a code:** a field, "Continue", then the preview with logo and name: "<name> would like a challenge with <my group>." and "It starts now and ends in 7 days. Both groups see each other's name, logo and one total a day. No members, no goals, not who studied when. Either owner can stop it at any time." Buttons "Start challenge" and "Not now". Nothing starts without that click, and "Not now" sends nothing.
- [ ] Spaces around a pasted code are dropped. The code is in no URL of the app, no storage, no console line and no query cache.
- [ ] **Stop challenge** (while running) asks first: "It ends now for both groups, without a result. This cannot be undone."
- [ ] Refusals, at the control: `CHALLENGE_INVALID` "This code does not work. Ask the other group for a new one." `INVALID_TARGET` "This is your own group's code. Give it to another group." `CHALLENGE_RUNNING` "Your group is in a challenge already.", `INVALID_STATE` "There is no challenge running.", and `NOT_OWNER` "Only the owner can do this."; the last three load the block again. The typed code stays.

### Ranking tab
- [ ] **Off:** "Compare focus time with friends who also want it. Friends are people who follow each other. It is off until you switch it on." with "What I share". Nothing about who takes part.
- [ ] **On:** first "Your focus time this week: 3 h 5 min", with "You are in place 2." only if `me.place` is set. Without a place: no word about it.
- [ ] Then `top` as a list: place, picture, name (leads to the person's page), minutes, and "You" on mine. Equal places have the same number. Places differ by number, not by colour, medal or size.
- [ ] `top` empty: "No places this week yet. They show up when at least two friends who take part have completed a focus timer, in any room, and the session has ended."
- [ ] Below, always when on: "Only places 1 to 3 are shown. What counts: completed focus timers in all rooms, private and group rooms too, after the session has ended, at most 4 hours a day. Friends see only the total, never where." and "This week: Mon 21 Dec to Sun 27 Dec. It starts for everyone on Monday 00:00 UTC, which is Monday 07:00 for you." (dates in UTC, the last part from `week.startsAt` on my clock)

### The switch (in "What I share", 046)
- [ ] A sixth switch, "Ranking among friends": "Friends who also switched this on can see your name, picture and focus minutes of this week if you are in places 1 to 3. You see theirs. Friends are people who follow each other." and "Time in all rooms counts, private and group rooms too, from the moment you switch it on. Friends see only the total, never where. They can tell from it that you studied, also when it was in private." and "Switch it off and you are gone from it at once; switch it on again and you start at 0." and "It works on its own, whatever you share above."
- [ ] It behaves like the other five (busy, server's value, no position before the first answer, one request for two clicks). It never changes another switch.

### Quality
- [ ] `group:changed` and a reconnect load goal and challenge again; every block loads again on focus and when I come back from the room. An open dialog keeps what was typed; if I am no longer the owner, or a challenge has started, it closes with that reason as a status.
- [ ] Each block has its own loading state without digits and its own "Could not load this. Try again."; one failing does not hide another. After a refusal nothing changes before the server's answer.
- [ ] Group names of 60 characters and person names of 100 without spaces, 40 h 0 min, and `top` with 6 people: nothing overflows at 375, 768 and 1440 px. A cut name has the full one in `title`.
- [ ] Controls are at least 44 px high and work by keyboard; dialogs give focus back; a refusal is tied to its field; a polite status says what happened ("Challenge started.", "Code withdrawn."); axe is clean in every state; reduced motion is respected. `architecture.test.ts`, `style-rules.test.ts` and lint pass unchanged.
- [ ] Style guide: no new primary button on the group page (`soft` for "Invite a group" and "Set a weekly goal", `secondary` for the rest), no card in a card.

## Design
```
features/groups/   WeekGoal, GoalDialog, Challenge, ChallengeCodeDialog, AcceptChallengeDialog,
                   challenge.ts (outcomeText, showTotals, weekDates, goalInput)
features/social/   Ranking, one row in SharingSettings, ranking.ts (weekText)
services/{groupService,socialService}.ts   the new calls and query options
```
- Keys `['groups', id, 'week' | 'challenge']` and `['social','ranking']`, so the invalidations of 038 and 046 cover them. Answers of `PUT weekly-goal`, `accept` and `stop` go straight into their query.
- The preview is a mutation, not a query, so the code is not in a cache key.
- Reuse: `GroupLogo`, `ConfirmDialog`, `copy-link`, `formatMinutes`, the switch row, `PersonRow` if it fits.
- Commit in this order: week and goal, challenge for members, owner's tools, ranking with its switch.

## Decisions (Opus's call, override if wrong)
- **A code to paste, not a link to click.** A link would need a page that asks an owner of several groups which one should play, and would put the code into histories. The contract speaks of a code.
- **"Won" and "lost" are not words on the page.** The sentence states what was measured. Nothing hangs on it, and the wish was calm.
- **Our group stands first, not the leading one.** Then the picture does not change with the score.
- **No two bars against each other** in the challenge; two numbers are enough and do not look like a race.
- **The goal is typed in minutes** with the hours below: one field, the unit of the API.
- **Ranking is a tab of People, its switch is in Settings,** because 046 made that the one place that says who sees what.
- **The switch names private and group rooms** (the user's decision of 2026-12-24 in 050: all rooms count). The switches above it leave private rooms out, so nobody would expect it otherwise. The page never says "never when": the total grows when a session ends.
- **The tab says that only three places are shown, not that the last one is left out.** Whoever misses their name should not read a hint in it.

## Scope
- May edit: `frontend/src/features/{groups,social}/**`, `frontend/src/pages/{Group,People,Settings}.tsx`, `frontend/src/services/{groupService,socialService}.ts`, `frontend/src/components/ui/**` (missing variants, the scrolling row of tabs), `frontend/src/lib/errors.ts`, `frontend/src/types/ui.ts`, `artifacts/screenshots/053/**`, the tests below
- Must not touch: any `package.json` or lockfile, any baseline image, `packages/**`, `backend/**`, `docs/**`, other features and pages

## Tests (written test-first by the area worker)
Worker commits `test(053)` red first; tests are read-only after that commit. Fake timers and fixed time zones, no real waiting in Vitest.

**New**
- `frontend/tests/groups/challenge-rules.test.ts`: every row of the outcome table with the 0 cases; totals shown or not for each state and `asOf`; week dates in `Asia/Ho_Chi_Minh` and `America/New_York`, over a clock change and a year's end; goal input at 29, 30, 2400, 2401, empty, 30.5.
- `frontend/tests/groups/week-goal.test.tsx` (`<App/>`): without and with a goal, reached, above; set, change, remove, refusal; as owner, moderator and member; loading without digits, failing alone.
- `frontend/tests/groups/challenge.test.tsx`: none, first day, running, each outcome, stopped; **won and lost differ only in the sentence and the numbers**; our group first in both; none of the words of rule 1 in any state; make, copy, renew, withdraw; code, preview, start, "Not now"; each refusal; stop; the code in no URL, storage, console or cache; double clicks; `group:changed` with an open dialog; owner handed over.
- `frontend/tests/social/ranking.test.tsx`: off; on with a place, without one, with 0; empty `top`; ties; the same HTML for `place: null` whatever `top` holds outside the list; week text in two time zones; the switch, before it is on, and the tab both say that private and group rooms count and that friends see only the total; no text on either says that only public rooms count here; the switch on, off, refused, double click, not touching the others; unfollowing loads it again.
- `frontend/e2e/challenge-ranking.spec.ts`: set a goal, make a code, accept one, stop, switch on the ranking and read it, by keyboard at 1440 px and at 375 px; axe and overflow at 375, 768 and 1440 on every state and dialog, with the long data; the five tabs at 375.

**Allowed edits to existing tests, all in `test(053)`**
- Helpers and fixtures: the new endpoints, by default 0 minutes, no goal, no challenge, ranking off. New data goes into `tests/helpers/{groups,social}.ts` and `e2e/helpers/{groups,social}.ts`, or into the files 038 and 046 used for it.
- Two more blocks in "About", a fifth tab on `/people`, a sixth switch in "What I share".
- `e2e/shots.spec.ts`: `group-week`, `challenge-running`, `challenge-lost`, `challenge-code`, `challenge-accept`, `ranking`, `ranking-off`, the first two and `ranking` also empty and long.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; open the shots and fill in the checklist; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, a baseline that differs, a type missing in `@nexus/contracts`, another text about what is measured or who sees what
- Never: show a countdown; store or log a challenge code; name or count anyone the answer does not name; invent groups or people; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Should the result say "won" and "lost"? Default: no, only which group had more timer time.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/groups tests/social`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Shots: `cd frontend && SHOTS_DIR=../artifacts/screenshots/053 npx playwright test e2e/shots.spec.ts` (do not commit `html/`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 050, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/challenge-ranking.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/053/`. Group 1 has owner A and member B, group 2 has owner C and member D; each has its own session. Time is moved with SQL in the local test database.
1. A opens the group -> 0 min, no goal, no challenge. A sets 600 minutes -> B sees "of 10 h" without a reload. Save `week.png`.
2. A and B complete a 1-minute focus timer in the group's room -> after coming back, the minutes in "This week" match `GET .../week`.
3. A makes a code; A pastes it into the own group -> "This is your own group's code." C pastes it -> sees only name and logo of group 1, starts -> A and B see it running, "The first totals come 24 hours after the start." Save `accept.png`, `running.png`.
4. Move the start back by 25 hours -> both totals with their time. No answer to C or D holds a member, the goal or the id of group 1.
5. Move the end into the past, with more minutes for group 1 -> A and C read their sentences. Save `ended-more.png`, `ended-less.png` and compare them: same layout.
6. A new challenge, C stops it -> both read "stopped early".
7. A and B follow each other and switch on the ranking; A completes two 1-minute timers in the group's private room, B one in a public room. While A's session runs, A's minutes stay 0. Both leave, so both sessions end -> A 2 min in place 1, for A and for B; B sees 1 min and no place. No ranking answer and no text in the tab holds a room's name, id or kind of either. Save `ranking.png`. B switches it off -> gone for A after a focus change.
8. Flows 1, 3, 5 and 7 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Shot paths at the three sizes, the checklist per screen, and the honest weak points
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
