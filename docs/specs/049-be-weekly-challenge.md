---
area: be
depends_on: [033, 045]
parallel_with: [037, 038, 039, 040, 041, 046, 047, 048]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/032-be-groups.md, docs/specs/033-be-group-room.md]
---

# Spec 049: A group's weekly goal, and a challenge between two groups (backend)

## Goal
A group sets one shared goal for the week and sees how far it is, and two groups can agree on a friendly challenge of 7 days (insights E7 and S8). Everything is measured, nobody's own number is shown. The opt-in ranking among friends is spec 050.

## Words used here
- **Shared focus:** the time in one **completed** `focus` cycle of a group room in which its timer really ran (segments, 018) and at least two people who were members of the group at that moment were there with a seen stay (017). It is time on the clock: 25 minutes with two people and with ten people are both 25 minutes. Guests and viewers do not count.
- **Group week:** as in 033, Monday 00:00 to Monday 00:00 in the group's `time_zone`. A cycle belongs to the week in which it ended.
- **Challenge code:** a random code the owner passes on outside the app, like an invite link.
- **Challenge day:** one of the 7 blocks of 24 hours after the start.

## Acceptance criteria

**Migration `backend/migrations/0022_weekly-challenge.sql`** (the next free number if 0022 is taken)
- [ ] `study_groups`: `weekly_goal_minutes` INTEGER, `challenge_code` TEXT unique, `challenge_expires_at` TIMESTAMPTZ, all nullable.
- [ ] `group_focus`: `cycle_id` UUID primary key (no foreign key), `group_id` NOT NULL → `study_groups`, cascade; `started_at`, `ended_at`, `seconds` INTEGER > 0, all NOT NULL. Index on `(group_id, ended_at)`.
- [ ] `group_challenges`: `id` UUID key; `challenger_group_id` and `opponent_group_id` NOT NULL → `study_groups`, both cascade, a check that they differ; `starts_at`, `ends_at` NOT NULL; `stopped_at` nullable. An index on each group column with `starts_at DESC`.

**Measuring**
- [ ] `focus.completed` in a group room stores the cycle's shared focus once, if it is more than 0. Handling the event again, late or in another order changes nothing. A room without a group stores nothing.
- [ ] A person counts from their `joined_at` in the group on. A stay still open when the cycle ends counts to that end; a closed one to its `left_at`. A pause, a cancelled cycle and a break give nothing.
- [ ] **A stored row never changes.** Someone who joins, leaves, is removed or deletes their account in mid-week changes no past minute, and the goal stays the same. Only cycles that end afterwards see the new members.
- [ ] `npm run progress:rebuild` leaves `group_focus` alone.

**The weekly goal**
- [ ] `PUT /api/groups/:groupId/weekly-goal { minutes }`, owner only: a whole number from 30 to 2400, or `null` for no goal. It stays for the following weeks until changed; a change counts for the running week at once.
- [ ] `GET /api/groups/:groupId/week`, any member: this week's shared focus, the goal, the week's start and end, the time zone. A new week starts at 0. Without data it is 0, never an estimate.

**Agreeing on a challenge**
- [ ] `POST /api/groups/:groupId/challenge/link`, owner: makes a code (as in 016b) for 7 days and replaces an older one. `DELETE` withdraws it, also when repeated.
- [ ] `GET /api/groups/:groupId/challenge/preview?code=`, the owner of the group that was asked: name, icon and colour of the challenging group. Nothing else, no id.
- [ ] `POST /api/groups/:groupId/challenge/accept { code }`, the same owner: the challenge starts now and ends exactly 7 days later, the same two moments for both groups whatever their time zones. The code is used up, and a code the accepting group had out is withdrawn.
- [ ] Declining is not opening the code. Nothing is stored and the other side is not told.
- [ ] A bad code (expired, withdrawn, used, unknown): 403 `CHALLENGE_INVALID`, one identical body. The group's own code: 403 `INVALID_TARGET`.
- [ ] **One at a time:** while a challenge runs, making a code, preview and accepting are 409 `CHALLENGE_RUNNING`. Two groups accepting one code at once, or one group accepting two codes at once, give one challenge.
- [ ] `POST /api/groups/:groupId/challenge/stop`, the owner of either group, before the end: it stops at once, without a winner. None running: 409 `INVALID_STATE`.

**The challenge: `GET /api/groups/:groupId/challenge`**, any member (shape in `CONTRACTS.md`)
- [ ] A cycle counts if it started at or after the start and ended by the end. **At most 240 minutes count per challenge day**; the cycle belongs to the day in which it ended.
- [ ] Both totals are shown **as of the last finished challenge day** (`asOf`; at first the start, with 0 and 0). A day is finished one minute after its end, so that the last events are in. While it runs, `ourMinutesNow` gives our own group's counted minutes up to now; the other group's newer minutes are in no answer.
- [ ] `state` is `running`, `ended` (as of the end) or `stopped`. Only `ended` has an `outcome`: more whole minutes `won`, fewer `lost`, equal `tie`, 0 to 0 too.
- [ ] The newest challenge is shown until 7 days after it ended or was stopped, then `null`. There is no list of past ones and no count of wins.
- [ ] `link` is filled for the owner only.

**Privacy**
- [ ] The other group gives away its name, icon, colour and total, and nothing more: no id, number of members, names, streak, goal, room, time zone or time of a session. This holds for errors and live events too.
- [ ] No response holds one person's minutes, or says who studied or who did not.
- [ ] Non-members get 404 `GROUP_NOT_FOUND`; members who are not the owner get 403 `NOT_OWNER` for the owner's commands (032).

**Live and when a group ends**
- [ ] After the commit `group:changed { groupId }` goes to a group's members when its goal, code or challenge changes, each side with its own `groupId`. Minutes send nothing; the page loads again.
- [ ] A group that is deleted takes its challenges with it, also when an account deletion causes it; the other group's members get `group:changed` and see no challenge.

**Account and compatibility**
- [ ] The new tables hold nothing about a person, so the export and the deletion (026b) need no new part. Handing a group over passes on the goal, the code and the right to stop.
- [ ] No XP, achievement, item or notification comes from a goal or a challenge.
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- **`groups` owns goal, code and `group_challenges`; `progress` owns `group_focus`,** beside `group_weeks`. `groups` stands lower, so it declares one port, filled in `main/container.ts`:
```ts
groupFocus(groupId: string, from: Date, to: Date): Promise<{ startedAt: Date; endedAt: Date; seconds: number }[]>   // ended_at in [from, to]
```
- `sessions` exports `sharedFocus(cycleId, people: { userId, since }[], tx): Promise<number>` (seconds), with the overlap of pairs behind `togetherWeeks` (033), cut with the cycle's segments; no second copy of that SQL. The handler asks `groupIdOf` and `members`, then inserts with `ON CONFLICT DO NOTHING`.
- `groups/challenges.ts` (service), `groups/policy.ts` (pure): `challengeState(challenge, now)` gives `state` and `asOf`; `countedMinutes(cycles, startsAt, until)` applies the cap and rounds once. "One at a time" uses the same `challengeState`.
- The end of a group week comes from local midnight, not from adding 168 hours. A cycle that ends exactly on a week's end belongs to the next week.
- **Locks:** find the challenger by code, lock both group rows `ORDER BY id` (`FOR NO KEY UPDATE`), then check the code, the owner and running challenges again. Other commands lock their own group first, as in 032.
- `now` is passed in, as in 019.

## Decisions (Opus's call, override if wrong)
- **Time on the clock, not added up per person.** Added up, a group of 12 beats a group of 3 by size alone. An average per member would make groups remove or blame whoever is busy. This way size hardly matters, and no number can be traced to one person. Cost: a third person adds nothing to the total.
- **At least two people.** The goal is about studying together, and one forgotten tab gives nothing.
- **The cap of 240 minutes a day** limits idle rooms, large groups taking turns, and nights without sleep. It is for the challenge only; a group's own week shows what was really measured.
- **Only completed cycles.** Someone started each timer by hand, and one row per cycle can stay fixed for ever.
- **What stays possible:** two people can start a timer (180 minutes at most) and both walk away. The server knows who is connected, not who is working. Nothing can be won, so the gain is small; the UI must say "timer time together", not "effort".
- **The other group's total moves once a day.** A total that jumps after each timer would show when a private group is studying. It also takes away the race of the last minute.
- **A code instead of a search or an invitation by name.** Private groups cannot be found, and a search would change that. Nobody can be bothered with challenges, so there is nothing to decline.
- **7 days from the acceptance, not a calendar week:** two groups may live in different time zones, and nobody has to wait for Monday.
- **Only the owner sets the goal and agrees to a challenge, not the moderators** (032): goal, code, preview, accept and stop decide about the group, not about people in it. Moderators get `NOT_OWNER`, and `link` is `null` for them.
- **Viewers do not vote.** They could judge only what they can see, and these rooms are private; votes from outside would measure how many friends a group has. Without AI and without opening the rooms it cannot be done honestly.
- **No new notification type.** `group:changed` updates open pages; nobody asked for more.
- **Known limits:** minutes before this migration are not counted. A cycle handled late (server down at the end of a day) appears with the next request and can still change a result. Someone in both groups can be in both rooms.

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{groups,progress}/**`, `sharedFocus` in `backend/src/modules/sessions/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{identity,rooms,discussion,notifications,social}/**`, `frontend/**`, `docs/**`; the ranking (050)

## Tests (written test-first by the area worker)
Worker commits `test(049)` red first; tests are read-only after that commit. Time is moved with SQL or the passed-in clock, jobs run with `runJob`.

New:
- `backend/tests/unit/challenge-policy.test.ts`: state and `asOf` at the start, at 24 h, at 24 h and one minute, at the end and one minute later, stopped; the cap with 239, 240 and 241 minutes and over two days; a cycle that began before the start or ended after the end; rounding once.
- `backend/tests/integration/db/shared-focus.test.ts`, fixed timestamps: two people; ten people give the same; one alone 0; one and a guest 0; a pause; two who overlap for a part; someone who joined the group in mid-cycle; an open stay; one person with two stays.
- `backend/tests/integration/http/group-week.test.ts`: a live flow to exact minutes; events handled again; cancelled cycle and break; a member leaves, is removed, deletes the account: same total; rebuild; Sunday to Monday in `Asia/Ho_Chi_Minh` and in `America/New_York` with a clock change; goal limits, `null`, next week; owner, moderator, member, stranger.
- `backend/tests/integration/http/group-challenge.test.ts`: the whole way for two groups with moved time; won, lost, tie, 0 to 0; every bad code with identical bodies; own code; one at a time for each command; two accepts of one code and of two codes, made to wait on the row lock; stop by either side, after the end, twice; gone after 7 days; a new one after the end; a group deleted by its last member and by account deletion; hand-over.
- `backend/tests/integration/http/challenge-privacy.test.ts`: a scan of every response and event to one group for the other's ids, member names, number of members, goal and room; minutes added today by the other group change no answer until the day is finished.
- `backend/tests/integration/socket/challenge-changed.test.ts`: who gets `group:changed` for goal, code, accept, stop and deletion, with which `groupId`; a stranger gets nothing.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `group_challenges` belongs to `groups`, `group_focus` to `progress`.
- `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Weekly goal and challenge" under Groups: `GroupWeek`, `GroupChallenge`, eight endpoints, `CHALLENGE_INVALID`, `CHALLENGE_RUNNING`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further field about the other group
- Never: log a challenge code, store or return one person's minutes here, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Is time on the clock with at least two members the right measure? Default: yes. The other choice is minutes added up per person, which favours large groups.
- Is 240 minutes a day the right cap for a challenge? Default: yes; it is one constant.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_049`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_049 TEST_REDIS_URL=redis://127.0.0.1:6379/5 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_049?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/5 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- One running and one ended challenge as JSON, as both groups get them
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
