---
area: be
depends_on: [024, 022b]
parallel_with: [024b, 027]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 025: Room rhythm, Explore, preview and silent entry (backend)

## Goal
Finish the rhythm rules on the server: a Summary phase, open chat in breaks, chill rooms (FR-16, FR-17). Let people filter rooms, look before they enter, watch silently without becoming a member, and return with one click (FR-03, FR-04, FR-05, FR-09).

## Words used here
- **Break:** the room's live cycle (running or paused) is a `short_break` or `long_break`.
- **Room state:** `focusing` if the live cycle is `focus`, `break` during a break, else `open`.
- **Online:** people with a visible socket in the room right now, each counted once.

## Acceptance criteria

**Migration `backend/migrations/0012_rhythm.sql`** (or the next free number)
- [ ] The phase check on `room_sessions` (`room_sessions_phase_check`) also allows `SUMMARY`; the check on `study_rooms` (`study_rooms_room_type_check`) also allows `chill`. Same names as before, no row changes.

**Rhythm**
- [ ] `room:phase:set` accepts `SUMMARY`, for the controller as with the others. Phases can be set in any order.
- [ ] One pure function decides the chat lock (`canChat` of `discussion/policy.ts`, which today takes only the phase): locked only when the phase is `PROBLEM` and there is no break. Both places that send chat use it, plain messages (`service.ts`) and answers to a question (`questions.ts`), and nothing else does the same check. When the break ends or is cancelled in `PROBLEM`, chat is locked again.
- [ ] A running focus timer does not lock chat.
- [ ] `roomType: 'chill'` can be created. Such a room has no phase: `phase` is `null` in the snapshot, in `room:joined` and in the preview; `room:phase:set` acks `INVALID_STATE`; `room:phase:changed` is never sent; chat is never locked. The timer works as in other rooms.
- [ ] A message that races the end of the session is still refused with `CHAT_LOCKED` and not saved, in a chill room too.

**`GET /api/rooms`** (shape in `CONTRACTS.md`)
- [ ] Optional filters, all combined with AND: `topic` (slug of the primary topic), `level` (`difficultyLevel`), `state`, `q` (1 to 100 characters after trim, found anywhere in title, description or topic name, ignoring case; `%`, `_` and `\` are plain characters). A bad value is 400; an unknown topic gives an empty list.
- [ ] `page` 1 to 100, 12 rooms per page, `hasMore`. Order: online count, newest, id. With unchanged rooms and counts, the pages together hold every match exactly once.
- [ ] `participantCount` is the online count at the moment of the request, everywhere a list, the preview or last-session shows it. Viewers, dropped people and HTTP-only joins do not count. `POST /api/rooms` keeps its `participantCount: 1`, the join its 0.
- [ ] Every room has `state`. `history` is as before and is not filtered or paged.
- [ ] The number of queries does not grow with the list: one for the live rooms, one for the public list, and one batch of host names shared with `history`.

**`GET /api/rooms/:slugOrId/preview?inviteCode=`**
- [ ] Finds the room by slug or id. Unknown: 404.
- [ ] Always answers `roomId`, `join` and `silent`: each `{ allowed, code }` from the entry policy, `code: null` when allowed. A banned user sees `BANNED`; someone already inside a full room is allowed.
- [ ] `preview` holds title, topic, host name, phase, state, timer, online count and capacity. It is `null` whenever `silent.allowed` is false. So a private room shows nothing about itself to someone without a valid invite, not even its title, and the same to a holder of a bad code.
- [ ] No chat, questions, goals, viewer count or names of anyone but the host. It writes nothing and joins nothing.

**Silent entry**
- [ ] The entry policy (`canEnter` in `rooms/policy.ts`) takes `silent`. Silent skips only the `ROOM_FULL` check. It replaces `canRead` and the made-up `inside: true` for lurkers in `checkEntry`.
- [ ] `POST /api/rooms/:roomId/join { silent: true, inviteCode? }` applies the policy, writes nothing at all (so no sweep of stale stays either), and answers like a join, with `sessionId: null` if no session is open.
- [ ] `room:join { lurk: true, inviteCode? }` applies the same policy and needs no member row. The HTTP call before it is not required. `sessionId` becomes optional in `room:join`.
- [ ] A visible `room:join` still needs an active member row (`NOT_A_MEMBER`).
- [ ] After watching, chatting refused, disconnecting and coming back: a viewer without membership has no row in `room_members` or `session_participants` and no event in `domain_events`; `roomsJoined`, history, last-session, summary, minutes, achievements and feed do not change. An existing membership is not touched either.
- [ ] `GET /api/rooms/:roomId/messages` (018b) uses the silent policy, with `inviteCode?` in the query. `NOT_A_MEMBER` is no longer returned there.
- [ ] The second check during `room:join` (016b) works for viewers too: closing the room in that moment never leaves a viewer inside. For a viewer, `recheckSocketMember` applies the silent policy again, with the code.

**Rejoin and topics**
- [ ] `GET /api/users/last-session` also has `state`, `participantCount` and `join: { allowed, code }`, so the client knows whether one click will work.
- [ ] `GET /api/topics`: active topics with `{ id, slug, name, category, levelHint }`, most used by public active rooms first, then by name, at most 100. A topic used only by non-public rooms is not listed.
- [ ] Creating a room with a `topic` that equals an existing topic's name, ignoring case, uses that topic and keeps its name. Today "Data Structures & Algorithms" would create a second topic beside the seeded `dsa`.

**Compatibility**
- [ ] `frontend/` typechecks and its tests pass, with only the exception under Scope. `architecture.test.ts` passes unchanged.

## Design
- **`sessions` tells about live rooms with one export,** `liveRooms()`: `Map<roomId, { sessionId, online, state }>` for every room with an open session. It replaces the ports `busyRoomIds` and `liveSessions` of `rooms`, and `busy` and `live` in `sessions/repository.ts`. The online count comes from `presence.visible()` (017), which the service already has: distinct users per `sessionId`.
- **The public list is one statement in `rooms/repository.ts`:** the live map goes in as arrays, `LEFT JOIN unnest($1::uuid[], $2::int[], $3::text[]) AS live(room_id, online, state)`. Postgres then filters, sorts and pages exactly, and `rooms` names no session table. Read 13 rows to know `hasMore`. Mark it `shortcut: sends all live rooms to the query, revisit at thousands of live rooms`.
- **Query strings** are parsed in the handler with a schema of `packages/contracts`, as `messagesQuerySchema` is today; `validate` covers only body and params.
- **`rhythm(roomId, tx?)`** in `sessions`: `{ phase: RoomPhase | null, onBreak: boolean }`. It replaces `phase(roomId)` and keeps two of its rules, which tests hold: an ended session reads as `PROBLEM` without a break (in a chill room too), and a room without any session row is an error, not an open chat. The pure function `stateOf(cycleType | null)` in `sessions/policy.ts` is the only place that maps a cycle to a room state.
- **Chill is known to `rooms` only.** `sessions` may not read `study_rooms`, and `session_mode` cannot tell a chill room from a discussion. So `rooms` exports `isChill(roomId, tx?)`; `rhythm`, `setPhase` and `snapshot` in `pomodoro.ts` ask it. The stored phase of a chill room stays `PROBLEM`; it becomes `null` only on the way out.
- **Answers to a question:** `lockDiscussion` stays as it is; its falsy result means "not the current session". Only the chat case in `questions.ts` then calls `rhythm(roomId, tx)`. Asking, voting and accepting must not read `pomodoro_cycles`: `snapshot-order.test.ts` locks that table while they run, and expects exactly one waiting read of it per join.
- **Preview** belongs to `rooms`. `sessions` supplies one more port, `livePreview(roomId, userId)`: phase, timer, server time, state, online count, `inside` and `insideCount`. The preview, `last-session` and `readAccess` ask the policy with plain reads, without the row locks of `checkEntry` and `places`; the join checks again under the lock. The slug is tried first if the value is not shaped like a UUID; slugs always end in a random suffix, so the two cannot be confused.
- **Lock order:** `study_rooms`, `room_sessions`, `session_participants`, `pomodoro_cycles`, `pomodoro_segments`, `session_goals`, `questions`, `room_messages`, then `domain_events` and the per-user advisory locks. This spec adds no lock.
- **After waiting for a lock, read in a second statement;** the waiting one still sees the old rows. So `rhythm` is its own statement after `lockDiscussion`.
- **Emit after the commit. Never swallow a database error:** no `catch` that turns it into "open", 0 or an empty list.
- **Snapshot replay (024):** `room:join` reads at most three times and replays goal and question events. Keep that loop; this spec adds no event to it.
- **New room:** `session_mode` in the database allows only four values, so a chill room's session uses `discussion`. Extend the mapping in `startSession`; passing `roomType` through would fail the check. (`enter` reopens every room with `focus`, and nothing reads the column; leave that.)
- **Order of work:** rhythm, list, silent entry, preview and rejoin, topics. One commit each.

## Decisions (Opus's call, override if wrong)
- **A viewer has no row at all.** A row with a special status would have to be left out in every count, now and later. The invite travels with `room:join` instead, also on a reconnect. Known limit: if the invite expires while they watch, the next reconnect is refused with `INVITE_INVALID`.
- **Silent watchers may read older messages** of what they can already see live.
- **A paused break is still a break, a paused focus still `focusing`.** Client and server then agree without a clock.
- **Focus Mode (FR-15) needs nothing from the server.** Folding the chat, muting and hiding notices are each person's own choice on their own screen.
- **`participantCount` in lists changes from open stays to people online,** because FR-03 asks for who is really there. A card may show 9 of 10 while a dropped person's place is still held for 30 s; `join.code` in the preview tells the truth.
- **Pages by number.** Counts move while someone browses, so a room may show up on two pages; clients drop repeated ids. A cursor on a changing count would not be better.
- **`preview: null` instead of an error,** so a client can show "This room is private" or "closed" from `code` in one way.
- **Topics are matched by name on creation** instead of adding `topicId`: it also stops duplicates from today's form.
- **The old room types `mixed` and `private` stay valid.** Existing rooms use them.

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{rooms,sessions,discussion}/**`, `backend/src/main/container.ts`, `backend/tests/**` as listed
- Agreed exception to the area rule: in `frontend/src/features/room/**`, only what the type checker needs for a fourth phase, a `null` phase and a `null` session id of a silent join: a `SUMMARY` entry in `PHASE_COLORS` and `PHASE_DESCRIPTIONS` (`constants.ts`), wider types, and guards for `null`. `PHASES`, the list of buttons, stays as it is. No new screens and no other behaviour. The guards are type-level only, as few lines as possible, in a commit of their own.
- **Beside 027, not beside 027b:** 027 edits the same folder. Whichever of 025 and 027 is merged second first merges `Pbi-with-love/r1-foundation` into its own branch, repairs types and conflicts there, and runs the full gate again before review. 027b waits until 025 is merged.
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{identity,progress}/**` (024b changes identity), the rest of `frontend/**`, `docs/**`; onboarding and reports (026)

## Tests (written test-first by the area worker)
Worker commits `test(025)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/rhythm-policy.test.ts`: the chat lock for every phase (and `null`) with and without a break; `stateOf`.
- `backend/tests/integration/socket/rhythm.test.ts`: `SUMMARY`, also after a restart; chat in `PROBLEM`, plain and as an answer to a question, before, during (running and paused) and after a break that ends by itself and by cancel; a chill room: snapshot, `room:phase:set`, chat, an answer, timer, a message racing the close, session end with a viewer left.
- `backend/tests/integration/http/explore.test.ts`: each filter, combinations, bad values, `100%` and `a_b` as text; 30 rooms over three pages with equal counts and equal `created_at`; order after people join; online count with two tabs, a viewer, a dropped person and an HTTP-only join; private, unlisted and closed rooms never appear, whatever the filter; query count for 2 and 12 rooms.
- `backend/tests/integration/http/preview.test.ts`: by slug and id; public, full, closed, banned, private as outsider, with a valid, expired and foreign code, as member and host; for the refused cases the body contains neither title, topic, host name nor description; an account name used only by a viewer, and one used only by a participant, are not in the body; row counts unchanged.
- `backend/tests/integration/socket/silent-entry.test.ts`: every line under "Silent entry", comparing the row counts of all tables before and after; a viewer in a private room by invite, after the invite is revoked; close during a silent `room:join`.
- `backend/tests/integration/http/topics-list.test.ts`: order, limit, a private-only topic, matching by name.

Edits to existing tests, all in the red commit, nothing beyond this list (paths under `backend/tests/`):
- `integration/http/module-parity.test.ts`, "busy rooms outrank newest rooms": join the first rooms with sockets, because rows no longer count. The order it checks stays.
- `integration/http/rooms.test.ts`: `state` in the exact `Room`; the lobby and history entries of the HTTP-only host have `participantCount: 0`.
- `integration/http/users.test.ts`: `state`, `participantCount` and `join` in the exact last session.
- `integration/http/messages.test.ts`, "only an active member ... can read": an outsider and a member who left may read a public room (200). Everything else in it stays.
- `integration/http/validation.test.ts`: `roomType: 'chill'` is valid now; use another bad value.
- `integration/socket/trust-holes.test.ts`, "removed and inactive memberships cannot join even invisibly": only the visible join is refused.
- `integration/socket/room-entry.test.ts`: the last check of the `ROOM_FULL` case, a lurking outsider now gets in.
- `unit/roomService.test.ts`: the fakes `busyRoomIds` and `liveSessions` become `liveRooms`. `unit/topicService.test.ts`: only if the type of its fake requires it.
- `unit/socketPolicy.test.ts`: the new input of `canChat`. `unit/entry-policy.test.ts`: rows for `silent`.
- `packages/contracts/tests/schemas.test.ts`: `room:join` without `sessionId` is valid, so it needs another invalid example; rows for `SUMMARY`, `chill`, `silent`, `inviteCode` and the new queries.
- These pass unchanged, and a failure there is a bug in the code: `architecture`, `join-recheck`, `migrations`, `durable-timer-migration`, `access`, `snapshot`, `snapshot-order`, `chat-close-race`, `handler-errors`, `chat-ids`, `question-anonymity`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `Room.state` and `participantCount`, "Chat lock, phases and room types", `GET /api/rooms`, `GET /api/rooms/:slugOrId/preview`, `silent` on the join, `inviteCode` on `room:join` and on `GET .../messages`, `GET /api/users/last-session`, `GET /api/topics`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong
- Never: log invite codes, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should the number of viewers in a room be limited? With P2P video every viewer costs each camera one more upload. Default: no limit now; the UI spec limits cameras to 4.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_025`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && npm run lint -w frontend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_025 TEST_REDIS_URL=redis://127.0.0.1:6379/8 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_025?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/8 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha of each step
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- The full `git diff` of `frontend/`
- Where the entry policy and the chat lock are called from
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
