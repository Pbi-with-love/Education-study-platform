---
area: fe
depends_on: [018, 021, 031c, 031d]
parallel_with: [019, 019b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 022: One room state, and coming back after a network drop

## Goal
Hold the live room in one reducer fed by the snapshot, and bring the user back into the room by themselves after a drop, with a fresh token, all messages and one tile per person (NFR-04, FR-12, FR-18). Spec 022b follows with pending chat messages, the achievement event, the quiz removal, lint and boundaries.

## Words used here
- **Stay:** from a successful HTTP join until leave, kick, ban, close or a refused return. Leaving the page does not end it.
- **Live:** the socket is connected and the snapshot has been applied. Otherwise the stay is `joining` (first time) or `reconnecting`.
- **Others:** participants whose `userId` is not mine.

## Acceptance criteria

**State (`features/room/state/roomReducer.ts`, pure: no React, socket, clock or random values)**
- [ ] Holds room, `sessionId`, connection (`joining`, `live`, `reconnecting`), lurking, phase, timer, clock offset, participants, messages with their reactions, `controllerUserId`, status text. Everything about people is keyed by `userId`; `socketId` is read only by the media code.
- [ ] While not live, room events are queued in arrival order. The snapshot replaces the state, then the queue is applied, then it is live. A new join attempt starts with an empty queue. `room:closed` and `member:removed` are never queued; they end the stay at once.
- [ ] Every event is safe to apply twice: participants are replaced by `userId`, a known message `id` is ignored, one reaction per user and emoji. Events of another `roomId` are ignored.
- [ ] Messages after a return: my messages older than the snapshot's first one, then the snapshot's. If the snapshot has 50 messages and none of them is known to me, only the snapshot's stay, so the list never hides a gap.
- [ ] Clock offset = `serverTime` minus the local time when the snapshot arrived (passed in with the action). The countdown uses it, never goes below `00:00`, and stays there until `pomodoro:ended`.

**People and controls**
- [ ] Two tabs of one person are one tile. My own other tab is not shown as another person, and never gets a video connection from me.
- [ ] A participant with `connected: false` keeps the tile and shows "Reconnecting..." instead of the status. "N connected" counts connected people only; "N visible in room" counts tiles.
- [ ] My status is the one in my own participant entry, so it follows a change made in another tab.
- [ ] Phase and Pomodoro controls show only while `controllerUserId` is me, and appear or disappear on `room:controller`. "Close" shows only for the room's host.

**Commands**
- [ ] Every command except signalling is sent with an ack and a 10 s timeout. `{ ok: false }`, a timeout or a drop before the ack shows a toast (`sonner`, from 021). Nothing fails silently.
- [ ] Nothing but signalling is emitted while not live, so no command sits in Socket.IO's buffer. A command given then shows "You are offline. Try again when you are back in the room."
- [ ] Chat text stays in the input until the ack is ok. 022b replaces this with pending messages.
- [ ] Mic and camera switch locally at once, also while offline. On a return `room:join` carries the current state; if it changed between that and the snapshot, `participant:media` follows.

**Coming back**
- [ ] On a drop the room stays on screen with a small strip, "Connection lost. Reconnecting...". It is a `role="status"` region that is always rendered and empty otherwise. The strip is text, not colour only.
- [ ] Each attempt, in order: refresh the access token, connect with it, `room:join` with room, last `sessionId`, `lurk`, media and my last `status`, apply the snapshot. No second `POST /api/rooms/:roomId/join`, no new camera request.
- [ ] The first attempt starts at once, the next ones 1 s after a failure, or at once on the browser's `online` event. Never two at the same time. After one successful refresh, later attempts of the same outage reuse that token.
- [ ] The user is live again within 3 s after the network returns.
- [ ] After the snapshot all peer connections are closed and built again; remote video returns without a reload.
- [ ] Status text: back in the same session, "You are back in the room."; `sessionId` changed, "The last session ended while you were away. You are in a new one."
- [ ] Leave while reconnecting goes to the lobby at once and stops the attempts, also one that is waiting for an answer.

**When the way back is closed** (one table in `state/messages.ts`; other codes show the server's `message`)

| Cause | Result |
|---|---|
| refresh answers 401 or 403 | stay ends, `/login`; after login the room's join screen. No further attempt. The text for 401 is "Your session has ended. Please log in again.", for 403 the server's `message` |
| refresh fails in another way, no connection, ack timeout, `INTERNAL`, `RATE_LIMITED` | next attempt |
| the server itself disconnects the socket (`io server disconnect`) | like a drop, with a new refresh first, so that the refresh can say why (055b); if it happens again before I am live, as in the next row |
| handshake refused although the token is fresh | lobby, "We could not reconnect you. Join the room again." No further attempt |
| `member:removed` `kicked` | lobby, "You were removed from this room. You can join it again." |
| `member:removed` `banned`, ack `BANNED` | lobby, "You are banned from this room." |
| `room:closed` | lobby, the event's `message` |
| ack `ROOM_CLOSED` / `ROOM_NOT_FOUND` | lobby, "This room was closed while you were away." / "This room no longer exists." |
| ack `NOT_A_MEMBER` | lobby, "You were removed from this room while you were away." |
| ack `INVITE_REQUIRED` / `ROOM_FULL` | lobby, "You need an invite to join this room." / "The room filled up while you were away." |

- [ ] "Lobby" follows 020: on a `/rooms` path the URL becomes `/rooms`; on another page the user stays there and also gets the message as a toast.
- [ ] A first `room:join` that is refused ends the stay in the same way, with the server's `message`. A first connection that fails goes into the same attempts as a drop.
- [ ] Ending a stay for any reason stops the camera, closes the peers and the socket, and removes all listeners. An ack or event that arrives later changes nothing and shows nothing.

**Tokens (`lib/http.ts`)**
- [ ] One exported `refreshSession()` is the only code that calls `/api/auth/refresh`; `http()`, `restoreSession()` and the reconnect use it. Its error carries `status`, `code` and the server's `message`.
- [ ] Two tabs of one browser that come back together both stay logged in.

**Clean-up**
- [ ] `features/study-room` is now `features/room`, imported from outside only through its `index.ts` (tests may import its files).
- [ ] Nothing in `frontend/` listens to a deprecated event. This prints nothing: `grep -rnE "on\(['\"](room:(joined|user-joined|presence|user-left|close:error)|participant:(status|media|screen-share))['\"]|fixtureRoomJoinedPayload" frontend/src frontend/tests frontend/e2e`
- [ ] No baseline image changes.

## Design
```
features/room/
  index.ts                 the only door
  state/roomReducer.ts     state, actions, reducer, selectors (others, me, canControl)
  state/roomConnection.ts  plain TypeScript: listeners, join, attempts, send(event, payload)
  state/messages.ts        code -> text
  state/RoomProvider.tsx   HTTP join and leave, media, cache updates from 020; gives state and commands through useRoom()
  media/                   useLocalMedia, useWebRtc
  hooks/useLobby.ts, components/, constants.ts, format.ts, types.ts
```
- **`RoomProvider` sits in `app/layout.tsx`, above the routed pages.** Props: `currentUser` and `onSessionLost`. The shell reads the current room from `useRoom()`, which replaces 020's "current room changed" callback prop. A changed or missing `currentUser` ends the stay.
- **`pages/StudyRoom.tsx`** only picks the view: logged out, join screen, lobby, room. It stays mounted and hidden on other pages as in 020, because the remote `<video>` elements also play the sound.
- **The snapshot is read from the ack of `room:join`.** The server sends the same object as `room:snapshot`; we do not listen to it. One answer then covers success and refusal.
- **We run the attempts ourselves:** `io(url, { autoConnect: false, transports: ['websocket'], reconnection: false, timeout: 5000 })`. The built-in reconnect cannot wait for a new token, or stop on a 401 or 403. Bind every listener before the first `connect()`. Emit `room:join` in the `connect` handler, not before.
- **A refused handshake** is `connect_error` with `socket.active === false`; do not read its message. With `active === true` it was only the network.
- **`disconnectSocket()` must also stop a socket that is still connecting.**
- **Two tabs:** the server replaces the refresh token on each use and clears the cookie on a 401, so two tabs refreshing at once would log the user out. Run the refresh inside `navigator.locks.request('nexus-refresh', ...)`, directly if `navigator.locks` does not exist (jsdom).

**Media.** `useWebRtc` keeps its peers by `socketId`; a tile finds its stream through the participant's current `socketId`.
- After a snapshot, offer to every other connected participant (as today, the one who joins offers).
- When a participant goes `connected: false` or leaves, close the peer of their last `socketId`. A failed peer closes only the peer; today it also removes the person from the list.
- A connected participant whose `socketId` has had no peer for 3 s gets an offer from us. This repairs a failed connection and covers someone closing the newer of two tabs.
- If both sides offer at once, the one with the smaller own socket id ignores the incoming offer and the other accepts it. Errors from candidates of an ignored offer are dropped.
- Signalling is sent without an ack: a target that has just left is normal, and the 3 s rule repairs the rest.

**Joins that are no longer wanted (found in the 020 review)**
- [ ] Logging out, leaving or closing the join screen while a join is pending never turns the camera or mic on afterwards; any stream that still arrives is stopped at once.
- [ ] Starting a join of room B while room A's join is pending ends in room B only: A's result is dropped and A is left.

**Left over from 031d (same commit as the leftovers of 031c)**
- [ ] `frontend/docs/style-guide.md`: the hover and press mixes and the token table say what `index.css` really holds.
- [ ] `e2e/interaction.spec.ts`: the sweep at 375 px is split or gets a higher time limit (it uses 96 of 120 s), nothing else changes there (allowed edit); the selectors follow the moved files and new controls.
- [ ] Menu and select items show a press change with the mouse too; `input.tsx`, `textarea.tsx`, `ChatPanel.tsx` and `StudyLobby.tsx` use the shared duration and easing tokens (`components/ui/{dropdown-menu,select,input,textarea}.tsx` may be edited for this only).

**Left over from 031c (first commit after the move, `fix(022): leftovers of 031c`)**
- [ ] One place scrolls the chat: remove the second scroll on a new message (`useChat.ts` and `ChatPanel.tsx` both do it).
- [ ] A new message moves the list to the end only if the reader was at the end, or if the message is their own. Otherwise the list stays where it is and a button "New messages" appears above the composer; it goes to the end and disappears there. Coming back from another page keeps the reading position in the same way.
- [ ] Remove the resize listener in `RoomHeader.tsx`: it exists only for the shot script. `e2e/shots.spec.ts` closes the menu before it resizes (allowed edit).
- [ ] At 375x812 with a two-line title and a running timer the open pane is at least 420 px high. Measure first; change nothing if it already is.
- [ ] Remove `PRIVATE_AI_SUGGESTIONS` from `constants.ts`: a leftover of the removed AI that nothing uses.

## Decisions (Opus's call, override if wrong)
- **Split in two.** State and reconnect are one worker's job; lint, boundaries, pending chat, the achievement event and the quiz are 022b.
- **Fixed 1 s between attempts,** no growing delay, because of the 3 s promise. Mark it `shortcut: fixed delay, add backoff when many users reconnect at once`.
- **Always refresh before reconnecting,** even if the old token may still work: one rule, no clock check.
- **Any 403 from refresh ends the stay, whatever its code.** The server knows me and says no, so trying again is pointless. Spec 055b is the first to send one.
- **Going to `/login` after a 401 or 403 applies to the room only.** Other pages keep today's behaviour (open question in 020).
- **"Session replaced" is a message, not an end:** several tabs per user are allowed, so the only thing that can be replaced is the room's session.
- **My status waits for the server's answer** instead of switching at once. One source, and right in both tabs.
- **`sessionId` is still sent in `room:join`, `chat:send` and `pomodoro:start`,** because the schemas still have it. The clean-up spec drops it.
- **`room:viewers` is not used yet.** No screen shows it (026).

## Scope
- May edit: `frontend/src/features/study-room/**` (moved with `git mv` to `frontend/src/features/room/**`), `frontend/src/pages/StudyRoom.tsx`, `frontend/src/app/**`, `frontend/src/App.tsx`, `frontend/src/lib/{http,socket}.ts`, `frontend/src/services/authService.ts` (`restoreSession` only), the tests listed below
- Must not touch: any `package.json` or lockfile, `frontend/e2e/*-snapshots/**`, `frontend/src/components/ui/**`, other features and pages, `packages/**`, `backend/**`, `docs/**`, `.github/**`; the quiz, the achievement toast, lint and `index.ts` of other features (022b); older message pages; screen sharing
- Commit the plain move with its import fixes first, `feat(022): move study-room to room`, so the rest can be reviewed.

## Tests (written test-first by the area worker)
Worker commits `test(022)` red first; tests are read-only after that commit. Use fake timers for delays, never real waiting in Vitest.

**New**
- `frontend/tests/room/roomReducer.test.ts`, table-driven: every event on a live state; twice in a row; for another room; each event queued before the snapshot; join and leave of one person in the queue; my own entry from another tab; `connected: false`; message merge (overlap, no overlap with fewer than 50, no overlap with 50, same id); new `sessionId`; controller change; offset with a clock 5 minutes fast and slow, paused timer, past `endsAt`.
- `frontend/tests/room/roomConnection.test.ts` (fake socket, fake timers): order refresh, connect, join; no emit before `connect`; payload on return; every row of the "way back" table, a 403 with an unknown code and one without a code included, and one and two disconnects by the server; first join refused; 1 s delay, `online`, no overlapping attempts, one refresh per outage; leave during the refresh, the connect and the join; late acks; ack error, timeout and drop; no listener left after the end.
- `frontend/tests/room/room-provider.test.tsx` (`<App/>`): room survives Dashboard while reconnecting; strip appears and empties; controls follow `room:controller`; two tabs of another person are one tile, my own second tab none; mute while offline; a refused command shows a toast; kick on Dashboard keeps the page and shows a toast; 401 on refresh goes to `/login` and then the join screen; 403 goes to `/login` with the server's message.
- `frontend/tests/room/webrtc-repair.test.ts`: rebuild after a snapshot; offer after 3 s without a peer; both offer at once, for the smaller and the larger id; a failed peer leaves the tile.
- `frontend/tests/room/refresh-session.test.ts`: parallel callers share one request; the error has `status`, `code` and `message`; `navigator.locks` is used when present.
- `frontend/e2e/reconnect.spec.ts`, against the fake server:
  1. In the room with messages, drop the network (sockets closed, new ones and API calls fail) for 5 s; the server gets 3 new messages meanwhile; restore. Within 3 s the strip is empty, and old and new messages are each there exactly once, in order. One HTTP join in total, and a refresh before the second `room:join`.
  2. While dropped: axe clean, no overflow at 375 px, screenshot to `artifacts/screenshots/022/reconnecting.png`.
  3. Dropped, then the refresh answers 401, and in a second run 403: `/login`, and no request or socket in the next 3 s.

**Allowed edits to existing tests, all in `test(022)`**
- `tests/helpers/fake-socket.ts`: `connect()`/`disconnect()` also trigger `connect`/`disconnect`; `timeout()`; a way to answer an ack. Ack callbacks are kept apart from `emitted`, so existing `emitted` checks stay as they are.
- `tests/helpers/fixtures.ts`: replace `fixtureRoomJoinedPayload` with `fixtureSnapshot` (same people, phase and messages, plus the user; `controllerUserId: 'user-1'`).
- New `tests/helpers/room.tsx`: exports a `StudyRoom` with today's props, wrapped in `RoomProvider`.
- `e2e/helpers/fake-socket-io.ts`: speak acks (`42<id>[...]` in, `43<id>[...]` out), answer `room:join` with the snapshot, keep messages, and offer `drop()`, `restore()` and `say()`. Existing flows see the same screen.
- Every existing test that drives a room (including those of 020 and 021): import paths, the `StudyRoom` import, and "server sends `room:joined`" becomes "server answers the join". Assertions and steps stay.
- `tests/characterization/socket.test.ts`: the expected `io` options.
- `tests/unit/useLocalMedia.test.ts`: the emit checks become checks of the change callback.
- `tests/unit/useWebRtc.test.ts`, `useLobby.test.ts`: import path only.
- Delete `tests/unit/{useRoomSocket,useChat,usePomodoro}.test.ts` and `tests/bugfix/chat-uuid.test.ts`. Their cases (context prefix, empty input, reaction toggle, server uuid, countdown, start/pause/resume/cancel, close) move to `tests/room/`.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs** to repeat in `worker_done`:
  1. `GET /api/rooms/:roomId/messages?before=<messageId>`, to fill a gap of more than 50 missed messages. Until then the list starts at the snapshot.
  2. `POST /api/auth/refresh` should accept the token it has just replaced for a few seconds. Today, if the answer is lost on a bad network, the next refresh gets 401 and the user must log in again.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, branch on `code` and never on `message`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, a baseline that differs, a type from specs 015 to 018 missing in `@nexus/contracts`
- Never: edit or delete tests after the red commit, update snapshots, write docs/memory or docs/specs, touch lockfiles, commit secrets, push or merge

## Open questions
- If the connection dies without the browser noticing (no `offline` event), Socket.IO finds out after up to 45 s, a server setting. Default: accept; the 3 s count from the moment the network returns after a noticed drop.
- Someone who joins without camera and mic, or as a viewer, sends an offer without media lines, so they may receive no video. This is today's behaviour. Default: leave it and report what you see; it belongs to 026 with the silent join.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/room`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && npm run test:e2e` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Baselines unchanged: `git diff --stat <base>..HEAD -- 'frontend/e2e/*-snapshots'` prints nothing
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 018, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/reconnect.spec.ts`. The flows below need the live backend; the **shipper runs them at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`. Screenshots go to `artifacts/screenshots/022/`.

Setup: browsers A (host) and B (another user), each its own session, in the same public room; A sets the phase to DISCUSSION. "Drop" means `context.setOffline(true)`.
1. **Two browsers:** each sees one tile of the other; chat both ways; A starts a focus timer -> both show the same time, within 1 s. Save `two-browsers.png`.
2. **Short drop:** drop B for 20 s; A sends 3 messages. B shows the strip; A's tile of B may show "Reconnecting...". Restore -> B is live within 3 s, has the 3 messages once each, the timer is right, and video is back. Save `drop.png`, `back.png`.
3. **Long drop:** drop B until A sees B leave (allow up to 90 s). Restore -> B is back by itself.
4. **Second tab:** open the room in a second tab of B and join -> A still sees one B, and B sees no tile of themselves. Set status "Stuck" in one tab -> both tabs show it. Close the newer tab -> A still sees B, with video again after a few seconds.
5. **Two tabs, one drop:** drop B with both tabs open, restore -> both tabs return, B is still logged in. Save `two-tabs-back.png`.
6. **F5 in B** -> join screen -> Join -> one tile in A, messages once each.
7. **Host leaves:** A clicks Leave -> after 2 minutes, up to 10 s more, B gets the phase and timer controls but no "Close". A returns -> B's controls disappear. Save `controller.png`.
8. **Server restart** (stop and start the backend within 20 s) -> both return without a click; timer and phase are the same.
9. **Host closes the room** while B is on `/dashboard` -> B stays there and sees the message; `/rooms` shows the lobby.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- The diff of existing test files, showing only the allowed edits
- Output of the deprecated-events `grep` and the empty baseline diff
- `artifacts/screenshots/022/reconnecting.png`
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
