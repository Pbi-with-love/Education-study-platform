---
area: fe
depends_on: [031b]
parallel_with: [015b, 016, 016b, 017, 018, 018b, 019, 019b, 023, 024, 025, 026, 026b, 032, 033, 034, 035, 036]
reads: [docs/memory/CONVENTIONS.md, frontend/docs/style-guide.md, docs/specs/031b-fe-ui-polish.md]
---

# Spec 031c: Redesign, part 2: lobby, join screen and study room

## Goal
Bring the study room to the look of 031b and repair its layout. Today the chat field leaves the screen after a few messages, and on a tablet the video is 20 px wide.

**Merge before 022 starts:** 022 moves these files to `features/room/`.

The direction, tokens, components, gradient rules, checklist, traps and the look-and-judge loop are those of 031b and `frontend/docs/style-guide.md`. This spec adds no new look. The lead reads the three skills named in 031b "Step 0" again for app screens (`app-screens.md`, above all its phone and "several panes" parts) before anyone writes UI code.

## Words used here
- **Room files:** `src/features/study-room/**` and `src/pages/StudyRoom.tsx`.
- **Pane:** one of People, Video, Chat.
- **Composer:** the row with the message field and the send button, with the four message types above it.

## The screens

### Lobby (`rooms`)
**Today** (measured at commit 0887b17)
| Element | Measured |
|---|---|
| Main action | With one room four filled buttons compete: "Create room and enter", "Rejoin", "Join room" lilac, "Rejoin room" white |
| Phone | The first room is at y 800 of 2607, below the whole form. The same room appears three times: continue, history, public |
| History card | With one room half the width stays empty, and a long title takes five lines |
| Boxes | Room status is a card in a card with a brain icon; rows are cards in cards. Radius 32, 24, 16 and 12 on one screen |
| Labels | "HISTORY", "PUBLIC ROOMS", "CONTINUE WHERE YOU LEFT OFF" as 12 px capitals above headings |
| Lurk | A checkbox of 13 x 13 px |

**First thing to see:** the room to go back to, or else the public rooms. **Layout**
- Order in the DOM: continue card (if any), public rooms, create form, history.
- 1440: two columns. Left (1fr): continue, public rooms, history. Right 400 px: create form, starting at the top. Use grid areas, so that the DOM order above stays. 768 and 375: one column in DOM order.
- **"Create room and enter" is the only primary button.** The row actions "Rejoin", "Rejoin room" and "Join room" use the `soft` button, as "Join Room" on Explore does since the 031b gate.
- Public rooms and history: one Card each, rows with dividers. Row: title at most two lines, badge of the type, description at most two lines, meta 14 px, action at the right; at 375 the action is full width below.
- The small line above a heading becomes `fg-muted` text in sentence case, or part of the same line. The words stay.
- Room status: plain text under the button, no box. The error is there too, in danger with an icon and `role="alert"`.
- "Lurk": the whole label is at least 44 px high, the box 20 px in the primary colour.
- **States:** new user (no history, no rooms), loading (the sentence stays, the card keeps its place), create error, creating, joining (only that row's button is busy), closed room in history (disabled, no hover change), 160-character title without spaces, 30 public rooms and 10 in history.

### Join screen and logged-out view (`join`)
**Today:** a 48 px headline in a 896 px card at the top, 60% of the page empty below; pill buttons that exist nowhere else.
**First thing to see:** the question and "Join room". **Layout:** a Card of at most 560 px, upper third of the page, title 24 px, one sentence, "Join room" primary, "Back to rooms" secondary; at 375 both full width. **States:** joining, error (danger box above the buttons). `UnauthenticatedView` looks the same.

### Active room: frame (`room`, `room-chat`)
**Today**
| Element | Measured |
|---|---|
| Composer | At 1440x900 the three columns get 650 px of height but are 900 px tall; after four messages the composer is at y 1034 to 1149, **outside the screen**. At 375x812 at y 1079. Focusing it scrolls all three columns, and the video and people go out of view |
| 768 px | Columns are 260 px, 68 px, 360 px: the video tile is 20 px wide |
| Head of the room | 170 px at 1440, 215 px at 375. With both bottom bars a phone has 389 of 812 px left for the content |
| Phase | Shown three times: badge, buttons, strip |
| Controls | Six button sizes: 37, 38, 40, 44 high, phase buttons 27, Leave 64 x 40. In the order timer, phase, mic, camera, screen, close, leave without grouping |
| "Share screen" | Does nothing |
| Pomodoro menu | Opens at x 0 to 180 and covers the rail |
| Toast | At 375 it covers the title and phase; at 1440 the bell and name, for 6 seconds (031b moves it) |

**First thing to see:** the people and the time left; the chat while it is open. **Layout**
- The room fills `100dvh` minus the bars exactly. **The page never scrolls; each pane scrolls by itself.** The grid row is `minmax(0, 1fr)` and every pane has `min-height: 0`. The head and the composer are always visible.

| Width | Panes |
|---|---|
| 1280 and up | People 240, video 1fr, chat 344 |
| 1024 to 1279 | People 216, video 1fr, chat 320 |
| under 1024 | One pane at a time, with the People / Video / Chat switch |

- **Head, 1024 and up:** row 1: title (one line, ellipsis, full text in `title`) with the topic below; the timer in the middle; at the right, in groups 16 px apart: mic and camera; Close; Leave. Row 2, 48 px: for the host the phase buttons, then the phase sentence; for others only the phase name and sentence. Together at most 136 px.
- **Head, under 1024:** title (at most two lines) and Leave; then timer, mic, camera, Close; then the phase row. The switch comes directly under the head and no longer as a second bar at the bottom. Its `nav` name and buttons stay. At 375x812 the pane is **at least 420 px** high.
- All controls are 44 px. The phase name shows at most twice. The small badge goes for the host, whose pressed button says the same. Keep the DOM text `PROBLEM`, `DISCUSSION`, `SOLUTION` (tests read it) and show it as "Problem" with `lowercase first-letter:uppercase`.
- The phase colours are the phase tokens, on the name and the pressed button only. The full-width coloured strip goes.
- Mic and camera: on = surface 2 with the icon; off = danger tint with the crossed icon. The name changes as today.
- Leave: destructive. Close: secondary, with its word from 1024 up and as an icon with a name below.
- "Share screen" is removed. The spec that builds it brings it back.
- The Pomodoro menu opens inside the content area, never over the rail or outside the screen.

### Timer
**Today:** 14 px digits in a grey pill, the smallest thing in the head, with 13 px icons. The room is about focus time.
- The largest text in the head: 24 px bold, tabular digits, at least 72 px wide so that it does not jump. It keeps the class `font-mono`.
- Focus uses `--color-timer-focus`, a break `--color-timer-break`, always with the word beside it as today (`focus`, `short_break`; 028 gives them better names).
- **States:** none (only the start button for the host, nothing for others), running, paused (digits in `fg-muted`, the play icon), last minute (no blinking), host with pause and stop at 44 px, others without buttons.

### People (`people`)
**Today:** the avatar is squeezed to about 20 x 40 px when the name is long; cards in a panel; "Mic on", "Cam on" as coloured badges that look like the status buttons; labels 10 px.
- Rows with dividers, not cards. Avatar 40 x 40, always round. Name one line with an ellipsis; headline one line.
- My status: three buttons of equal width, at least 44 px high, icon and 12 px word. Pressed: surface 3 with a `control` border. Others see it as a badge: Coding accent, Reading neutral, Stuck danger.
- Mic and camera as a 16 px icon with its text; `fg` when on, `fg-subtle` when off, no hue.
- **States:** alone, 2, 12 people (the pane scrolls), viewer (no own row), 40-character name.

### Video (`video`)
**Today:** my own picture is 692 x 520 px and a friend's 336 x 254; tiles touch (0 px gap); "Waiting for others" is below the edge of the screen; the status in a tile breaks in two lines; blurred bars over the picture.
- **All tiles are the same size, mine included**, 16:9, gap 16. Columns by number of people: 1 → one, at most 640 px wide; 2 to 4 → two (one if the pane is under 560 px); 5 or more → three from 840 px of pane width, else two.
- Name bar at the bottom of the tile: flat `--color-scrim` at 80% or more, no blur; name with ellipsis, status badge in one line, mic state.
- Camera off: avatar 80 px on surface 2, no glow.
- "Waiting for others to join" is a plain block of at most 160 px beside or under my tile, visible at 1440x900 without scrolling.
- "Room insight": one Card with two texts side by side, no boxes inside. Words unchanged (028 rewrites them).
- **States:** 1, 2, 5 and 9 people; camera on and off; viewer; connecting; the status message in my tile at most two lines.

### Chat (`chat`)
**Today:** a long link runs out of its bubble and the pane; my messages are right aligned, also over several lines; every message has three reaction buttons of 30 x 21 px; "I don't understand the last message" is cut off by the composer; "🔒 Chat unlocked in DISCUSSION phase" stands in a yellow box while a second line says it is locked.
- Bubble: at most 85% of the pane, radius 16, the corner next to the sender 8, padding 12 x 16, text 14 px left aligned, also in my messages; long words break (`overflow-wrap: anywhere`), line breaks as today. Others: surface 2. Mine: primary tint with `fg` text, at the right.
- Name and time in one line of 12 px; the name gets the ellipsis, the time never breaks.
- Reactions: always visible as today. The visible pill may be 28 px high, but each target is at least 44 x 44 at 375 and 32 x 32 from 1024 up, and targets do not overlap. Mine is marked with the `control` border as well as the tint.
- Composer: message types as four equal buttons, at least 44 px high, word visible from 1024 up and an icon with its `title` below; the field 48 px; send 44 x 44. "I don't understand the last message" is one full, visible line above it.
- Locked: one line with the lock where the composer is, neutral, not yellow. The words stay (028 rewrites them).
- **States:** empty (the pane stays calm: header, free space, composer), locked, 1 message, 100 messages, 1000-character message, 200-character link, a message with ten lines, six reactions, keyboard open on a phone (composer stays above it).

### Quiz (`quiz`) and achievement toast (`toast`)
Only what the new dialog and toast give: opaque, tokens, 44 px answers, chosen answer with a `control` border and surface 3. Do not spend a round on the quiz; 022b deletes it. The trophy is 20 px, warning colour, without a tile.

### Left over from 031b (first commit after the red one: `fix(031c): leftovers of 031b`)
1. `pages/Dashboard.tsx`, Recap: "240.00 reputation XP" becomes a whole number, as on Profile.
2. `app/layout.tsx`: with reduced motion the page fade is off (`useReducedMotion`), as the style guide says.
3. `ProfileCard.tsx`: remove the unused prop `rawRepScore` (also in `Profile.tsx` and `review-round-1.test.tsx`); round the XP of the bar down, so 399.6 never reads "400 / 400".
4. `index.css`: `--color-primary-tint-hover` is defined once.
5. `waitForFiniteAnimations` exists in three e2e files: move it to `e2e/helpers/`, no assertion changes.
6. `app/session.tsx`: the start-up spinner uses the tokens instead of `#050505`; take the file out of `OUT_OF_SCOPE` in `style-rules.test.ts`.

## Acceptance criteria
- [ ] The six leftovers of 031b are done; 1 and 2 have a test.
- [ ] With 100 messages the composer is fully inside the screen at 1440x900, 1280x720, 1024x768, 768x1024 and 375x812, and the page does not scroll. Focusing it moves nothing.
- [ ] The panes follow the width table. No pane is under 216 px, no video tile under 200 px.
- [ ] Every row of the "Today" tables is fixed; the report names the picture for each.
- [ ] `NOT_YET` in `style-rules.test.ts` is empty, and the test passes. `Button` has no `light` variant any more.
- [ ] The checklist of 031b is filled in for every screen here at three sizes, at most four rounds, judged by the lead. In place of H2: the lobby has one primary button, the active room has none; "Leave" is the only destructive one. Status hues in the room are allowed only for phase, the mic and camera buttons when off, "Stuck", the live dot, errors and Leave.
- [ ] No gradient on any screen here besides the logo.
- [ ] Behaviour, events, routes, texts, accessible names, focus handling, 44 px targets, AA contrast and reduced motion are as before. Only "Share screen" and the second phase badge go.
- [ ] `frontend/docs/style-guide.md` gets a section "Room" (panes, tile grid, bubble, timer, composer) of at most 50 lines.
- [ ] `artifacts/screenshots/031c/before/` and `after/` hold the same names.

## Decisions (Opus's call, override if wrong)
- **The room gets its layout repaired here and not in 022.** 022 changes the state, not the look, and may not touch the baselines.
- **Below 1024 one pane at a time.** Two panes of 340 px at 768 leave too little for either; the switch already exists.
- **Equal tiles.** People come to study with others; the own picture is not the main thing.
- **"Share screen" goes.** 022b planned to leave the dead button only because nobody wanted the look changed; now the user does.
- **History is last.** It repeats rooms that are shown above; for closed rooms it is only a record.
- **Words that are wrong stay** ("vote on approaches", "Group is reading"): 028 owns them.

## Scope
- May edit: the room files (JSX structure, classes and the look constants in `constants.ts`; hooks only if a ref has to move), `frontend/src/components/ui/{button,badge,card,sonner}.tsx`, `frontend/src/components/layout/Page.tsx`, `frontend/src/index.css` (missing tokens), `frontend/docs/style-guide.md`, the tests and baselines below, `artifacts/screenshots/031c/**`
- For the leftovers only: `frontend/src/pages/{Dashboard,Profile}.tsx`, `frontend/src/features/profile/ProfileCard.tsx`, `frontend/src/app/{layout,session}.tsx`, the e2e files that hold the helper
- Must not touch: socket, WebRTC and timer logic, otherwise `frontend/src/{app,lib,services,types}/**`, other features and pages, any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(031c)` red first; tests are read-only after that commit, except the baselines.
- `frontend/e2e/redesign-room.spec.ts`, with the mock API and fake socket:
  - the composer and page-scroll criterion at all five sizes with 100 messages, and after focus and sending;
  - pane widths at 1440, 1280, 1024; under 1024 exactly one pane is visible and the switch works;
  - head height at most 136 at 1440; pane height at least 420 at 375x812;
  - tiles: equal size and a 16 px gap for 1, 2, 5 and 9 people;
  - avatars are square with a 40-character name; a 200-character link and a 1000-character message stay inside their bubble;
  - the Pomodoro menu lies inside the content area at 1440 and 375; two toasts do not cover the title, Leave or the composer at 375 and 1440;
  - targets at least 44 x 44 at 375, reactions at least 32 x 32 at 1440 and not overlapping;
  - sideways scrolling, font sizes, radii, gradients and blur as in `redesign.spec.ts`, for lobby (new, long, many), join, room;
  - lobby: exactly one primary button; the order in the DOM is as given;
  - axe: lobby new and many, join with error, room in each phase, locked chat, running and paused timer, each pane at 375.
- `frontend/tests/ui/style-rules.test.ts`: `NOT_YET` becomes empty, and `app/session.tsx` leaves `OUT_OF_SCOPE`. These are the only changes.
- `frontend/e2e/review-fixes.spec.ts`: the 37 x 37 check of "Start Pomodoro" becomes "at least 44 x 44". Nothing else in it changes.
- `frontend/e2e/shots.spec.ts` gets these screens: `rooms-new`, `rooms-long`, `rooms-many`, `rooms-error`, `join`, `join-error`, `room-alone`, `room-2`, `room-5`, `room-9`, `room-viewer`, `room-guest` (not host), `room-problem`, `room-solution`, `room-timer`, `room-paused`, `room-menu`, `chat-empty`, `chat-long`, `chat-100`, `people`, `quiz`, `toast`. Under 1024 the shot shows the pane the name is about.
- All other existing tests stay as they are and pass.
- **Baselines** that may be regenerated once, in `test(031c): new baselines`, after the last round: `06` to `10` in `flows.spec.ts-snapshots/`, `pomodoro-menu`, `quiz` and `achievement-toast` in `ui-look.spec.ts-snapshots/`. `01` to `05` and `edit-profile` must not change.
- Runner setup: none.

**Order of commits:** `test(031c)` with the "before" shots; `feat(031c): room layout`; `feat(031c): room look`; `test(031c): new baselines`.

**Swarm:** first one implementer for the frame, head and pane switch. Then up to three with separate files: lobby and join; people and video; chat.

## Contract changes
- None.

## Boundaries
- Always: layout before looks; use the components of 031b without overrides; open every picture; run the tests before reporting; smallest diff that meets the criteria
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a new or changed text
- Never: change what is sent or received over the socket; images, fonts or scripts from another host; edit tests after the red commit; write docs/memory or docs/specs; touch lockfiles; read `.env` files; commit secrets; push or merge

## Open questions
- On a phone the create form comes after all public rooms, so with 30 rooms it is far down. Default: accept it; 028 and 029 rebuild the lobby and form.
- Hide the phone bar while a room is open, for 64 px more? Default: no, people need the way out.

## Commands
- Prereq, port check, `Test`, `Run FE`: as in 031b
- Red check: `cd frontend && npx vitest run tests/ui/style-rules.test.ts && npx playwright test e2e/redesign-room.spec.ts`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && npm run test:e2e`
- Shots: `cd frontend && SHOTS_DIR=../artifacts/screenshots/031c/before npx playwright test e2e/shots.spec.ts` (then `after`; rounds in between outside the repo; do not commit `html/`)

## Playwright
`playwright-cli` with a live backend; the **shipper runs these at the Integrate step**. Two browser profiles, Chromium with fake camera and microphone. Screenshots to `artifacts/screenshots/031c/`.
1. User A creates a room with a long title, user B joins -> both see two equal tiles. Save `live-two.png`.
2. A switches to Discussion, both write 15 messages with a long link -> the field never leaves the screen at 1440x900 and 375x812. Save `live-chat.png`, `live-chat-phone.png`.
3. A starts, pauses and stops the timer, goes through the phases -> the head does not jump. B's view has no host buttons. Save `live-guest.png`.
4. Both leave -> lobby with the room in "continue" and history. Save `live-lobby.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed, all commit SHAs
- What was taken from the three skills for these screens
- The final checklist per screen and size, the number of rounds, and the honest weak points of each screen
- The "Today" rows, one line each, with the picture
- Test output re-run by the lead (command, pass and fail counts), per-subtask evidence
- The five before and after pairs that show the change best, for the user
- Open issues, assumptions

## Failure semantics
Non-zero test exit, a test changed after the red commit (other than the listed baselines), or a report without weak points = Task failed (not a deliverable).
