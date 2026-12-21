---
area: fe
depends_on: [008]
parallel_with: [010]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md]
---

# Spec 011: No Rejoin on closed rooms, and a working Sidebar Log out

## Goal
This is a bug fix and adds no feature. (1) The Study lobby History list offers "Rejoin room" for a `Closed room` (`status !== 'active'`). After this spec that card shows a disabled "Closed" button instead. A `409 'This room is closed.'` from join (spec 010) appears through the existing lobby error line. (2) The desktop Sidebar "Log out" button does nothing today. After this spec it calls the same `handleLogout` that `App` already passes to `Topbar`.

## Acceptance criteria
- [ ] **Closed history card.** In `StudyLobby`, a `lobby.history` room whose `status !== 'active'` renders, in place of "Rejoin room", a `<button type="button" disabled>` with the text `Closed`. It has the same classes as the Rejoin button and no `onClick`. Clicking it does not call `onEnterRoom`, and the card has no button named "Rejoin room".
- [ ] **Active history card unchanged.** A history room with `status === 'active'` still renders "Rejoin room" ("Joining..." while it joins) and calls `onEnterRoom(room.id)`, exactly as today.
- [ ] **409 shown.** When `POST /api/rooms/:roomId/join` answers `409 { ok: false, message: 'This room is closed.' }`, the lobby stays open and the text `This room is closed.` shows in the existing `errorMessage` paragraph (under "Room status"). This already works through `enterRoom` → `setErrorMessage(error.message)`, so no code change is expected; the test pins it.
- [ ] **Sidebar Log out.** `Sidebar` takes a required prop `onLogout: () => void | Promise<void>` (same type as `TopbarProps.onLogout`). The desktop "Log out" button has `onClick={onLogout}`. `App` passes `onLogout={handleLogout}` to `<Sidebar>`. Clicking it in the app ends on the Landing screen, the same as Topbar's logout.
- [ ] The Settings button, the mobile bar, the last-session "Rejoin" card, the Public Rooms list, styles and copy stay as they are.
- [ ] Every existing Vitest and Playwright test passes unchanged. `npm run typecheck` and `npm run build` exit 0. No Playwright baseline image changes (every fixture room is `active`); if one does change, list it and save before/after to `artifacts/screenshots/011/`.

## Decisions (Opus's call, override if wrong)
- Disabled button labelled `Closed`, not a hidden button. Why: it keeps the card layout the same and tells the user why they cannot enter; the existing `disabled:opacity-60` class gives the disabled look with no new style.
- The check is `room.status !== 'active'`, matching the `Closed room` term and the BE 409 rule (archived and paused alike). `Room.status` is already in the `Room` type.
- Closed history cards stay in the list (no filtering, no badge, no lobby reload after a 409). Why: smallest change; the history list is the user's past rooms.
- The last-session card needs no change: `GET /api/users/last-session` already returns only active rooms (CONTRACTS.md).
- `onLogout` is required, not optional. Why: `tsc` then fails if `App` forgets to pass it, so the wiring is checked without an App-level test.
- The 409 test is a guard (green on both commits): the error path already exists. It stubs the join for the active fixture history room, which matches the race "room closed after the lobby loaded".

## Scope
- May edit: `frontend/src/features/study-room/components/StudyLobby.tsx`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/App.tsx` (only the `<Sidebar>` line), `frontend/tests/bugfix/closed-rooms-and-logout.test.tsx` (new)
- Must not touch: every other existing test, `frontend/tests/helpers/**`, `frontend/e2e/**` (except snapshot updates allowed by the last criterion), `frontend/src/services/**`, `frontend/src/lib/**`, `frontend/src/pages/**`, `frontend/package.json`, `frontend/package-lock.json`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(011)` red first; tests are read-only after that commit.
- `frontend/tests/bugfix/closed-rooms-and-logout.test.tsx` (Vitest + Testing Library; reuse `tests/helpers/fixtures.ts`, `fetch-stub`, `fake-socket` the way `tests/bugfix/lobby-refresh.test.tsx` does):
  1. Render `StudyLobby` directly with `lobby.history = [{ ...fixtureHistoryRoom, status: 'archived' }]` and an `onEnterRoom` spy. Expect no button named `/rejoin room/i`, a button named `Closed` that is disabled, and clicking it leaves the spy uncalled. Red today.
  2. Same with `status: 'active'`: a "Rejoin room" button is present and clicking it calls the spy with the room id. Green on both commits.
  3. Render `StudyRoom` (as `lobby-refresh.test.tsx` does) with the fixture lobby; stub `POST /api/rooms/<fixtureHistoryRoom.id>/join` → `409 { ok: false, message: 'This room is closed.' }`. Click "Rejoin room"; expect the text `This room is closed.` and the lobby still shown. Green on both commits (guard).
  4. Render `Sidebar` with `currentScreen="dashboard"`, a `setScreen` spy and an `onLogout` spy. Click the button named "Log out"; expect `onLogout` called once. Red today (no handler; at `test(011)` the extra prop may be a TS error in the test file only, which is fine because Vitest does not typecheck).
- Runner setup: none.

## Contract changes
- None. Uses the `409 'This room is closed.'` on `POST /api/rooms/:roomId/join` already written by spec 010. `GLOSSARY.md` already has `Closed room`.

## Boundaries
- Always: run the full `Commands.Test` before reporting, follow `docs/memory/CONVENTIONS.md`, keep copy, styles, API calls and socket events identical apart from the fixes above, smallest diff that passes.
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any existing test or baseline that changes.
- Never: edit or delete tests after the red commit, write `docs/memory` or `docs/specs`, commit secrets, push or merge.

## Open questions
- Should closed rooms be dropped from History or labelled with a badge instead? Default: keep them, disabled "Closed" button only (bug fix, no new UI).

## Commands
- Prereq: `cd frontend && npm install && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/bugfix/closed-rooms-and-logout.test.tsx`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && lsof -nP -iTCP:3100 -sTCP:LISTEN; npm run test:e2e`
- Baseline (only if one changes): `cd frontend && npx playwright test e2e/flows.spec.ts --update-snapshots=changed && git diff --stat -- e2e/`
- Run: `cd frontend && lsof -nP -iTCP:3000 -sTCP:LISTEN; VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000`, with the real BE: `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start`.

## Playwright
With `playwright-cli` at 1440x900 on `http://127.0.0.1:3000`. Screenshots go to `artifacts/screenshots/011/`.
1. Log in as user A, create a room, close it (host Close button). Log in as user B who joined that room before it closed (or use A), open Study Room -> the History card for the closed room shows a disabled "Closed" button and no "Rejoin room". Save `history-closed.png`.
2. Same page, an active room in History -> "Rejoin room" still enters the room. Save `history-active-rejoin.png`.
3. On Dashboard, click the desktop Sidebar "Log out" icon -> the Landing screen shows and the user is logged out. Save `sidebar-logout.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), with tests 1 and 4 red at `test(011)`
- `git diff --stat -- frontend/e2e/` (expected empty) and the Playwright screenshot paths
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
