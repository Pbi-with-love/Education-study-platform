---
area: be
depends_on: [036]
parallel_with: [037, 038, 039, 040, 041]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/019b-achievements-and-feed.md]
---

# Spec 042: Following people and their study feed (backend)

## Goal
A learner follows other learners and reads what they really did, newest first (insights S1 and S4). Nothing about anyone is shared until they switch it on, kind by kind, and switching it off takes it back at once.

## Words used here
- **Kind:** one sort of activity a person can share: `sessions`, `goals`, `achievements`, `notes`.
- **Shares something:** has at least one kind switched on.
- **Follower:** someone with an active follow of a person. **Removed:** someone a person has taken off their followers, or kept off in advance; they cannot follow until they are allowed again.

## Three rules above the rest
1. **Off by default, and never backwards.** A kind shows only what happened after it was last switched on.
2. **Private rooms and groups never appear, not even as a hint.** No response, count, cursor or empty page says that something was left out. Of public rooms, neither name nor id is shown, so a follower does not learn where someone is.
3. **Only followers read activity.** Everybody else gets a name, a picture and at most two counts.

## Acceptance criteria

**Migration `backend/migrations/0018_social.sql`** (the next free number if 0018 is taken)
- [ ] `user_follows`: `follower_user_id` and `followed_user_id` → users, both cascade; `created_at` NOT NULL; `removed_at` nullable. Primary key `(follower_user_id, followed_user_id)`; a check that they differ; index on `(followed_user_id, created_at DESC)`.
- [ ] `activity_sharing`: `user_id` → users, cascade; `kind` VARCHAR(20), one of the four; `since` NOT NULL. Primary key `(user_id, kind)`. A row means "on"; no row means "off".
- [ ] A partial index on `session_goals (user_id, first_done_at)` where `is_done`.

**Sharing**
- [ ] `GET /api/social/sharing` returns the four kinds as booleans, all `false` at first. `PUT` takes any part of them; an unknown kind or an empty body is 400 and changes nothing.
- [ ] Switching on stores the time now; switching on again what is on keeps the old time. Switching off deletes the row: the next request of any follower has none of that kind. After off and on, the older activity stays hidden.
- [ ] Switching everything off keeps the followers.

**Following**
- [ ] `PUT /api/social/following/:userId` follows; again is 200 and changes nothing, also when that person shares nothing any more. `DELETE` unfollows, also when repeated.
- [ ] Only a person who shares something can be followed. Someone who shares nothing, and someone who has removed me, give the same 403 `CANNOT_FOLLOW` with the same body.
- [ ] Myself: 403 `INVALID_TARGET`. No such account: 404 `USER_NOT_FOUND`.
- [ ] At most 20 tries to follow per user in 10 minutes, refused ones included, then 429 `RATE_LIMITED`. At most 500 followed people, then 409 `FOLLOW_LIMIT`. Repeating an active follow counts for neither.
- [ ] `GET /api/social/following` and `/followers`: my own two lists, newest first, 20 per page. Nobody can read these lists of someone else.

**Removing a follower**
- [ ] `DELETE /api/social/followers/:userId` ends that person's follow at once and keeps them out. It also works for someone who does not follow me. They are not told. My own follow of them stays.
- [ ] `GET /api/social/removed` lists them for me only. `DELETE /api/social/removed/:userId` allows them again; it does not make them a follower. Repeating either `DELETE` is 200.
- [ ] A follow and a removal at the same moment always end as removed.
- [ ] A removed person cannot undo it by unfollowing and following again.

**A person: `GET /api/social/people/:userId`** (shape in `CONTRACTS.md`)
- [ ] `person`, `isMe`, `isFollowing`, `followsMe`, `canFollow`, `isRemoved` (I removed them) and `counts` of active followers and followed people.
- [ ] `counts` is filled for myself, and for a person who shares something and has not removed me; else `null`. So a removed person sees exactly what they would see of someone who shares nothing.

**The feed: `GET /api/social/feed?before=`**
- [ ] Activity of the people I follow now, newest first, 20 per page, with `nextCursor`, which is `null` on the last page. My own activity is not in it. `before` is a `nextCursor`; anything else is 400.

| Kind | One item is | Shows | Its time | Only if |
|---|---|---|---|---|
| `sessions` | a `session_studied` row of `activity_feed` | study and focus minutes, primary topic | the row's `created_at` | the room is public and the session has ended |
| `goals` | all goals one person reached in one session | how many | the last `first_done_at` | as above; only goals still ticked, first ticked after `since` |
| `achievements` | an `achievement_earned` row | code, name, rarity | the row's `created_at` | |
| `notes` | a note this person pinned that is public now | the `PublicNote` of 036 | `public_at` | everything 036 asks of a public note |

- [ ] An item is there only if its time is not before the owner's `since` for that kind.
- [ ] No item holds a room, session, group or goal id, a room title, a goal text or a question.
- [ ] Items with the same time are neither lost nor repeated between pages. An item that disappears between two pages (unshared, unfollowed, deleted) breaks nothing.
- [ ] An item's `id` stays the same across requests and after `npm run progress:rebuild`.
- [ ] The number of queries does not grow with the followed people or with the page.
- [ ] With nobody to follow or nothing shared: an empty list. Nothing is made up.

**Account (026b)**
- [ ] Deleting an account erases its follows in both directions, its removals and its sharing. Its activity leaves every feed.
- [ ] The export gains the key `social`: the kinds that are on with their `since`, the dates of my follows and of my removals. No name or id of anyone, and nothing that says someone removed me.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks. `GET /api/users/feed` does not change.

## Design
- **New module `social`, last in the order,** after `notifications`: `http.ts`, `service.ts`, `policy.ts`, `repository.ts`, `index.ts`. Nobody imports it but `main`. It imports `identity`, `rooms`, `sessions` and `discussion`. What it needs from `progress` comes as a port from `main/container.ts`, because 035's check lets only `main` import `progress`.
- **One query decides who sees what:** active follows of the reader joined with `activity_sharing`, giving `{ userId, kind, since }`. Everything in the feed starts from it; no second place decides.
- **Each source answers the same question** and returns its newest rows in the order `at DESC, id DESC`:
```ts
type SharedBy = { userId: string; since: Date }[]
type Before = { at: string; id: string } | null
// progress, as the port `studyActivity`
sharedActivity(type: 'session_studied' | 'achievement_earned', people: SharedBy, before: Before, limit: number,
  only?: { roomIds: string[]; notSessionIds: string[] })
// sessions
reachedGoals(people: SharedBy, before: Before, limit: number, roomIds: string[])   // ended sessions only
liveSessionIds(userIds: string[]): Promise<string[]>                               // open sessions they have a stay in
// discussion
publicNotesBy(people: SharedBy, before: Before, limit: number)                     // the condition of 036
```
- `at` is text in UTC with six decimals, made by Postgres, so microseconds survive. `id` is `md5(concat_ws(':', <kind>, user_id, <source>))`, made in SQL; the source is the session id, the achievement code or the note id. Both compare the same way in SQL (`COLLATE "C"`) and in JavaScript. The cursor is `<at>_<id>`, checked by a Zod pattern.
- The service asks each source that has people for 21 rows, and a pure `mergePage(lists, 20)` in `policy.ts` builds page and cursor. Names (`publicProfiles`) and topics (`primaryTopics`, then `topicsByIds`) are read once per page.
- Queries go through the people with `LATERAL (... LIMIT)`, so each person costs one short index range.
- `rooms.publicRoomIds()` (exists; active and archived) filters inside the queries, before the limit. Filtering afterwards would give short pages, and those are a hint. Mark it `shortcut: loads all public room ids, use a join table or a flag when there are more than about 10,000`.
- Follow is `INSERT ... ON CONFLICT DO NOTHING`; removing is `INSERT ... ON CONFLICT DO UPDATE SET removed_at = now()`; unfollow deletes only rows without `removed_at`. The primary key settles every race.
- The two lists and `removed` use the same cursor form, with `created_at` or `removed_at` as `at` and the other person's id as `id`.
- The limit uses the sliding-window helper of 015. `/api/social` is mounted with one `authenticate` in `main/app.ts`.

## Decisions (Opus's call, override if wrong)
- **Read existing rows, write no copies.** The rows exist, "off" works at once without a clean-up job, and a deleted note or an unticked goal is gone by itself. A copy per follower would need all of that by hand. Cost: up to four source queries per page, bounded by 500 people.
- **Following needs no approval.** So "my followers" can be anyone with an account, and the UI must say that at the switches. Requests would need a waiting list and one more thing to answer. The brake is that nobody can be followed before they share something.
- **Removing keeps the person out.** There is no block in the app; without memory, a removed follower would be back one click later. It covers this module only, not rooms or groups. Known limit: a second account gets around it.
- **A refusal does not say why.** "You were removed" would invite a quarrel.
- **Sharing starts now, not with the past.** Nobody should publish a year of history with one switch.
- **No room name, and only ended sessions.** Together they would tell a follower where to find someone right now. The topic says enough about the studying.
- **Goals are counted, not quoted.** The texts were written for the people in that room; 023 keeps them out of the summary for the same reason. It also leaves no free text that would need a report button.
- **A public note may come from a private room.** Its contributor agreed to show it to everyone signed in (036), and it names no place.
- **Answers and questions are not a kind.** An accepted answer or a question in a feed could point to an anonymous asker.
- **Lists of followers are private, counts are not.** Who knows whom is nobody else's business.
- **`user_profiles.visibility` stays unused:** nothing writes it, and a second switch beside this one would confuse.
- **No event and no notification for a new follower.** Nobody asked; the person sees them in their list.
- **Known limits:** an achievement counts all study, private rooms too, so its date can show that someone studied that day. A session that began before the switch counts with all its minutes. An achievement first awarded by a rebuild carries the time of the rebuild.
- **`ARCHITECTURE.md` gets the new row and order from the shipper.** Until then this spec wins.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/social/**` (new), only the reads named above in `backend/src/modules/{progress,sessions,discussion}/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{identity,groups,rooms,notifications}/**`, `frontend/**`, `docs/**`; likes and comments, suggestions (043), Q&A (044), posts (045)

## Tests (written test-first by the area worker)
Worker commits `test(042)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/social-policy.test.ts`: who can follow, every combination; when counts are filled; `mergePage` with empty lists, equal times across kinds, exactly 20 and 21 items.
- `backend/tests/integration/http/follow.test.ts`: follow, repeat, unfollow; myself, unknown, bad id; the 21st try; the 501st person (rows by SQL); lists over 45 rows with equal times and a row that vanishes between pages; remove, remove in advance, allow again; follow against removal, both orders, with a held row lock; 401.
- `backend/tests/integration/http/social-privacy.test.ts`:
  - `PUT following` and `GET people` give a removed person the same bodies as for someone who shares nothing;
  - a person who shares all four kinds studies in a private room, a group room and a group chat only: the followers' feed equals the one from before, and `nextCursor` is `null`. With 30 private and 21 public sessions mixed, the pages are 20 and 1;
  - a live session and its goals appear only after it has ended;
  - a scan of every `/api/social` response for the titles, slugs and ids of all rooms, sessions and groups, for goal texts and for the question and asker of a pinned answer: no hit;
  - a stranger, a former follower and a removed one get none of it.
- `backend/tests/integration/http/social-feed.test.ts`: each kind with exact values from a live flow; each kind alone on and off; activity before `since`; off and on again; a goal unticked, and one first ticked before `since`; a note taken back, its message deleted, its contributor deleted; paging across kinds with equal times; bad cursors; same ids after a rebuild; same number of queries for 2 and 20 people; two followers of the same person.
- `backend/tests/integration/http/social-account.test.ts`: deletion of either side with the scan of all columns (026b); the export has no name or id of others and does not show that I was removed.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `social` last in `order`, owners of the two tables. 035's check on `progress` stays as it is.
- The export test gains the key `social`; `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Release R3" with "Following and the study feed": shapes, `CANNOT_FOLLOW`, `FOLLOW_LIMIT`, eleven endpoints; the key `social` in the export.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further field in a feed item
- Never: show or log that something was hidden or that someone was removed, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should a follow need the other person's approval? Default: no; sharing means anyone signed in can follow and read.
- Should people be told about a new follower? Default: no.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_042`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_042 TEST_REDIS_URL=redis://127.0.0.1:6379/13 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_042?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/13 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- One feed item of each kind as JSON, from the tests
- The one query that decides whose activity a reader sees, and where it is used
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
