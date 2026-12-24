---
area: be
depends_on: [026, 042]
parallel_with: [037, 038, 039, 040, 041]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/042-be-follow-and-feed.md]
---

# Spec 043: Study buddy suggestions (backend)

## Goal
Suggest a few people who study the same topics, at the same level and in the same part of the day (insight S2). Only among people who asked for it, and always with the reason.

## Words used here
- **On:** the person switched on "suggest me to others" (`suggest_since` is set).
- **Taking part:** on, and shares something (042). Only then can someone be suggested, and only then do they get suggestions.
- **Day part:** `morning` 05-12, `afternoon` 12-17, `evening` 17-22, `night` 22-05, always on the clock of the person who reads.
- **Usual day part:** at least 3 different days with a study stay of 10 minutes or more in it, in the last 28 days.
- **List:** the up to 5 people picked for one reader. It stays the same until `nextAt`.

## Acceptance criteria

**Migration `backend/migrations/0019_study-buddies.sql`** (the next free number if 0019 is taken)
- [ ] `user_profiles.suggest_since` TIMESTAMPTZ, nullable; NULL means off. A partial GIN index on `user_profiles (topic_ids)` where `suggest_since IS NOT NULL`.
- [ ] `buddy_lists`: `user_id` primary key → users, cascade; `next_at` NOT NULL.
- [ ] `buddy_suggestions`: `user_id` and `suggested_user_id` → users, both cascade; `topic_ids` UUID[] NOT NULL; `study_level` VARCHAR(20) and `day_part` VARCHAR(20), nullable; `made_at` NOT NULL; `dismissed_at` nullable. Primary key `(user_id, suggested_user_id)`; index on `suggested_user_id`.
- [ ] A partial index on `reports (reported_user_id)` where `NOT is_anonymous`.

**The switch: `PUT /api/social/buddies { on }`**
- [ ] Off for everyone at first, existing accounts too. On stores the time now; on again keeps the old time. Off clears it.
- [ ] Off works at once: the next request of anyone no longer shows that person. After off and on again they are in no old list, only in lists made later.
- [ ] Off and on again does not give the person a new list of their own before `nextAt`.

**The list: `GET /api/social/buddies`** (shape in `CONTRACTS.md`)
- [ ] `people` is empty with a `reason`, the first that applies: `off`; `not_sharing` (shares nothing); `no_topics` (no onboarding topics); `none` (nobody to show now). With people, `reason` is `null`.
- [ ] The first request while taking part and with topics makes a list, and so does the first one after `nextAt`. `nextAt` is 7 days later, or 1 day if nobody was found. There is no page, size or refresh parameter.
- [ ] Two requests at the same moment make one list and return the same people.
- [ ] **Who can be in it:** takes part, has at least one onboarding topic in common with me, is not me, is not followed by me, is not dismissed by me, neither of us removed the other (042), and no report connects us.
- [ ] **A report connects two people** in both directions, whoever sent it and whatever its target type, from the next request on, also in a list already made. Reports without a `reported_user_id` and reports on anonymous questions (`is_anonymous`) do not count: after one, both people's lists are exactly as before.
- [ ] **Score: one point for each thing we have in common:** each shared topic, the same study level, one shared usual day part. Highest first. Equal scores are ordered by a hash of both ids and the date, so it is not always the same people who win.
- [ ] Each person comes with exactly what gave the points: `topics` (at least one), `level` and `dayPart` (`null` if not shared). If several day parts are shared, it is the one where the smaller of the two day counts is highest, then the earliest in the day.
- [ ] While a list lasts it only shrinks. Every request leaves out people who no longer meet "who can be in it", and topics or a level that one of us has changed since. Nobody is added and no reason is added. The day part stays as it was when the list was made.

**Usual day parts**
- [ ] Counted from ended sessions in public rooms only. Private rooms, group rooms and a running session change nothing, not even the order.
- [ ] Only stays that began after the person's own `suggest_since` count, for the reader too.
- [ ] A stay belongs to the day part that holds its middle, in the reader's stored time zone. A night is one day, also past midnight.
- [ ] A reader without a stored time zone gets `dayPart: null` for everyone. UTC is not assumed.

**Dismissing: `DELETE /api/social/buddies/:userId`**
- [ ] The person never comes back to my list, and is not told. Following them from elsewhere still works. My being suggested to them does not change.
- [ ] No place is refilled before `nextAt`.
- [ ] 200 with the same body for anyone: repeated, not in my list, no such account. Only a person in my list is stored.
- [ ] Dismissing empties `topic_ids`, `study_level` and `day_part` of the row.

**Privacy**
- [ ] No response holds an hour, a date or a count of study, a time zone, whether someone is online, a room, a group, or any topic or level that the two do not share.
- [ ] Nothing says that someone was left out or why a person is gone. `none` is the same in every case.

**Account (026b)**
- [ ] Deleting an account erases its switch, its list and its rows on both sides.
- [ ] In the export, `social` gains `suggestions`: since when it is on, and the dates of my dismissals. No name or id of anyone.

**Compatibility**
- [ ] Nothing changes in the endpoints of 042. Today's frontend works without a change and `frontend/` typechecks.

## Design
- **`identity`** owns the switch, because the search joins it with topics and level. New exports:
```ts
setSuggested(userId: string, on: boolean): Promise<void>
matchProfiles(userIds: string[], tx?): Promise<Map<string, { topicIds: string[]; level: StudyLevel | null; timeZone: string | null; suggestSince: Date | null }>>
matchCandidates(q: { userId: string; topicIds: string[]; level: StudyLevel; exclude: string[]; limit: number }, tx?): Promise<string[]>
```
  `matchCandidates` uses `topic_ids && $topics AND suggest_since IS NOT NULL AND user_id <> ALL($exclude)`, ordered by shared topics plus same level, then the hash.
- **`sessions`** exports one read. One query for all people; no hours leave the module:
```ts
studyDayParts(people: SharedBy, timeZone: string, roomIds: string[]): Promise<Map<string, Partial<Record<DayPart, number>>>>   // days per part
```
  `since` is the later of `suggest_since` and 28 days ago. The local day is that of the middle minus 5 hours.
- **`rooms`** owns `reports` (026) and exports one read, both directions in one query, only rows with `NOT is_anonymous` and both ids set:
```ts
reportConnections(userId: string, tx?): Promise<string[]>
```
  `main/container.ts` passes it to `social` like the other reads. The filter is inside this function, so `social` never learns of an anonymous report. The ids go into `exclude` when a list is made, and are checked again on every request.
- **`social`**: new files `buddies.ts` (service) and its queries in `repository.ts`. Pure functions in `policy.ts`: `pickBuddies(me, candidates, 5)` (score, reasons, order) and `stillTrue(suggestion, me, them)`.
- **Making a list,** in one transaction: insert the `buddy_lists` row if missing (`next_at = now()`), lock it with `FOR UPDATE`, check `next_at` again. If due: `matchCandidates` (limit 200) → keep those who share something → `studyDayParts` → `pickBuddies` → delete my undismissed rows, insert the new ones, set `next_at`. Pass the open transaction to every query inside it.
- **Reading a list** joins nothing new: a row counts only if `made_at >= suggest_since` of the suggested person. That one condition covers "off", and "off and on again". The follow, removal and sharing checks reuse the queries and the policy of 042.
- Names come from `publicProfiles`, topic names from `topicsByIds`, one batch each.
- **Cost.** A normal request reads at most 5 people by key. The search runs at most once a day per user who takes part: one pass of the partial GIN index, at most 200 candidates, then their stays through the existing index on `session_participants (user_id)`. The number of queries is fixed. No job, no table of hours. Mark the 200: `shortcut: sharing is checked after the limit, move it into the search if lists come out short`.

## Decisions (Opus's call, override if wrong)
- **Only those who can be suggested get suggestions.** Otherwise people could look through others while staying hidden themselves.
- **One must also share something (042).** The only thing to do with a suggestion is to follow, and 042 refuses that for someone who shares nothing. `not_sharing` tells the person what is missing.
- **Topics from onboarding, not from study history.** People chose those for themselves. Measured topics could come from a private room.
- **At least one shared topic is needed.** "Also studies in the evening" alone is no reason to study together.
- **One point per shared thing.** The reasons on the screen are the whole score; there is no hidden weight.
- **Hours from public rooms only, and only after switching on.** The same two rules as in 042. Cost: people who study only in private or group rooms, and everybody in the first days, are matched by topic and level.
- **Day parts on the reader's clock.** Two people in different zones match only if they really study at the same time, and nobody learns that the other lives elsewhere.
- **The day part is stored with the list, hours are not stored.** Computing it on each request would let someone watch a person's habits change from day to day.
- **Reasons only shrink.** Otherwise a reader could change their own topics again and again to find out all topics of the five.
- **5 people, 7 days.** Enough to choose from, too few to collect users.
- **Someone ignored may be suggested again,** someone dismissed never. There is no undo.
- **Inviting to a group needs nothing new:** 032 already lets an owner invite by username, and `Person` has it.
- **People connected by a report are never suggested to each other,** in either direction. Neither should be led back to the other.
- **Reports on anonymous questions do not count.** If they did, someone could report an anonymous question and see who disappears from their list: that is the asker (024). Leaving them out only later, or in one direction, would still show it. Cost: that asker may be suggested to the reporter, who cannot know it is them.
- **Known limit:** after changing topics, a list with people is not remade before `nextAt`.

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/social/**`, only the functions named above in `backend/src/modules/{identity,rooms,sessions}/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{groups,discussion,progress,notifications}/**`, `frontend/**`, `docs/**`; direct messages, notifications about suggestions, Q&A (044), posts (045)

## Tests (written test-first by the area worker)
Worker commits `test(043)` red first; tests are read-only after that commit. Time is moved with SQL; stays older than today are inserted with SQL.

New:
- `backend/tests/unit/buddies-policy.test.ts`: score and reasons for every mix of topics, level and day part; the choice between several shared day parts; 0, 5 and 6 candidates; equal scores; `stillTrue` when either side drops a topic or changes level, and that it never adds one.
- `backend/tests/integration/http/buddies.test.ts`: each `reason`, and their order; exact people, order and reasons for a fixed set of users; `nextAt` 7 days and 1 day, before and after; followed, dismissed, removed in both directions, deleted; dismiss for all kinds of targets; two requests at once; bad body, bad id, 401; same number of queries for 1 and 200 candidates.
- `backend/tests/integration/http/buddies-privacy.test.ts`:
  - off, and off and on again, between two requests of the reader; sharing switched off;
  - neither the one who is off nor the one who shares nothing is ever suggested or gets suggestions;
  - 2 days against 3; a stay of 9 minutes; stays before `suggest_since`; a night over midnight; two people in different zones, with and without a real overlap; a reader without a zone;
  - study only in a private room, in a group room, or in a running session gives the same response as no study;
  - the reader changes topics and level during a list: no new reason appears;
  - reports on a message, a named question and a person, each sent by either side, before a list is made and during one: neither is suggested to the other, and the response has no hint of a report. A report on an anonymous question, by either side, before and during a list: both responses stay the same. A report whose `reported_user_id` is null breaks nothing;
  - a scan of every response for hours, zones, room and group ids, and topics that are not shared: no hit.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: owner of the two tables.
- `backend/tests/integration/http/social-account.test.ts`: `suggestions` in the export; the two tables in the deletion scan.
- `packages/contracts/tests/schemas.test.ts`: rows for the new body.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Study buddies" under Release R3: `Buddies`, `Buddy`, `DayPart`, three endpoints. No new error code.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further field about a suggested person
- Never: fill an empty list with people who do not match, log who was suggested to whom or left out, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Must someone share something (042) before they take part? Default: yes; otherwise nobody could follow them.
- Should people who only study in private or group rooms be matched by day part too? Default: no.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_043`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_043 TEST_REDIS_URL=redis://127.0.0.1:6379/14 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_043?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/14 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- One response with people and one with each `reason` as JSON, from the tests
- `EXPLAIN (ANALYZE, BUFFERS)` of `matchCandidates` and `studyDayParts` on the test database with 50,000 profiles that are on (rows made with SQL, removed afterwards)
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
