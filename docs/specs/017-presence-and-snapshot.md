---
area: be
depends_on: [016b]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 017: Real attendance, one tile per user, and a room snapshot

## Goal
Make "who is in the room" true: a closed tab, a dropped network or a crash ends attendance at the right moment, two tabs are one person, and `room:join` answers with everything a client needs to draw the room (FR-12, NFR-04, NFR-05).

## Words used here
- **Visible socket:** in the room and not lurking. **Viewer:** a user with only lurking sockets in the room.
- **Stay:** one attendance row (`session_participants`). **Open:** `left_at IS NULL`. **Stale:** open and `last_seen_at` older than 30 s.
- **Seen stay:** a socket has confirmed it at least once, `last_seen_at > joined_at`. HTTP join and create write both columns with the same value, so a stay opened over HTTP is unseen until the first visible `room:join`.
- **Tile:** what clients show for one user: a visible socket, or an open seen stay without one (`connected: false`).

## Acceptance criteria

**Ticker (`platform/ticker.ts`)**
- [ ] `createTicker()` returns `add(name, everyMs, job)`, `start()`, `run(name)`, `stop()`. It knows no module. `main/container.ts` adds the jobs.
- [ ] A job never overlaps itself: a tick is skipped while the job runs, and `run(name)` then returns the run in progress. Jobs do not wait for each other.
- [ ] A job that throws or rejects is logged as `[job <name>]` and runs again at the next tick.
- [ ] `stop()` cancels the timers and resolves after running jobs have finished. Nothing starts afterwards.

**Start and stop**
- [ ] `main/start.ts` exports `startServer(config)`, which builds the container, listens, and returns `{ ticker, stop }`. `src/server.ts` calls it, starts the ticker, and calls `stop` on `SIGTERM` and `SIGINT`.
- [ ] `stop()` in order: ticker, Socket.IO and HTTP, the per-socket queues (so the disconnect handlers finish their writes), then Postgres and Redis. After it, `startServer` works again in the same process and on the same port.

**Attendance**
- [ ] One job, `attendance`, every 10 s: first set `last_seen_at` for all users with a visible socket, in one `UPDATE` for all rooms; then close stale stays. If the update fails, nothing is closed in that run.
- [ ] A disconnect without another visible socket sets `last_seen_at` to that moment and leaves the stay open. The user has 30 s from there.
- [ ] A stale stay is closed with `left_at = last_seen_at`. `room:join` and HTTP join close the room's stale stays before they start, so a return after more than 30 s, or the first join after a long crash, always gets a new stay.
- [ ] A return within 30 s continues the same row, over HTTP or socket.
- [ ] `room:leave` closes the stay at once if the user has no other visible socket in the room. `POST /api/rooms/:roomId/leave` follows the same rule, so it does nothing while a visible socket is still there.
- [ ] When the last open stay of a session closes, in whichever way, the session ends in the same transaction with `ended_at` = the latest `left_at`. The next join opens a new session; this includes `room:join`, which no longer answers `ROOM_CLOSED` for an active room without a session.
- [ ] Viewers have no stay and use no place. A lurking `room:join` opens no session and no stay, is not refused with `ROOM_FULL`, and closes the user's open stay if they have no visible socket.
- [ ] A user with a visible socket always has an open stay, also when another tab leaves at the same moment.

**Tiles**
- [ ] Tiles are grouped by `userId`. `socketId`, mic, camera and screen sharing come from the user's newest visible socket; `socketId` is for signalling only. A status change applies to all of the user's visible sockets in the room.
- [ ] A tile with `connected: false` has `socketId: null`, all media `false` and status `reading`. After a server restart it is still listed, with name, avatar, headline, level and role from the database.
- [ ] A new visible socket takes its status from the payload (`status`, new and optional), else from the user's other visible socket, else `reading`.
- [ ] Media, status, lurking and room live in `socket.data`. No module-level map holds people; `roomStore` keeps only phase and timer until 018. Those now survive while the session is open and are cleared when it ends, not when the last socket leaves.

**Events** (shapes in `CONTRACTS.md`)
- [ ] `room:join` acks `data: RoomSnapshot`, and the socket also gets the same object as `room:snapshot`. The socket is in the Socket.IO room before anything is read for it.
- [ ] `participant:joined` when a tile appears, `participant:updated` when an existing one changes (disconnect, return, second tab, status, media, role change over HTTP), `participant:left` when it goes (leave, stale, kick, ban). Not sent when a room is closed. `participant:joined` goes to everyone but the joining socket, the others to the whole room.
- [ ] `room:viewers` goes to the room when the number of viewers changes.
- [ ] A user who only joined over HTTP, or a viewer, never appears in `participants` or in any `participant:*` event.
- [ ] All old events are still sent, with their old shapes and at their old moments: `room:joined`, `room:user-joined`, `room:presence`, `room:user-left`, `participant:status`, `participant:media`, `participant:screen-share`. Their lists hold connected people only, one entry per user; `room:joined.participants` leaves out the user's own tabs. A dropped socket still sends `room:user-left` and `room:presence` at once.
- [ ] Today's frontend works without a change and `frontend/` typechecks. `architecture.test.ts` passes unchanged.

## Design
**One place for each later hook.** Spec 019 writes an event in the same transaction at two points. Keep each in one function, and add no event code now:
- `closeStays` in the sessions service is the only code that sets `left_at` (leave, stale, kick, ban, room close). It returns what it closed.
- `endSession` is the only code that sets `ended_at`. `closeStays` calls it when no open stay remains; closing a room calls it directly only if the session had none.

**`closeStays`, inside one transaction per room:**
1. Lock the open session: `SELECT ... FROM room_sessions WHERE room_id = $1 AND ended_at IS NULL FOR NO KEY UPDATE`. `FOR UPDATE` would block chat inserts through their foreign key.
2. For leave and stale: drop users who have a visible socket now. This check is a port and runs synchronously after the lock.
3. Set `left_at` to now, or to `last_seen_at` if the stay is stale. That one expression serves every caller, so closing a room after a crash also adds no hours.
4. End the session if nothing is open.

Lock order everywhere: `study_rooms`, `room_sessions`, `session_participants`. The entry transaction (016) takes the same session lock when it looks for the open session; if the session ended while it waited, the query returns no row and it opens a new one. The `last_seen_at` update picks its rows with `FOR NO KEY UPDATE SKIP LOCKED`, so it never waits and cannot deadlock.

**Time.** Use the database clock, `clock_timestamp()`: `now()` is the start of the transaction, which may have waited for a lock, and could put `left_at` before `joined_at`. A new stay writes `joined_at` and `last_seen_at` from one single reading.

**Visible `room:join`:**
1. Close the room's stale stays (own transaction).
2. Entry transaction (016).
3. If still connected: `socket.join`, set `socket.data`.
4. The re-check of 016b.
5. Confirm the stay (`last_seen_at`). If no open stay is left, because another tab left in between, run step 2 once more; a refusal undoes the join.
6. Read stays, roles, profiles and messages. Then read the sockets, build the snapshot and emit, with no `await` between those three, so live state is never old.

HTTP join sets `last_seen_at` only on a stay that is already seen; otherwise a user who never connected would turn into a tile.

**Announcing.** Every emit happens after the commit. All callers of `closeStays` hand its result to one function that sends `participant:left` and, if the session ended, clears the room's phase and timer. For kick and ban, `rooms` owns the transaction: the 016b port that closes attendance returns the result, and `rooms` hands it unread to the port that removes the sockets after the commit.

**Ports and exports**
- `rooms` exports `memberRoles(roomIds): Promise<Map<roomId, Map<userId, role>>>`.
- `rooms` declares one new port, `memberChanged(roomId, userId)`, called after a role change commits; `sessions` answers with `participant:updated` if the user has a tile.
- `identity`: `PublicProfile` gains `headline` and `level`.
- `discussion` exports `messagesWithReactions(roomId)`, built on `recentMessages`; `sessions` declares it as a port. The HTTP join response does not change.
- Grouping sockets and stays into tiles is a pure function without Socket.IO types, in its own file.

## Decisions (Opus's call, override if wrong)
- **The 30 s start at the disconnect,** not at the last 10 s beat, so the promise "back within 30 s" holds. A stay closes 30 to 40 s after the drop, with the right `left_at`. After a crash (no disconnect handler) the start can be up to 10 s earlier.
- **A restart must finish within the 30 s.** After a longer outage the stays end at the moment it began. A longer grace after boot would let a crash of hours count as study time.
- **Update and close are one job in a fixed order.** As two jobs, a recovering database could let the sweeper close people who are online.
- **"Seen" is derived from two existing columns.** Without it, a silent viewer would show up by name between HTTP join and `room:join`.
- **A viewer uses no place** (016 said it does, because HTTP join opens a stay). The HTTP join of a viewer is still refused when the room is full.
- **The snapshot is both the ack and an event,** as planned. Clients use one of them.
- **Status in the `room:join` payload** lets a returning client keep "stuck" without the server storing it.
- **Clients queue events that arrive before the snapshot and apply them after it** (written in `CONTRACTS.md`, used by 022). A leave between reading and sending would otherwise leave a ghost tile.
- **`sessionId` stays required and ignored in `room:join`.** An existing test pins it, and the clean-up spec after 022 removes it with the old events.
- **Known limit until 022:** today's frontend, open in two tabs, still shows the user their own other tab, because it hides only its own socket. Everyone else sees one tile.
- **Newest socket = last in Socket.IO's room set,** which keeps join order. Mark it `shortcut: one server process, store a join time when a second one runs`.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/server.ts`, `backend/src/main/**`, `backend/src/platform/**` (ticker; waiting for the queues and typed ack data in the pipeline; closing Redis), `backend/src/modules/sessions/**`, and the smallest needed parts of `rooms`, `identity` and `discussion` named under Design, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, `backend/migrations/**` (no schema change is needed), `backend/tests/unit/architecture.test.ts`, `frontend/**`, `docs/**`; timer storage, phase storage and who controls the room (018); domain events, metrics and focus minutes (019); goals and questions in the snapshot

## Tests (written test-first by the area worker)
Worker commits `test(017)` red first; tests are read-only after that commit. No test waits for 10 or 30 s: age a stay with SQL (move `joined_at` and `last_seen_at` back by the same interval), then `runJob('attendance')`. Drop the network with `socket.io.engine.close()`, close a tab with `disconnect()`.

New:
- `backend/tests/unit/ticker.test.ts` (fake timers): interval, no overlap, `run` during a run, a throwing and a rejecting job, `stop` during a run.
- `backend/tests/unit/tiles.test.ts`: the grouping function: two tabs, newest socket, a viewer with and without a visible tab, disconnected, unseen stay, viewer count.
- `backend/tests/integration/db/server-process.test.ts`: `node src/server.ts` as a child process on a free port answers `/health`, and exits with code 0 within 5 s after `SIGTERM`.
- `backend/tests/integration/socket/attendance.test.ts`:
  - tab closed: after the job at 31 s, `left_at` equals `last_seen_at`, the others get `participant:left`, and the last person's session has `ended_at` = that `left_at`;
  - drop under 30 s: same row, `participant:updated` twice (off, on), no `participant:left`; drop over 30 s without the job: `room:join` closes the old row and opens a new one;
  - two tabs: closing or leaving one changes nothing in the table; leaving the second closes it; HTTP leave with an open tab does nothing;
  - the job moves `last_seen_at` for connected users of several rooms with one `UPDATE`, not for viewers, and never closes a connected user whose row was aged;
  - a whole room dropping for 200 ms: same session and rows, phase and timer still in the snapshot;
  - a long crash: rows aged by 10 hours give no minutes for those hours after the job, after a join, and after closing the room over HTTP;
  - kick closes the last stay and ends the session; a viewer never has an open stay, may join a full room, and can stay when the session ends;
  - races, made certain by holding the session row from a separate client and waiting for blocked backends as in 016: the last person leaves while another joins (the joiner ends in an open session); one tab leaves while another joins (an open stay remains).
- `backend/tests/integration/socket/snapshot.test.ts`: every field; ack equals the event; 51 messages give the last 50, oldest first, with reactions; two tabs are one participant with the newest `socketId`; role change over HTTP reaches the tile; `room:viewers` counts; a user who only joined over HTTP is absent; a viewer never appears by name; a message sent by another socket during a join is in the snapshot or arrives as `chat:new`.
- `backend/tests/integration/socket/restart.test.ts`: with two people in the room, `restart()`, then one returns: both are listed, the other with `connected: false` and a full profile; both continue their rows.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `tests/helpers/boot.ts`: start with `startServer(config)` without starting the ticker; export `runJob(name)` and `restart()` (same port). Every other helper and call stays.
- Specs 015 and 016 tests that expect `ROOM_CLOSED` for an active room without a session, `ROOM_FULL` or a new stay for a lurking `room:join`, or call HTTP leave while that user's socket is in the room: change only that expectation.
- A test that compares the full list of events a socket received may add the new event names.
- Tests that build the room store for people or lurkers follow its new shape.
- `packages/contracts/tests/schemas.test.ts`: rows for `status` in `room:join`.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): `LiveParticipant` and `RoomSnapshot`, `room:join` (`status`, ack data, viewers), `room:snapshot`, `participant:joined`, `participant:updated`, `participant:left`, `room:viewers`, the client rule for early events, the deprecated events, `POST /api/rooms/:roomId/leave`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, schema changes, edits outside scope, a test or contract that looks wrong
- Never: edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- None.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_017`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_017 TEST_REDIS_URL=redis://127.0.0.1:6379/3 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_017?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/3 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rnE "left_at ?=|ended_at ?=" backend/src/modules/sessions` showing one place each that closes a stay and ends a session
- The existing test expectations that changed, one line each
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
