---
area: fe
depends_on: [003, 006]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/specs/003-fe-ui-audit.md]
---

# Spec 007: Frontend bug fixes

## Goal
Fix the FE bugs found in the integrate step, on top of the merged spec 003 UI. Add no feature, endpoint, socket event, polling or dependency. The FE follows the contracts that spec 006 already set (`messagesSent`, `'YYYY-MM-DD'` dates, uuid `chat:new.id`, last-session returns active rooms only).

## Acceptance criteria
- [ ] **Lobby refetch on enter.** The `StudyRoom` component stays mounted while hidden (as `App` does today). It fetches `GET /api/rooms` and `GET /api/users/last-session` each time the Study Room lobby becomes visible: the user has a `currentUser`, the `study` screen is active, and there is no current room. It does not fetch while the screen is hidden. A room created by someone else after the first load shows up when the user comes back to Study Room, with no click on Refresh. After leaving a room, or after `room:closed`, the lobby refetches once (not twice).
- [ ] **Stale Rejoin.** When `GET /api/users/last-session` returns `{ ok: true, room: null }`, the "Continue where you left off" card with its "Rejoin" button disappears. If that request fails, the last known value stays.
- [ ] **Messages sent.** With metrics `messagesSent: 7`, the Dashboard "Messages Sent" tile shows `7`, not `—`. `UserMetricsResponse.messagesSent` is typed `number` (required), as in CONTRACTS.
- [ ] **Weekly weekday.** `weeklyMinutes[].date` (`'YYYY-MM-DD'`) is parsed as a local calendar date. With `TZ=America/Los_Angeles`, `{ date: '2026-12-14', minutes: 45 }` (a Monday) lands on the `Mon` bar, not `Sun`.
- [ ] **Chat ids.** With a `chat:new` whose `id` is a uuid, clicking a reaction on that message emits `reaction:send` with `messageId` set to that uuid, and the following `reaction:new` shows on it. `grep -rn "msg-" frontend/src` prints nothing (no temp-id workaround is left).
- [ ] Every existing test in `frontend/tests/**` and `frontend/e2e/**` passes unchanged, and no flow snapshot is regenerated. `npm run typecheck` and `npm run build` exit 0.

## Decisions (Opus's call, override if wrong)
- Root cause of bug 1: `App` keeps `StudyRoom` mounted behind `hidden`, so `useLobby` loads only when `currentUser` changes. Fix: `StudyRoomProps` gets `isActive?: boolean` (default `true`, so existing renders behave as today), and `App` passes `isActive={screen === 'study'}`. `useLobby` gets `active: boolean`, its effect runs on `[currentUser, active, loadLobby]` and loads only when both are truthy. `StudyRoom` passes `active: isActive && !currentRoom`. Why: one effect covers entering the screen, leaving a room and a host close, with no new event and no polling.
- Because that effect fires when `currentRoom` becomes `null`, remove the `await lobbyState.loadLobby()` calls in `doActualLeave` and `onRoomClosed`. Keep the call in `handleCreateRoom` and the Refresh button. Why: one fetch per return, not two.
- Explore already refetches on every enter (it remounts by `key={screen}`) and already polls every 10 s. Leave it as it is. Why: not part of the bug, and the plan forbids adding polling (removing existing polling is a behaviour change, so out of scope too).
- Bug 2: in `loadLobby`, a fulfilled last-session sets `setLastSession(value.room ?? null)`. A rejected one keeps the old value. No explicit clear on leave or close. Why: the refetch after leave/close (decision above) returns the truth. A room the user left but that is still active is a valid Rejoin.
- Bug 4: parse with `const [y, m, d] = w.date.split('-').map(Number); new Date(y, m - 1, d)`. Export `buildWeeklyChart` from `pages/Dashboard.tsx` as a named export so it can be unit-tested (the chart shows no numbers in the DOM). Why: the smallest change, with no date library.
- The TZ test sets `process.env.TZ = 'America/Los_Angeles'` at the top of its own file and restores it in `afterAll`. Why: Vitest runs files in forked processes by default, and Node applies a runtime `TZ` change, so no config edit is needed. If it does not take effect, ask first, and do not edit `vitest.config.ts`.
- Bugs 3 and 5 already work in today's code (the tile reads `metrics?.messagesSent`, and `useChat` uses whatever id `chat:new` carries). Their tests are guards and may be green at the red commit. Say which ones in worker_done. The only code change for bug 3 is making the type required.
- Existing tests that encode the old buggy behaviour: none found. `tests/unit/useLobby.test.ts` calls `useLobby({ currentUser })`, so `active` is an optional option defaulting to `true` to keep it compiling and green. The `msg-*` ids in fixtures are just fixture values. If one turns out to encode a bug, ask first.

## Scope
- May edit: `frontend/src/App.tsx`, `frontend/src/pages/StudyRoom.tsx`, `frontend/src/pages/Dashboard.tsx`, `frontend/src/features/study-room/hooks/useLobby.ts`, `frontend/src/features/study-room/types.ts`, `frontend/src/types/api.ts`, new test files under `frontend/tests/bugfix/` (red commit only), `artifacts/screenshots/007/**`
- Must not touch: `backend/**`, `docs/**`, every existing file in `frontend/tests/**` and `frontend/e2e/**` (including helpers, fixtures and snapshots), `frontend/package.json`, `frontend/package-lock.json`, `frontend/vitest.config.ts`, `frontend/playwright.config.ts`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/.env*`

## Tests (written test-first by the area worker)
Worker commits `test(007)` red first; tests are read-only after that commit. Use `tests/helpers/{fetch-stub,fake-socket,fixtures}.ts` read-only, and build any changed bodies inline in the test.
- `frontend/tests/bugfix/lobby-refresh.test.tsx`:
  - `StudyRoom` with `isActive={false}` makes no `GET /api/rooms`. A rerender with `true` fetches, and a lobby that was changed in the stub while hidden shows its new room title without clicking Refresh.
  - `App`, booted with a successful `POST /api/auth/refresh` and `GET /api/auth/me`: open Study Room, go to Explore, change the stubbed `GET /api/rooms` to add a room, open Study Room again, and the new room is listed.
  - After join, then Leave and Skip, `GET /api/rooms` is called exactly once more.
- `frontend/tests/bugfix/last-session.test.ts`: `useLobby` with last-session first returning `fixtureLastSession` and then `{ ok: true, room: null }`. After `loadLobby()`, `lastSession` is `null`. A third response of 500 keeps the previous value.
- `frontend/tests/bugfix/dashboard-metrics.test.tsx`: Dashboard with `messagesSent: 7` shows `7` in the Messages Sent tile (guard). `buildWeeklyChart([{ date: '2026-12-14', minutes: 45 }])` under `TZ=America/Los_Angeles` gives `Mon` = 45 and `Sun` = 0 (red).
- `frontend/tests/bugfix/chat-uuid.test.ts`: `useChat` with a fake socket. `chat:new` with `id: '3f1c…'` (a uuid), then `handleReaction(uuid, '👍')` emits `reaction:send` with that `messageId`, and `reaction:new` for it fills `reactions[uuid]` (guard).
- Runner setup: none.

## Contract changes
- None. This spec only follows the spec 006 entries already in `docs/memory/CONTRACTS.md`.

## Boundaries
- Always: run the full `Commands.Test` before reporting, follow `docs/memory/CONVENTIONS.md`, keep visible copy, styles, API calls and socket events identical apart from the fixes above, and make the smallest diff that passes.
- Ask first (via `orca orchestration ask`): any dependency, any edit outside scope, any existing test or snapshot that fails, a TZ test that cannot be made red without a config change.
- Never: add polling, socket events, endpoints or features; edit existing tests, helpers, fixtures or snapshots; edit or delete tests after the `test(007)` commit; write `docs/memory` or `docs/specs`; push or merge.

## Open questions
- The lobby shows its old list for a moment while the refetch is in flight. Default: accept it (the `Refreshing...` state already shows).
- Explore keeps its existing 10 s polling, which the plan's "no polling" rule seems to ban only for new code. Default: leave it; removing it is a separate decision.

## Commands
- Prereq: spec 003 is merged (`StudyLobby`/`Dashboard` markup changed there, so find code by symbol name, not line number); `cd frontend && npm install && npx playwright install chromium`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && lsof -nP -iTCP:3100 -sTCP:LISTEN; npm run test:e2e`
- Red TZ check: `cd frontend && npx vitest run tests/bugfix/dashboard-metrics.test.tsx`
- Run: BE (spec 006 merged) `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start`; FE `cd frontend && lsof -nP -iTCP:3000 -sTCP:LISTEN; VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000`

## Playwright
With `playwright-cli` against `http://127.0.0.1:3000` and the real BE (if 006 is not merged, report `pending: BE not merged`). Use two browser contexts, A and B, with two users. Screenshots go to `artifacts/screenshots/007/`.
1. B logs in and opens Study Room (lobby loads). B goes to Explore. A creates a public room "007 Fresh Room". B opens Study Room again -> "007 Fresh Room" is listed without clicking Refresh.
2. B joins "007 Fresh Room", sends a message, and reacts 👍 on it -> the reaction shows for A and B.
3. A (the host) closes the room -> B is back in the lobby, and the "Continue where you left off" card does not show "007 Fresh Room".
4. B opens Dashboard -> the Messages Sent tile shows a number (at least 1), and today's bar sits on today's weekday.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), naming which new tests were red at `test(007)` and which were guards
- Playwright screenshots/paths
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
