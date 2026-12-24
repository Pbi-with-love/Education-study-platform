---
area: fe
depends_on: [027, 027b, 025]
parallel_with: [026, 026b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 028: Focus Mode, breaks, Explore filters and the room preview (frontend)

## Goal
The room follows its rhythm: quiet while a focus timer runs, talkative in breaks (FR-15, FR-16, FR-17). People find rooms by filter, look before they enter, choose camera and mic, or watch silently, and return with one click (FR-03, FR-04, FR-05, FR-09).

## Words used here
- **Focus running:** the live timer is `focus` and `running`. A paused focus is not running.
- **Focus Mode:** what my own screen does while focus is running, if I have not switched it off.
- **Preview screen:** what `/rooms/:slug` shows while I am not in that room. It replaces the join screen of 020.

## Acceptance criteria

### Rhythm
- [ ] The controller has four phase buttons: Problem, Discussion, Solution, Summary. The phase text says only what is true:

| Phase | Text |
|---|---|
| Problem | "Read the problem on your own. Chat opens in the next phase or in a break." |
| Discussion | "Chat is open. Share ideas and questions." |
| Solution | "Compare your solutions." |
| Summary | "Wrap up and tick off your goals." |

- [ ] One pure function `isChatLocked({ phase, timer })` decides, with the server's rule (025): phase `PROBLEM` and no live break. The chat, the answer field and every locked text use it.
- [ ] When a break starts, the chat opens at once in every phase, and the strip says "Break. Chat is open." When it ends in Problem, the chat locks again and a draft is kept.
- [ ] The timer is named "Focus", "Short break" or "Long break", never by its raw type.
- [ ] A chill room (`phase: null`) shows the badge "Chill room" and no phase badge, strip or buttons. Its chat is never locked. Its timer works as elsewhere.
- [ ] "Room insight" makes no claim about people who are not there: it counts statuses of connected people, or says "Nobody else is here yet."
- [ ] My own video tile shows no status sentence. The room has one polite live region: today's `role="status"` strip, visible only while reconnecting, otherwise for screen readers only. It announces who joined, "You are in the room." on entry (today's text claims that voice, camera and chat are active), the return after a drop ("You are back in the room.", the text the reducer has today), the phase with its text from the table, and timer changes with the Focus Mode texts or, without Focus Mode, by timer name ("Short break is over."). Each change is announced once and never with a raw type. Sighted people read phase and timer in the header and the phase strip.
- [ ] One exception: "The last session ended while you were away. You are in a new one." is a normal toast, shown once per return, also during Focus Mode, because my goals and session changed. The toast is announced by itself, so the live region stays silent about it.

### Focus Mode
- [ ] When focus starts running, or I enter while it is running: the right column folds to a slim bar with "Chat" and "Questions" buttons; my mic is switched off if it was on, and the others see that; achievement toasts and the question count wait. The live region (the same one, never a second `role="status"`) says "Focus started. Chat is folded and your mic is off." (without the mic part if it was off).
- [ ] On mobile, if the Chat or Questions tab is open, the view changes to Video. A draft is kept in all cases.
- [ ] I can still open a panel or switch my mic on during focus. That does not end Focus Mode, and nothing closes it again until focus starts the next time.
- [ ] These are never held back: errors of my own commands, the connection strip, removal from the room, room closed.
- [ ] When focus pauses, ends or is cancelled: the column unfolds and held toasts appear, each once. **The mic stays off.** The text says "Focus is over." and, in a break, that chat is open.
- [ ] A switch "Focus Mode" (`role="switch"`) is in the room header while a timer is live. Off: everything unfolds at once and later focus timers change nothing on my screen. It affects nobody else and sends nothing. The choice is remembered in this browser; if storage is blocked it lasts until reload.
- [ ] A reconnect during the same focus does not switch the mic off a second time and does not fold a panel I opened.
- [ ] For a viewer only folding applies.

### Explore
- [ ] Filters for topic (from `GET /api/topics`), level and state, with `ui/select`, plus the search box. All live in the URL: `q`, `topic`, `level`, `state`, `page`. F5, Back and a copied link restore them. Unknown values for `level`, `state` and `page` are ignored.
- [ ] The server filters (`GET /api/rooms`); nothing filters rooms again in the browser. Typing waits 300 ms before a request. Search is limited to 100 characters.
- [ ] Changing a filter goes back to page 1. "Previous" and "Next" appear only when there is such a page. "Clear filters" appears when any is set. While a new list loads, the old one stays visible and is marked busy.
- [ ] Each room shows title, topic, level, host, "N of M people online", type, and its state as text: "Focusing", "On a break" or "Open". The old "Live Session" label is gone. The list refreshes every 5 s while Explore is visible, without flashing or losing focus.
- [ ] No rooms: "No rooms match these filters." with "Clear filters", or without filters "No public rooms right now." with "Create a room".
- [ ] A trending topic's button sets the topic filter and moves to the list.
- [ ] "View room" opens the preview screen of that room (`/rooms/:slug`), never the lobby. Joining never starts from Explore itself, except for Rejoin.
- [ ] **Rejoin** is first on Explore: title, topic, state and people online of the last room, and one button that enters at once. It is shown if `join.allowed`; with `ROOM_FULL` it is there with the button disabled and "This room is full right now."; else, or while I am in a room, it is absent.

### Preview screen
- [ ] Shows title, description, topic, level, type, host, people online and capacity, state, phase or "Chill room", and the running timer, counted down with `serverTime`. It says "You see the chat only after joining." It refreshes every 5 s.
- [ ] "Join room" with two switches, Camera and Microphone. They start as this browser last chose, the first time both off. Opening the screen asks for no permission; only what is switched on is asked for after the click. If that is refused, I stay in the room with it off and see the existing message.
- [ ] After "Join room" or Rejoin the room connects at once, with camera and mic off, and never waits for a permission prompt or a camera. What is allowed later is added with `replaceTrack` and the others are told then. A mic chosen on the preview screen but allowed while Focus Mode is on stays off until I click it in the room; a camera follows the limit of 4 at that moment.
- [ ] "Watch silently" enters as a viewer, with the text: "The room sees that someone is watching, but not who. You cannot write, react, speak or turn on your camera, and it does not count as study time."
- [ ] "Join room" is disabled with a reason when `join.allowed` is false: `ROOM_FULL` "This room is full. You can still watch silently."; `ROOM_CLOSED` "This room is closed."; `BANNED` "You are banned from this room."; `INVITE_REQUIRED` "This room is private. You need an invite link."; `INVITE_INVALID` "This invite link no longer works." When `preview` is null, only that reason and "Back to rooms" show; nothing about the room.
- [ ] `ROOM_NOT_FOUND`: "We could not find this room." A refusal after the click (the last place was just taken) shows as an alert on the screen and refreshes it.
- [ ] The old lobby follows: "Join room" there opens the preview screen, its "Lurk" checkbox is gone, "Rejoin" and "Rejoin room" enter at once with the remembered switches. Its heading no longer calls every room live.

### Room links
- [ ] A room's address is `/rooms/:slug` everywhere. An old `/rooms/<id>` link still works and is replaced by the slug once it is known.
- [ ] All other rules of 020 for rooms and URLs hold (one room at a time, Back never joins, no media without a click, the slug from the URL is encoded and cannot change the endpoint).

### Watching
- [ ] Silent entry sends `POST .../join { silent: true }` and `room:join` with `lurk: true`, also on a reconnect. A viewer has no controls that only participants may use.
- [ ] The room shows "1 person is watching" or "N people are watching" from the snapshot and `room:viewers`, never who, and nothing at 0.

### Camera and sound
- [ ] Someone who enters with camera and mic off, or as a viewer, sees and hears the others, and nobody was asked for a permission. This stays so while people chat, join, leave or change phase.
- [ ] Switching the camera or mic on later asks for the permission then, and the others see or hear it without a reconnect.
- [ ] At most 4 cameras in a room: when 4 other connected people have theirs on, mine stays off, with "4 cameras are already on. Try again when someone turns theirs off." On entering, this is checked with the snapshot.
- [ ] **Two tabs of one person:** every open tab shows the others' video without blinking, also after a drop. Only the newest tab plays sound and sends mic and camera. In an older tab the tiles are muted, its mic and camera go off, their buttons are disabled, and a visible line says "Sound, mic and camera work in your other tab." When the newer tab closes, the older one plays sound again and its buttons work; mic and camera stay off until I click.

### Speed (NFR-03)
- [ ] In the production build, Explore's LCP is at most 2.5 s with 150 ms delay, 1.6 Mbit/s and a cold cache. Measure it before changing anything. Only if it is over: load the room code and the other pages with `React.lazy`, and measure again.

### Quality
- [ ] At 375 px nothing overflows; controls are at least 44 px high and work by keyboard; axe is clean; folding does not animate under reduced motion. Focus does not get lost when a panel folds: it moves to the bar's button.
- [ ] The room header stays inside the limits of `e2e/redesign-room*.spec.ts` with the Focus Mode switch and four phase buttons: everything above the video at most 136 px high at 1440 px, the video pane at least 420 px high at 375 px with a timer running, every header button reachable at 375 and 1024 px. If it does not fit, group controls in a menu; do not loosen the tests.
- [ ] `architecture.test.ts` and lint pass unchanged.

## Design
```
features/room/state/rhythm.ts      isChatLocked, isFocusRunning, onTimerChange(prev, next, enabled) -> { fold, muteMic, hold, unfold }
features/room/state/entry.ts       refusal code -> preview text, canTurnCameraOn(participants, meId)
features/room/components/preview/  RoomPreview (replaces JoinRoomView)
features/room/components/focus/    FocusSwitch, SideRail
features/explore/filters.ts        parse(URLSearchParams), toSearch(filters)
features/explore/components:       FilterBar, RoomCard, RejoinCard, Pager
lib/preferences.ts                 get/set with try/catch: focusMode, camera, microphone
```
- **`onTimerChange` works on the change, not on the value.** The room keeps its old timer until the new snapshot arrives (022), so a reconnect in the same focus is no change. A resume after a pause is one.
- **Peers without renegotiation:** every peer connection gets one audio and one video transceiver at creation, `sendrecv` for participants and `recvonly` for viewers. Media goes in and out with `sender.replaceTrack`. The answering side sets the direction of the offered transceivers and its own tracks before `createAnswer`. `ontrack` may come without a stream, so build one `MediaStream` per peer from `event.track`. This also settles the open question of 022 about joining without media.
- **When a peer is closed:** today `useWebRtc` closes every peer whose `socketId` is not in the participant list, on every room change. Viewers and older tabs are never in that list, so they lose their peer again and again, and one closed while connecting stays blank until ICE gives up. New rule: remember which user each listed `socketId` belonged to; close a peer when that user is away or gone, or when its own connection ends. A peer from an unlisted socket is otherwise kept. Offers and repairs still go only to listed sockets.
- **Older tab:** while live, my own entry has a `socketId` other than `socket.id`. A viewer without an entry is not an older tab. Use the existing `muted` prop of `VideoTile`.
- `useLocalMedia` takes the wanted camera and mic, and asks only for those; with none it does not call `getUserMedia`.
- Query keys: `['rooms','lobby', filters]`, `['rooms','preview', slugOrId]`, `['topics','all']`. Existing invalidation of `['rooms']` covers them.
- Commit in this order: links and preview, media, Explore, rhythm, Focus Mode, speed.

## Decisions (Opus's call, override if wrong)
- **Every entry except Rejoin goes through the preview.** One place to choose camera, mic or silence, instead of a checkbox in the lobby and automatic media.
- **Camera and mic start off the first time.** Today both turn on at once, which is a surprise.
- **Folding is a default, not a lock.** Asking a question during focus is allowed (024), so people must reach it.
- **The mic never turns on by itself,** also not in a break.
- **Focus Mode is stored in the browser,** not on the server. There is no endpoint, and it is about one screen.
- **Pages with "Next", not endless scrolling:** the page number fits in the URL, and one page can refresh every 5 s cheaply.
- **5 s, not a socket,** gives FR-03 its limit without a connection outside rooms.
- **The camera limit is kept by the client.** Known limit: two people who switch on in the same second can make five. Mark it `shortcut: client-side limit, move to the server with LiveKit`.
- **Older tabs keep their picture, not their sound.** Viewers need the same peer rule anyway, so a steady picture costs nothing extra to build, and a "Video is on in your other tab" screen would be more code. The others already show only the newest tab's stream, so an older tab's mic and camera would run unheard and unseen. Known limits: each open tab is one more connection for everyone; a phone and a laptop also count as two tabs; two viewer tabs both play sound, because the server does not list viewers.
- **Status leaves the tile and gets no new visible place, except the toast for a new session:** a new tile, the phase strip and the timer already show the same news.
- **Hosts' names are no longer searched.** The server searches title, description and topic.
- **No jump from watching to joining inside the room:** leave, then join. Nobody asked for it.

## Scope
- May edit: `frontend/src/features/{room,explore}/**`, `frontend/src/pages/{Explore,StudyRoom}.tsx`, `frontend/src/app/**`, `frontend/src/components/layout/Topbar.tsx` (search length only), `frontend/src/components/ui/{select,switch}.tsx` (`switch` new, copied as 021 describes), `frontend/src/lib/preferences.ts` (new), `frontend/src/services/{roomService,topicService,queries}.ts`, `frontend/vite.config.ts` (only if chunks are needed), the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, other features and pages; creating private or chill rooms, invites, roles (029); `sort=for_you` (030); the unused `ui/sheet.tsx`

## Tests (written test-first by the area worker)
Worker commits `test(028)` red first; tests are read-only after that commit, except the baselines below. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/room/rhythm.test.ts`, table-driven: chat lock for every phase (and `null`) with no timer, focus and both breaks, running and paused; `onTimerChange` for start, pause, resume, end, cancel, focus to break, entering in the middle, reconnect in the same and in another focus, switched off; camera limit with 3, 4 and 5 people, disconnected ones and myself.
- `frontend/tests/room/focus-mode.test.tsx`: folding, mic command once, held toasts, errors not held, opened panel stays, switch and memory, blocked storage, viewer, drafts.
- `frontend/tests/room/webrtc-late-media.test.ts`: join without media calls no `getUserMedia`; transceivers for participant and viewer; `replaceTrack` on a late camera; `getUserMedia` never answers: the room is live and an `achievement:unlocked` right after the join shows its toast; a mic chosen on the preview screen and allowed during focus stays off; `ontrack` without a stream; a peer from an unlisted socket survives chat, join and phase changes with no new offer in 20 s, and closes when its connection ends; the peers of a person's older and newer socket stay when `socketId` changes, and close when they are away or gone.
- `frontend/tests/app/explore-filters.test.tsx` (`<App/>`): URL to request and back, bad values, debounce, page reset, pager, clear, 5 s refresh keeps focus, the Rejoin card in all its cases.
- `frontend/tests/app/room-preview.test.tsx`: contents; each refusal and `preview: null`; no media or join before the click; camera and mic choices and memory; silent entry; id link becomes slug; refused after the click; the encoded slug case.
- `frontend/tests/room/tabs-and-status.test.tsx`: older tab muted, mic and camera off, buttons disabled, line shown; all but mic and camera undone when it is the newest again; a viewer is not muted; no status sentence in my tile; join, phase, return and timer end each announced once in the one live region; a return with a new `sessionId` shows one toast and leaves the live region without that text, a return in the same session shows none.
- `frontend/e2e/rhythm-explore.spec.ts`: filter, preview, join, focus, break, leave at 1440 px by keyboard and at 375 px; axe and overflow for Explore with filters open, preview (open, full, private), room folded, chill room; reduced motion.
- `frontend/e2e/webrtc-late.spec.ts`, two pages with Chromium's fake devices, signalling passed between them by the fake server: one enters without media, then switches the camera on; the other's `<video>` gets frames. Also a viewer, and an older tab after a drop of both tabs: their `<video>` keeps getting frames for 20 s of chat.

**Allowed edits to existing tests, all in `test(028)`**
- Helpers and fixtures: `state`, `maxCapacity`, `join`, preview, topics, `SUMMARY`, viewers; the slug of each room.
- Where a test joins from the lobby or the join screen, it now goes through the preview screen; URLs have the slug; the "Lurk" checkbox becomes "Watch silently"; tests that expect camera and mic to be on switch them on first.
- The live region is no longer empty after a return: `e2e/reconnect.spec.ts` (`toHaveText('')` after the restore), `e2e/chat-pending.spec.ts` (the same, twice) and "status strip appears and empties" in `tests/room/room-provider.test.tsx` (at entry and at the end) now expect the text of this spec, and that the strip is not visible.
- Explore tests that filter in the browser or expect 10 s now expect the request or 5 s.
- Texts that this spec changes: phase texts, timer names, "Live Session", status sentences.
- Baselines that may be regenerated in the `feat(028)` commit: `03-explore`, `06-study-lobby`, `07` to `09`, `10-study-after-leave` in `flows.spec.ts-snapshots/`, `pomodoro-menu` and `achievement-toast` in `ui-look.spec.ts-snapshots/`. Attach before and after.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type from 025 missing in `@nexus/contracts`
- Never: turn on a camera or mic without a click, show who is watching, edit or delete tests after the red commit, write docs/memory or docs/specs, touch lockfiles, commit secrets, push or merge

## Open questions
- Should a person who switched their mic on during focus be muted for the others? Default: no, it is their choice; the host can speak to them.
- `ui/sheet` was copied in 021 for a preview panel; the preview is a full screen now, because a link must open it. Default: leave the file, and delete it if 029 does not use it either.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/room tests/app`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- LCP: `cd frontend && npm run build && npx vite preview --host 127.0.0.1 --port 3000 --strictPort`, then in Chromium with CDP `Network.emulateNetworkConditions { latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 }` read `largest-contentful-paint` on `/explore`, logged in, three runs, report the median. The API is mocked or local
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 025, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is the two new e2e files, screenshots in `artifacts/screenshots/028/`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`. Browsers A (host), B and C, each its own session, with Chromium's fake devices.
1. A creates two rooms with different topics. B on Explore filters by topic, then level -> right rooms, URL changes; F5 and Back -> same filters. Save `explore-filters.png`.
2. A starts a focus timer -> within 5 s B's list says "Focusing" and "1 of 10 people online". Save `explore-state.png`.
3. B clicks "View room" on A's room in Explore -> that room's preview, not the lobby: topic, phase, time left within 1 s of A's, no chat text, no permission prompt. Save `preview.png`. Joins with both switches off -> sees A's video. B switches the camera on -> A sees it.
4. C picks "Watch silently" -> A and B see "1 person is watching" and no name. C sees and hears A and B (`<video>` gets frames, an audio track is live), still so after 20 s of chat. C has no input. C's profile, history and Rejoin card are unchanged after leaving. Save `watching.png`.
5. A, mic on, starts a focus timer -> chat folded in A and B, A's mic off in both browsers. B turns Focus Mode off -> only B's chat opens. Save `focus-a.png`, `focus-b.png`.
6. Phase Problem, A cancels focus and starts a short break -> chat open everywhere, B sends a message; A cancels the break -> locked again, also for a message sent straight over the socket. Save `break.png`.
7. A sets Summary -> all see it. Save `summary-phase.png`.
8. Create a chill room with `POST /api/rooms { roomType: "chill" }`, open it -> no phases, chat works while focus runs (unfold it). Save `chill.png`.
9. B leaves, opens Explore -> Rejoin is first; one click -> in the room, URL has the slug. Save `rejoin.png`.
10. Open the room by `/rooms/<id>` -> the URL becomes the slug. Open a slug that does not exist -> "We could not find this room."
11. Fill a room of capacity 2 -> C sees "This room is full. You can still watch silently."
12. Flows 1, 3 and 5 at 375x812. Save `mobile-*.png`.
13. B opens the room in a second tab, then both tabs drop and return, three times -> each time both tabs show A's video within 7 s and for 20 s of chat without a blank; only the newest plays sound, the other shows its line. Close the newest -> the other plays sound. Save `two-tabs.png`.
14. A sets Discussion and C, for the first time visibly in a room, joins with the camera switched on and `getUserMedia` replaced by one that never answers -> C is in the room and can chat, sees the first-room achievement toast, and A sees C. No sentence under the name in A's own tile. Save `own-tile.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- LCP numbers of the three runs, before and after if anything changed
- Before and after of regenerated baselines, screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
