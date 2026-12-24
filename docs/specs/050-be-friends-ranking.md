---
area: be
depends_on: [043, 049]
parallel_with: [037, 038, 039, 040, 041, 046, 047, 048]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/042-be-follow-and-feed.md]
---

# Spec 050: Ranking among friends, only for those who join (backend)

## Goal
Friends who all switched it on see who focused most this week (insight S8). It is off by default, shows the front only, and there is no ranking of all users.

## Words used here
- **Friends:** two people who follow each other now (042, both follows active).
- **Taking part:** has switched the ranking on (`friend_ranking` row).
- **Ranking week:** Monday 00:00 UTC to the next, the same for everyone.
- **Ranked minutes:** a person's focus time (019) in completed `focus` cycles that ended in this ranking week, in ended sessions of **any room** (public, unlisted, private or a group's), from stays that began after they switched on. A room closed since then, or one whose group was deleted, still counts: both only archive the room (033). Two rooms at once count once. At most 240 minutes count per UTC day; a cycle belongs to the day in which it ended. Rounded once.

## Acceptance criteria

**Migration `backend/migrations/0023_friend-ranking.sql`** (the next free number if 0023 is taken)
- [ ] `friend_ranking`: `user_id` primary key → users, cascade; `since` NOT NULL. A row means "on".

**The switch: `PUT /api/social/ranking { on }`**
- [ ] Off for everyone at first. On stores the time now; on again keeps the old time. Off deletes the row: from the next request of anyone the person is gone. After off and on they start at 0.
- [ ] It is independent of the four switches of 042.

**The ranking: `GET /api/social/ranking`** (shape in `CONTRACTS.md`)
- [ ] Someone who does not take part gets `on: false`, `me: null` and an empty `top`, and no hint of who does.
- [ ] Compared are I and my friends who take part, only those with at least 1 ranked minute. With fewer than two such people `top` is empty.
- [ ] `place` is 1 plus the number of compared people with more minutes, so equal minutes share a place. `top` holds places 1 to 3, by place, then by name.
- [ ] **Nobody is shown as last:** whoever has the fewest minutes is not in `top`, unless all are equal.
- [ ] `me.minutes` is always my own number. `me.place` is set only if I am in `top`, else `null`.
- [ ] Nothing says how many people are compared, who is left out, or who switched on or off.
- [ ] Unfollowing, removing a follower (042) or deleting an account, by either side, takes both out of each other's ranking with the next request.
- [ ] The number of queries does not grow with the number of friends. Nothing is stored about a week, and a new week starts empty.

**Privacy**
- [ ] Private, unlisted and group rooms count exactly like public ones. Nothing names or hints at them beyond the one total: the same study in a public or in a private room gives the same answer, byte for byte. No field, code or log line splits or marks the minutes by kind of room.
- [ ] A running session changes nothing, not even an order. No response names a room, a session, a day or an hour.
- [ ] The person's or the reader's time zone has no influence.

**Account (026b)**
- [ ] In the export, `social` gains `ranking`: since when it is on, or `null`. Deleting the account erases the row.

**Compatibility**
- [ ] No XP, achievement, item, feed item or notification comes from a place. Today's frontend works without a change and `frontend/` typechecks.

## Design
- All in `social`: `ranking.ts` (service), one query for friends who take part with their `since` (`user_follows` joined with itself, both `removed_at IS NULL`, and `friend_ranking`), and a pure `rank(me, minutes)` in `policy.ts`.
- `sessions` exports one read, for all people in one query, with the multiranges of 019:
```ts
completedFocus(people: SharedBy, from: Date, to: Date): Promise<{ userId: string; day: string; seconds: number }[]>   // UTC days
```
- The cap of 240 is applied in `policy.ts`. There is no filter by room, so `social` asks `rooms` nothing here; 042 and 043 keep their own use of `publicRoomIds()`. Names come from one `publicProfiles`. `now` is passed in.

## Decisions (Opus's call, override if wrong)
- **Friends are people who follow each other.** It is the only thing both sides have agreed to; a one-sided follower may be a stranger.
- **All rooms count (the user's decision, 2026-12-24),** as long as the person was in a room and studied. So people who study only in their group's room are not at 0. Cost, accepted by the user: friends who take part can tell from the total that someone studied, also in private. The total grows when a session ends, so a friend who looks often can also guess roughly when. The switch says that private time counts (053). This is for the ranking only: the feed (042) and the day part (043) still leave private rooms out.
- **Only after the session has ended,** so the ranking never shows that someone is studying right now.
- **A week in UTC for everyone.** All are measured over the same time. A week on the reader's clock could be shifted by changing one's time zone, to find out when a friend studied. In Vietnam the week starts on Monday at 07:00.
- **Three places and no last one.** Rankings can discourage those at the bottom (plan, evidence for E7 and S8). Everyone else sees only their own minutes.
- **No history and no winner of the week.** Nobody asked, and it would keep numbers longer than needed.
- **Against idle time:** only completed timers while connected, at most 240 minutes a day. What stays possible: someone alone in a room can start a timer and walk away. The server cannot see that; nothing can be won.

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/social/**`, `completedFocus` in `backend/src/modules/sessions/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, every other module, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(050)` red first; tests are read-only after that commit. Time is moved with SQL or the passed-in clock.

New:
- `backend/tests/unit/ranking-policy.test.ts`: none, one, two, three, four and six people; ties for first, for third and for last; all equal; me in and out of `top`; people with 0; the cap over two days.
- `backend/tests/integration/db/completed-focus.test.ts`, fixed timestamps: completed and cancelled cycle, pause, two rooms at once (public and private: once), a public, unlisted, private and group room each with its exact seconds, an archived room and one whose group was deleted (both count), running session in a public and in a private room (0), a stay from before `since`, both edges of the week.
- `backend/tests/integration/http/ranking.test.ts`: a live flow to exact minutes; the same study in a public and in a private room gives identical bodies, for me and for a friend; a friend with only group-room time gets a place; no body or log line of the ranking holds a room's id, title or kind; on, again, off, on again; one-sided follow, mutual, unfollow, removed by either side; a friend who does not take part changes no byte of the answer; a reader who is off; a changed time zone changes nothing; same number of queries for 2 and 20 friends; a new week; deletion and export; 400 and 401.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `friend_ranking` belongs to `social`.
- The export test: `ranking` in `social`; `packages/contracts/tests/schemas.test.ts`: rows for the new body.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Ranking among friends" under Release R3: `Ranking`, two endpoints.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further field in the answer
- Never: return a place outside `top` or the number of people compared, tell private from public minutes anywhere, add a ranking of all users, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
None. Whether private and group rooms count was answered by the user on 2026-12-24: yes (see Decisions).

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_050`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_050 TEST_REDIS_URL=redis://127.0.0.1:6379/6 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_050?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/6 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- The ranking as JSON for the first, the third and the last of four friends
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
