---
area: fe
depends_on: [013]
parallel_with: [014]
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 020: Pages have URLs, API reads go through TanStack Query

## Goal
Replace the `screen` state in `App.tsx` with React Router, so F5 keeps the page and the login, and a link opens a room's join screen (FR-01). Move API reads to TanStack Query, so pages refresh on mount and focus (fixes the stale-dashboard line in `IDEAS.md`). Nothing changes visually apart from the new join screen and not-found page.

## Acceptance criteria

### Routes
| Path | Shows | Logged out |
|---|---|---|
| `/` | Landing | allowed |
| `/login`, `/register` | `Login` page in that mode | allowed |
| `/explore` (`?q=`) | Explore | to `/login` |
| `/dashboard`, `/profile` | as today | to `/login` |
| `/rooms` | StudyRoom's lobby | to `/login` |
| `/rooms/:roomId` | the live room if the user is in it, else the join screen | to `/login` |
| anything else | "Page not found" and a button to `/` | allowed |

- [ ] Sidebar, Topbar, Landing and Login buttons navigate to these paths and stay `<button>`s with the same names, `aria-current` and titles. Page buttons add a history entry, so browser Back/Forward move between pages.
- [ ] The Login/Register toggle switches path with `replace` and keeps what was typed in the form.

### Session
- [ ] F5 on any page keeps the page (path and query) and the login. "Restoring your session..." shows until the restore finishes, before any route renders or redirects.
- [ ] One page load sends `POST /api/auth/refresh` once for the restore, also under `StrictMode`.
- [ ] A guarded URL opened while logged out goes to `/login` (`replace`). After login or register the user lands on the original path and query. With no original URL they land on `/explore`. The return target survives the Login/Register toggle.
- [ ] No open redirect: the target comes only from the guard. `/login?next=https://evil.example` ends on `/explore`.
- [ ] A logged-in user opening `/login` or `/register` is sent on in the same way.
- [ ] Logout ends on `/` with no stop at `/login`, clears the query cache and disconnects the room. A second user logging in on the same tab never sees the first user's data.

### Room
"In a room" means StudyRoom holds a `currentRoom`.
- [ ] Opening or reloading `/rooms/:roomId` while not in a room shows the **join screen** inside StudyRoom: a glass card styled like `UnauthenticatedView`, one "Join room" button and a "Back to rooms" button to `/rooms`. It shows no room details. Until the click there is no join POST, no socket, no `getUserMedia` call and no lobby fetch.
- [ ] Clicking "Join room" there runs the same `enterRoom` as the lobby's Join button (one `POST /api/rooms/:roomId/join`, then one `room:join`). The button is disabled and reads "Joining..." meanwhile.
- [ ] If that join fails (404, 409, any error), the join screen stays, shows the server's message with `role="alert"`, and the button works again.
- [ ] Joining or creating a room from the lobby still joins directly through the same buttons, lurk included, with no join screen. On success the URL becomes `/rooms/<id>` (`replace`), but only if the user is still on a `/rooms` path.
- [ ] While in a room, visiting any other page, including `/`, by button or by Back/Forward keeps the room: no second join, no `room:leave`, no socket disconnect; chat, media, participants and timer are intact on return. The Sidebar "Study Room" button returns to it.
- [ ] Only one room at a time: while in room A, reaching `/rooms` or `/rooms/B` inside the app replaces the URL with `/rooms/A`. No join of B.
- [ ] After Leave, or `room:closed` while on a `/rooms` path, the URL becomes `/rooms` (`replace`) and the lobby shows with its usual status message. If `room:closed` arrives on another page, the user stays there.
- [ ] Pressing Back onto a room the user left or was closed out of shows its join screen. It never joins or turns the camera on by itself.
- [ ] A `roomId` from the URL cannot change which endpoint is called: `/rooms/..%2F..%2Fauth%2Flogout` followed by a click on Join requests `/api/rooms/..%2F..%2Fauth%2Flogout/join`.

### Data
- [ ] These reads use `useQuery`: lobby, last session, knowledge feed, trending topics, profile, metrics, skill tree, feed, achievements. `services/*` stay the fetch functions. Pages have no `useEffect` that fetches.
- [ ] Returning to Dashboard, or refocusing the tab on it, refetches metrics and shows the new numbers without a reload.
- [ ] The full-page spinner shows only when a query has no data yet. A refetch keeps the current data on screen. Explore still polls every 10 s, without flashing its spinner.
- [ ] A failed refetch keeps the last data. If a query fails with no data, the page renders its empty state plus its existing red error line ("Failed to load explore data." and so on; today that line can never appear).
- [ ] A 401 is still handled only by `lib/http.ts`: parallel 401s share one refresh, each request is retried at most once, and Query adds no retry.
- [ ] Mutations invalidate as in the Decisions table. Leaving a room fetches the lobby exactly once (pinned by `lobby-refresh.test.tsx`).
- [ ] Explore's search text is `?q=`: a link or F5 restores it. Typing in the Topbar on Explore uses `replace`; typing on another page pushes `/explore?q=...`. Clearing removes the parameter. Fast typing and typing in the middle of the text lose no characters and do not move the caret.

### Nothing else moves
- [ ] All existing Vitest and Playwright tests pass with only the test edits listed under Tests. No baseline image changes. `npm run typecheck` and `npm run build` exit 0.

## Decisions (Opus's call, override if wrong)
- **Room id in the URL, not the slug.** Join takes an id, and the lobby returns at most 12 public and 8 history rooms, so a slug from a link cannot be resolved reliably. By-slug is a Contract need, below.
- **`/login` and `/register`, two paths, one component.** Each can be linked, and there is no query parameter to validate.
- **The return target is React Router `location.state`, set by the guard.** A crafted link cannot set it, so no URL-checking code is needed. It survives F5.
- **`<BrowserRouter useTransitions={false}>` with `<Routes>`** (v7, import from `react-router`). We use no loaders. The prop matters: by default v7 wraps navigation in `startTransition`, which breaks an input controlled by the URL and lets the guard redirect to `/login` during logout. On logout, navigate and clear the user in the same tick.
- **StudyRoom is mounted once for the whole login, above the routed pages, hidden unless the path is under `/rooms`.** Today opening Landing unmounts it and drops the room; Back can now reach `/`, so it must survive there too (ARCHITECTURE rule 9). The shell therefore keeps one stable tree position for StudyRoom and drops only Sidebar and Topbar on `/`, `/login`, `/register` and not-found. Render none of the shell when logged out, because jsdom tests see `hidden` elements.
- **StudyRoom does not import the router.** It gets optional props: the room id from the URL, a callback when the current room changes (id after a join, `null` after leave or close), and one for "Back to rooms". The shell does the navigation. Existing tests that render `<StudyRoom>` alone keep working.
- **Page components keep their props and files.** Small route wrappers in `src/app/` pass `searchQuery`, `setScreen` and so on. Sidebar and Topbar keep `currentScreen`/`setScreen`; the shell maps `ScreenId` to a path. `src/App.tsx` stays as a thin composition, because tests import it.
- **Session restore uses a "started" ref, with no cancel on unmount.** The backend rotates refresh tokens, so the second StrictMode call would be rejected and log the user out.
- **A link or F5 never starts the camera and mic by itself.** It shows the join screen, and the click joins with media exactly like the lobby's Join button. Spec 026 turns this screen into the real preview (topic, phase, people, silent join) once the preview endpoint exists.
- **Query defaults:** `retry: false` (as today), `staleTime: 0`, refetch on mount and focus. One `createQueryClient()` in `src/lib/queryClient.ts`, used by the app and the tests; the app creates one client per `App` mount.
- **Keys and options live in one file, `src/services/queries.ts`** (`queryOptions` objects): `['rooms','lobby']`, `['rooms','last-session']`, `['rooms','knowledge-feed']`, `['topics','trending']`, `['me','profile' | 'metrics' | 'skill-tree' | 'feed' | 'achievements']`.

| Mutation | Effect on the cache |
|---|---|
| create room | refetch lobby and last session before entering (as today), invalidate `['topics']` |
| join | invalidate `['me']` |
| leave, `room:closed` | invalidate `['rooms']` and `['me']` **before** resetting the room state, while the lobby query is still disabled; otherwise the lobby is fetched twice |
| save profile | merge the PUT response into `['me','profile']` with `setQueryData`; if nothing is cached, invalidate it instead |
| logout | `queryClient.clear()` |

- **`useLobby` keeps its signature and return value**, built on `useQuery` with `enabled: Boolean(currentUser) && active`. StudyRoom passes `active` as false in a room and on the join screen. `loadLobby` refetches both queries. `isLobbyLoading` is true for the first load and for `loadLobby`, not for background refetches.
- **Explore's "Join Room" buttons still open the lobby.** Joining straight from Explore belongs to spec 026.
- **The search box is empty on pages other than Explore**, since the text now lives in Explore's URL. Search is the only Explore filter today, so `q` is the only parameter.
- Animate pages with the `useOutlet()` element, not `<Outlet/>`, inside `AnimatePresence`: `<Outlet/>` would show the new page during the old page's exit. Key it by page, not by the full URL, so typing in search does not remount Explore.

## Scope
- May edit:
  - `frontend/src/app/**` (new: `router.tsx`, `providers.tsx`, `layout.tsx`, plus a session context file if needed), `frontend/src/App.tsx`
  - `frontend/src/lib/queryClient.ts` (new), `frontend/src/services/queries.ts` (new)
  - `frontend/src/services/roomService.ts` (only `encodeURIComponent` on the ids in the join and leave paths)
  - `frontend/src/pages/{Explore,Dashboard,Profile,StudyRoom}.tsx`, `frontend/src/features/study-room/hooks/useLobby.ts`, `frontend/src/features/study-room/types.ts` (props only), `frontend/src/features/study-room/components/JoinRoomView.tsx` (new, the join screen)
  - the test files listed under Tests
- Must not touch: `frontend/src/lib/http.ts`, `frontend/src/lib/socket.ts`, the other `study-room/hooks/*`, `frontend/src/components/**`, `frontend/src/pages/{Login,Landing}.tsx`, `frontend/e2e/flows.spec.ts-snapshots/**`, `package.json` and lockfiles, `packages/**`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(020)` red first; tests are read-only after that commit.

**Allowed edits to existing tests, all in the `test(020)` commit:**
- New `frontend/tests/helpers/render.tsx`: exports `render` and `renderHook` that wrap Testing Library's with a fresh `createQueryClient()` provider through the `wrapper` option. No router in it: `App` brings its own, and nested routers throw.
- In files that render pages or `useLobby` (`pages`, `study-room`, `dashboard-metrics`, `lobby-refresh`, `closed-rooms-and-logout`, `no-ai-no-questions`, `last-session`, `useLobby`), change **only the import** of `render`/`renderHook` to that helper. Assertions, stubs and steps may not change.
- `frontend/tests/setup.ts` may add `notifyManager.setScheduler(queueMicrotask)` (Query notifies on a `setTimeout` by default, and `last-session.test.ts` asserts right after `act`), and an `afterEach` that resets the URL with `window.history.replaceState(null, '', '/')`.
- `helpers/fetch-stub.ts`, `fake-socket.ts`, `fixtures.ts` and everything in `e2e/` that exists today stay as they are.

**New tests:**
- `frontend/tests/app/routing.test.tsx` (renders `<App/>`, sets the URL first with `history.pushState`): restore before redirect; one refresh under `StrictMode`; guard and return with query; `/login?next=` ignored; toggle keeps the return target and form; logout to `/` and an empty cache for the next user; not found; `?q=` restore, `replace` vs push, clear, and typing in the middle of the text.
- `frontend/tests/app/room-routing.test.tsx` (`<App/>`, fake socket): a room link shows the join screen with no POST, no emit and no `getUserMedia` call; clicking Join sends one POST and one emit; a failed join shows the message and can be retried; "Back to rooms" opens the lobby; Join in the lobby enters directly; room survives Dashboard, `/` and Back; `/rooms/B` while in A; Leave then Back shows the join screen without joining; `room:closed` on Dashboard stays on Dashboard; the encoded id case.
- `frontend/tests/app/queries.test.tsx`: Dashboard shows new metrics after leaving and returning, and after a `visibilitychange`; Explore's 10 s poll (fake timers) keeps content on screen; failed first load shows the error line, failed refetch keeps data; three parallel 401s cause one refresh and one retry each; profile save shows the new headline.
- `frontend/e2e/router.spec.ts` (reuses `mock-api` and `fake-socket-io`; override single routes with `page.route` in the test): F5 on `/dashboard`; `/rooms/room-1` logged out, then login, then the join screen (axe clean, no overflow at 375 px), then Join, then in the room; F5 in the room shows the join screen; in the room, Dashboard, browser Back, chat text still there and one join POST in total.
- Runner setup: none (`react-router` 7 and `@tanstack/react-query` 5 come from spec 013).

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract need** to repeat in `worker_done`: `GET /api/rooms/:slug/preview`, returning at least the room `id`, so links can become `/rooms/:slug`.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, keep copy, classes and socket events as they are, smallest diff that passes.
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, a baseline that differs, `react-router` or `@tanstack/react-query` missing after `npm install`.
- Never: edit or delete tests after the red commit, update snapshots, write `docs/memory` or `docs/specs`, touch lockfiles, commit secrets, push or merge.

## Open questions
- When the session expires for good while a page is open, today the page just stops updating. Default: keep that; the next F5 goes to `/login`.
- Production hosting must serve `index.html` for unknown paths. Default: spec 029 (Vite dev and preview already do).

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/app`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && npm run test:e2e` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Baselines unchanged: `git diff --stat <base>..HEAD -- frontend/e2e/flows.spec.ts-snapshots` prints nothing
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE: `cd backend && HOST=127.0.0.1 PORT=4000 npm start` (check both ports with `lsof` first)

## Playwright
With `playwright-cli` at 1440x900 on `http://127.0.0.1:3000`. Screenshots go to `artifacts/screenshots/020/`.
1. Logged out, open `/dashboard?x=1` -> `/login`; log in -> `/dashboard?x=1`. F5 -> same page, still logged in. Save `f5-dashboard.png`.
2. Type a topic in the Topbar on Dashboard -> `/explore?q=...` with filtered results; F5 -> same results. Save `explore-q.png`.
3. Create a room -> `/rooms/<id>`; send a chat message; open Dashboard, then browser Back -> the message is still there. Save `room-after-back.png`.
4. Copy the room URL to a second browser session as another user -> login, then the join screen with no camera prompt (save `join-screen.png`); click "Join room" -> in the same room. Save `room-link.png`. F5 -> the join screen again.
5. Leave -> `/rooms`; browser Back until the old room URL -> the join screen, not the room. Save `back-after-leave.png`.
6. Open `/nope` -> not-found page. Save `not-found.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `git diff <base>..<test-sha> -- frontend/tests` for the existing files, showing import lines and `setup.ts` only
- Playwright screenshot paths, and the empty baseline diff
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
