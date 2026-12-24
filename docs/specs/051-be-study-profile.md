---
area: be
depends_on: [023, 026b, 042, 050]
parallel_with: [037, 038, 039, 040, 041, 047, 048]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/019b-achievements-and-feed.md, docs/specs/042-be-follow-and-feed.md]
---

# Spec 051: Study profile: desk, surprise items and one more badge (backend)

## Goal
A learner arranges a small desk with items they earned by studying, and may show it on their person page (insights S5, S9, E20). Now and then a completed focus timer brings a surprise item (E8). Items are decoration only.

## Words used here
- **Badge:** an achievement of 019b. There is no second system.
- **Desk:** six places in a row, each empty or holding one item I have.
- **Item:** an entry of a fixed catalogue in code: key, name, emoji. A **badge item** is mine from a number of badges on; a **surprise item** is found.
- **Draw:** the one chance per day to find a surprise item.

## Three rules above the rest
1. **An item is worth nothing.** No price, trade, gift, XP, place or advantage comes from it, and none can be bought.
2. **Nothing pushes.** No countdown, no reminder, no "almost", no lost streak or item. A draw that finds nothing is not reported to the learner as an event.
3. **The odds are in the API,** as the same constant the code uses.

## Acceptance criteria

**Migration `backend/migrations/0024_study-desk.sql`** (the next free number if 0024 is taken)
- [ ] `desks`: `user_id` primary key → users, cascade; `slots` TEXT[] NOT NULL, default six NULLs, check that it has exactly 6 entries; `is_visible` BOOLEAN NOT NULL default false; `surprises_on` BOOLEAN NOT NULL default true. No row means the defaults.
- [ ] `surprise_draws`: `user_id` → users, cascade; `day` DATE NOT NULL; `item_key` VARCHAR(40), NULL when nothing was found; `created_at` NOT NULL. Primary key `(user_id, day)`; unique `(user_id, item_key)` where `item_key` is not NULL.
- [ ] The check on `achievements.condition_type` also allows `goals`.

**Badges**
- [ ] One new rule in the table of 019b: `goal_sessions_10`, "Goal Getter", "Reached a goal and completed a focus timer in 10 sessions", `rare`, `goals`: 10. The value is the number of different sessions in which the user has at least one ticked goal **and** at least one attended cycle (019) that was completed. It is awarded, announced and rebuilt like the others.
- [ ] `GET /api/users/achievements` gains `open`: the rules I have not earned, in the order of the table, with code, name, description and rarity. No progress and no percentage.

**Items** (`progress/desk.ts`)

| Kind | Items (key, emoji) |
|---|---|
| badge items | `bookshelf` 📚 from 1 badge, `energy_orb` ⚡ from 3, `trophy` 🏆 from 5, `star_fragment` 🌟 from 10 (names and numbers as in today's frontend) |
| surprise items | `plant` 🪴, `mug` ☕, `rubber_duck` 🦆, `globe` 🌍, `telescope` 🔭, `puzzle` 🧩, `radio` 📻, `rocket` 🚀 |

- [ ] Badge items are computed from the number of earned badges and not stored. An item I have is never taken away.

**The draw**
- [ ] It happens while `focus.completed` (019) is handled, in the same transaction, for each user for whom the local day of the cycle's `endedAt` is a streak day (019), so only someone who attended a completed focus timer. Viewers, cancelled timers, breaks and a mere visit give none.
- [ ] At most one draw per user and local day. The chance is 1 in 3; a found item is one of those I do not have yet, each equally likely. So there are no duplicates. With all eight found there is no draw.
- [ ] The first result of a day stays: handling the event again, a second timer that day or two events at once give no second draw.
- [ ] `surprisesOn: false`: no draw. Found items stay. Days that passed while it was off are not made up for.
- [ ] `npm run progress:rebuild` draws nothing and changes neither table.
- [ ] No socket event, notification or feed item comes from a draw.

**My desk: `GET` and `PUT /api/users/desk`** (shape in `CONTRACTS.md`)
- [ ] `GET` works without a row and writes nothing. It lists the badge items, had or not, with the number of badges they need; and of the surprise items only those I found, with the time. Of the others it gives the number left. It never tells about a draw without a find.
- [ ] `PUT` takes any part of `slots`, `isVisible`, `surprisesOn`. `slots` is all six places, each a key or `null`. An unknown key, an item I do not have, the same item twice, another length or an empty body is 400 `INVALID_INPUT` and changes nothing.

**Others see it: `GET /api/social/people/:userId`**
- [ ] The profile gains `desk`: the six places (key, name, emoji or `null`), or `null`. It is filled only if `isVisible` is on, at least one place is taken, and `counts` would be filled by the rule of 042. So a removed person, and everyone while the owner shares nothing, gets `null`, with the same body as for someone without a desk.
- [ ] For myself it depends only on `isVisible` and the places.
- [ ] Others never see dates, items that are not placed, the number of items or badges, or the switch for surprises. Off counts from the next request.

**Account (026b)**
- [ ] In the export, `progress` gains `desk`: the places, both switches, and all draws with day and result, also those without a find. Deleting the account erases both tables' rows.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- All in `progress`, except one field in `social`. `desk.ts` holds the catalogue, `SURPRISE_ONE_IN = 3`, `DESK_SLOTS = 6` and pure functions: `ownedItems(badgeCount, foundKeys)`, `slotsAllowed(slots, owned)`, `draw(foundKeys, randomInt)`.
- `randomInt: (max: number) => number` is a dependency of `createProgressModule`; `main/container.ts` passes `randomInt` of `node:crypto`. `draw` calls `randomInt(3)`: 0 is a find, then `randomInt(left.length)` picks.
- Handler of `focus.completed`: `refreshUser` as today, then the draw for that day, `INSERT ... ON CONFLICT DO NOTHING`. `refreshUser` holds the user's lock. Do not put the draw into `refreshUser`, because the rebuild calls it.
- `sessions` exports one read, with the SQL of 019 for an attended cycle, no second copy: `countGoalSessions(userId: string, tx?: Database): Promise<number>`.
- `social` declares the port `visibleDesk(userId)`, filled in `main/container.ts` from `progress`. It asks only after the policy of 042 has said yes; there is one function for `counts` and `desk`.
- A catalogue entry is never deleted or renamed by key once merged; an unknown key read from the database is treated as an empty place.

## Decisions (Opus's call, override if wrong)
- **Split in two:** links that anyone can open without an account are 052.
- **One new badge.** 019b covers rooms, streak, messages and focus hours. Goals were missing, and with nine badges the item "from 10" could never be reached. Ticking a goal is the learner's own word, so the badge also asks for a completed timer.
- **No badge for accepted answers.** Whoever sees the badge not move after an answer was accepted could tell that its author asked the anonymous question; 024 forbids that.
- **The open badges are listed.** Whoever wants one should know how; the text is the rule itself.
- **Once a day, 1 in 3.** A chance per timer would reward "just one more". On average all eight take about 24 days with a completed timer. The research on random rewards is weak (plan, E8), so this is the smallest version.
- **Misses are silent, not secret:** the odds are stated, the export has them. A "nothing this time" would be the slot machine.
- **Surprises are on at first,** because nobody else sees them and nothing follows from them; one switch stops them. **Showing the desk is off at first,** like everything others can see (042).
- **The desk follows the rule of the two counts,** not of the feed: it says nothing about when or where someone studied. The star does say "at least 10 badges"; its owner places it.
- **No toast for a find.** The frontend loads the desk again after a session.
- **Emoji, no pictures,** so nobody has to draw or license anything.

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/progress/**`, `countGoalSessions` in `backend/src/modules/sessions/**`, the field `desk` and its port in `backend/src/modules/social/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Also allowed: add the new fields `desk` and `open` to typed fixtures under `frontend/tests/**` and `frontend/e2e/**`, if the frontend typecheck needs it. Nothing else in `frontend/`.
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, every other module, `docs/**`; links to share (052), LinkedIn, PDF, 3D

## Tests (written test-first by the area worker)
Worker commits `test(051)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`, chance comes from the passed-in `randomInt`.

New:
- `backend/tests/unit/desk-policy.test.ts`: owned items at 0, 1, 2, 3, 5 and 10 badges; every refusal of `slots`; `draw` for each result of `randomInt`, with none, seven and eight found; over all results each open item comes up equally often, and a find is exactly 1 in 3.
- `backend/tests/integration/db/surprise-draws.test.ts`: a find and a miss from a live flow; event handled again; two timers on one day; two users in one session, one attending too little; viewer, break, cancelled timer; midnight in `Asia/Ho_Chi_Minh`; off, on again; all found; rebuild; no socket event, notification or feed row.
- `backend/tests/integration/db/goal-badge.test.ts`: 9 and 10 sessions; goal without timer, timer without goal, unticked goal, two goals in one session; rebuild gives the same.
- `backend/tests/integration/http/desk.test.ts`: `GET` without a row; place, move, clear; every 400 leaves the desk as it was; no answer hints at a miss; `open` before and after earning; export and deletion; 401.
- `backend/tests/integration/http/desk-visibility.test.ts`: owner, follower, stranger, removed person, owner sharing nothing, switch off, empty desk. Removed and "shares nothing" give the same bytes.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `tests/helpers/boot.ts`: takes `randomInt`, by default one that never finds (`() => 1`).
- `architecture.test.ts`: `desks` and `surprise_draws` belong to `progress`.
- `achievement-rules.test.ts` and tests with the full list of rules: the new rule.
- The export test: `desk` in `progress`; exact bodies of `GET /api/users/achievements` gain `open`, those of `GET /api/social/people` gain `desk: null`; `packages/contracts/tests/schemas.test.ts`: rows for the new body.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Study desk" under Release R3 with two endpoints; `desk` in `SocialProfile`; `open` in `GET /api/users/achievements`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command and the rebuild.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, another item or badge
- Never: report a miss in an answer or event (except the export), let an item or draw change XP, ranking or goals, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Chance or certainty? Default: 1 in 3, once a day. Without any chance, every third such day would bring an item for sure.
- Should surprises be off until switched on? Default: on.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_051`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_051 TEST_REDIS_URL=redis://127.0.0.1:6379/7 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_051?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/7 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `GET /api/users/desk` as JSON after a miss and after a find
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
