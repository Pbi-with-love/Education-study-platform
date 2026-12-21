---
area: fe
depends_on: []
parallel_with: [001]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/memory/GLOSSARY.md]
---

# Spec 002: Frontend TypeScript refactor (behaviour- and look-preserving)

## Goal
Move all of `frontend/` from JS/JSX to strict TypeScript/TSX and break up the tight coupling: `StudyRoom.jsx` and the other pages over 300 lines become feature components and hooks, and one typed API layer (built from `docs/memory/CONTRACTS.md`) owns every HTTP call and socket payload. What the user sees and does stays the same: no new features, routes, API calls or visual changes.

## Acceptance criteria
- [ ] Commit `test(002)` holds the characterization tests (list under Tests). Every one of them passes on the current JS code at that commit, and the Playwright screenshot baselines are recorded from the old code in that same commit.
- [ ] After the refactor, the whole `test(002)` suite passes unchanged (`git diff --stat <test-sha>..HEAD -- frontend/tests/characterization frontend/tests/setup.ts frontend/tests/helpers frontend/e2e frontend/vitest.config.ts frontend/playwright.config.ts` is empty). This includes the screenshot comparisons, so the look is unchanged.
- [ ] `find frontend/src -name '*.js' -o -name '*.jsx'` prints nothing. `vite.config.js` becomes `vite.config.ts`. `main.jsx` becomes `main.tsx`, and `index.html` points to it.
- [ ] `npm run typecheck` (`tsc --noEmit`, `strict: true`) exits 0. Explicit `any` and `as unknown as` appear only at browser or third-party boundaries (WebRTC, `motion`), each with a `// shortcut:` comment.
- [ ] Typed API layer:
  - `src/types/api.ts` holds the HTTP shapes (`AuthUser`, `Room`, `Participant`, `PomodoroState`, `AiRoomMessage`, and one response type per endpoint the FE calls).
  - `src/types/socket.ts` holds `ServerToClientEvents` and `ClientToServerEvents`, covering every event the FE emits or listens to, with payloads exactly as in CONTRACTS.md.
  - `getSocket()` returns `Socket<ServerToClientEvents, ClientToServerEvents>`.
  - `http<T>()` is generic, and each service function returns its typed response.
- [ ] Only `src/services/*` and `src/lib/*` import `src/lib/http`. `grep -rn "lib/http" frontend/src/pages frontend/src/features frontend/src/components` prints nothing. The calls that Explore, Dashboard and Profile make today move, with the same paths, methods and bodies, into `services/roomService.ts` (`getKnowledgeFeed`), `services/userService.ts` (profile, update profile, metrics, skill tree, feed, achievements) and `services/topicService.ts` (trending).
- [ ] Only one module per feature calls `getSocket()`/`disconnectSocket()`: the study-room container (`features/study-room/StudyRoomContainer.tsx`, or the page itself). The hooks take the typed socket as a parameter, so they can be tested with a fake socket and nothing has to be mocked.
- [ ] `StudyRoom` is split under `src/features/study-room/`:
  - `hooks/`: at least `useRoomSocket` (binds and unbinds the server events, join and leave), `useChat`, `usePomodoro` (state plus the countdown tick and host controls), `useQuestions`, `useRoomAi`, `useWebRtc` (peers and signaling) and `useLocalMedia`.
  - `components/`: lobby, room header and phase bar, video grid with `VideoTile`, chat panel, questions panel, AI panels, quiz modal and achievement toast.
  - `constants.ts` and `format.ts` hold the existing constants and formatters.
  - `pages/StudyRoom.tsx` only composes these parts.
- [ ] No file in `frontend/src` is longer than 300 lines (`find frontend/src -name '*.ts*' | xargs wc -l | sort -n | tail -3`). `Landing`, `Explore` and `Profile` are split into section components under `src/features/<page>/`. `Dashboard`, `Login` and the layout components are only converted.
- [ ] Pages keep their paths, default exports and props: `src/pages/{Landing,Login,Explore,Dashboard,Profile,StudyRoom}.tsx`, `src/App.tsx`, `src/components/layout/{Sidebar,Topbar}.tsx`. `StudyRoom` stays mounted while hidden (App keeps the `hidden` wrapper). The code has no router.
- [ ] Each new hook has its own unit tests in `frontend/tests/unit/` (added in the refactor commits; adding new tests there is allowed). They use the fake socket and fake timers, for example: `usePomodoro` counts down and the host controls emit `pomodoro:start|pause|resume|cancel`; `useChat` ignores empty input and emits `chat:send`; `useRoomSocket` removes every listener on teardown.
- [ ] Unused dependencies are removed: `express`, `dotenv`, `@google/genai`, `@types/express`, `tsx`, `autoprefixer` (grep shows none of them is used). The dead `process.env.GEMINI_API_KEY` `define` and the unused `@` alias are removed from the vite config. `package.json` `name` becomes `education-online-frontend`. The README drops the `GEMINI_API_KEY` step.
- [ ] Scripts: `npm test` (`vitest run`), `npm run typecheck`, `npm run lint` (same as typecheck), `npm run test:e2e` (`playwright test`), `npm run build` (`tsc --noEmit && vite build`) and `npm run dev` (still `--port=3000`) all work. `npm test`, `npm run typecheck`, `npm run build` and `npm run test:e2e` exit 0.

## Decisions (Opus's call, override if wrong)
- The characterization tests mock only the outer boundaries, so moving files cannot break them:
  - HTTP: a `globalThis.fetch` stub keyed by method and path. It fails closed on any unexpected URL.
  - Socket: `vi.mock('socket.io-client')` returns a fake socket. It supports `on/off/once/emit/connect/disconnect/connected/auth/id`, records emits, and lets the test push server events.
  - Browser: the setup file stubs `getUserMedia` (it rejects, so the test takes the "media off" join path), a no-op `RTCPeerConnection` class and `scrollIntoView`.
  
  Tests import only `src/App`, `src/pages/*`, `src/services/*`, `src/lib/http` and `src/lib/socket`, always without a file extension, so the same tests work on `.jsx` and `.tsx`.
- The public seams are frozen because the tests depend on them:
  - `lib/http` exports `http`, `setAccessToken` and `getAccessToken`. Its behaviour stays: one shared refresh promise, a single retry after a 401, `skipAuthRetry`, the `Error` with `.status`/`.data`, and an empty body parsed as `{}`.
  - `lib/socket` exports `getSocket` and `disconnectSocket`. `getSocket` throws when there is no token and uses `transports: ['websocket']` with `auth.token`.
  - `services/authService` and `services/roomService` keep their current exports.
  
  Wrapping them, as opposed to building a DI container, is enough: the hooks take the socket as a parameter, and the services are plain functions.
- Playwright runs the real app against a mocked API, so no backend is needed:
  - `webServer` runs `vite --host 127.0.0.1 --port 3100 --strictPort` with `VITE_API_BASE_URL=http://127.0.0.1:4999`, a port where nothing listens.
  - `page.route('http://127.0.0.1:4999/api/**')` serves the fixtures.
  - `page.routeWebSocket(/socket\.io/)` plays a minimal Engine.IO v4 / Socket.IO server: on open it sends `0{"sid":..,"upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}`; it answers `40` with `40{"sid":..}`; it parses `42[...]` events and replies with `42[...]`.
  - Chromium launches with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`.
- "Look-preserving" is enforced by `toHaveScreenshot` baselines that the red commit records on the old code (viewport 1440x900, `maxDiffPixelRatio: 0.01`, dynamic text such as times and the countdown masked). The baselines are taken after the entry animations settle.
- `tsconfig.json` checks `src` and the three config files (`vite`, `vitest`, `playwright`). It excludes `tests/` and `e2e/`, because a type error in a frozen test could not be fixed after the red commit. Vitest and Playwright still transpile those files.
- The metrics fixture uses the fixed 200 shape from spec 001, which is the frozen contract. This spec does not touch how the FE shows a 500.
- `src/types/*` is written by hand from CONTRACTS.md. The FE and BE share no types package, because each area may only edit its own folder.
- No design step: this spec changes no UI, so the `fe-design` / `ui-ux-pro-max` step in `docs/agents/fe.md` does not apply. The UI audit is spec 003.
- Suggested work split for the Neon lead (Neon writes the tests and the split; Hydrogen implements):
  - Worker 1, which must finish first: tsconfig, types, `lib/`, `services/`, the vite config, `main`, `App`, layout, the dependency cleanup.
  - Then two workers in parallel on disjoint files: Worker 2 takes `features/study-room/**` and `pages/StudyRoom.tsx`; Worker 3 takes the other pages and `features/{landing,explore,profile}/**`.

## Scope
- May edit: `frontend/src/**`, `frontend/tests/**`, `frontend/e2e/**`, `frontend/index.html`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/tsconfig.json`, `frontend/vite.config.{js,ts}`, `frontend/vitest.config.ts`, `frontend/playwright.config.ts`, `frontend/README.md`, `frontend/.gitignore` (add `test-results/`, `playwright-report/`)
- Must not touch: `backend/**`, `docs/**`, `frontend/.env*`, `frontend/metadata.json`, `frontend/{AGENTS,CLAUDE,GEMINI}.md`

## Tests (written test-first by the area worker)
Worker commits `test(002)` first. Because these are characterization tests, they pass (green) on the old code. They are read-only after that commit.
- `frontend/vitest.config.ts` (jsdom, `setupFiles: ['tests/setup.ts']`, `include: ['tests/**/*.test.{ts,tsx}']`), `frontend/tests/setup.ts` (jest-dom and the browser stubs)
- `frontend/tests/helpers/{fetch-stub.ts,fake-socket.ts,fixtures.ts}` (`fixtures.ts`: `AuthUser`, `Room`, lobby, join response and `room:joined` payloads taken from CONTRACTS.md)
- `frontend/tests/characterization/http.test.ts`: Bearer header, JSON content type, a 401 leads to one refresh and one retry, two concurrent 401s share one refresh, a failed refresh clears the token and rethrows, the error carries `.status`/`.data`, an empty body gives `{}`
- `frontend/tests/characterization/services.test.ts`: method, path and body of each `authService`/`roomService` call; login, register and restore store the token; logout clears it even when the call fails
- `frontend/tests/characterization/socket.test.ts`: `getSocket` throws when there is no token; `io(url, { autoConnect: false, transports: ['websocket'] })` is created once; `auth.token` is refreshed and `connect` is called; `disconnectSocket`
- `frontend/tests/characterization/app-auth.test.tsx`: the bootstrap shows the restoring message; a failed refresh lands on Landing; Login with an error message shows the server message; a successful login reaches Explore; logout returns to Landing
- `frontend/tests/characterization/study-room.test.tsx`: renders `pages/StudyRoom` with a user. Covers: the lobby lists public and history rooms; join calls `POST /join` and emits `room:join` with `{ roomId, sessionId, mediaState, lurk: false }`; after `room:joined` the participants and the phase show; a pushed `chat:new` shows; sending chat emits `chat:send` and empty chat emits nothing; host pomodoro start emits `pomodoro:start`; after `pomodoro:sync` (running) the countdown shows, and pause/resume/cancel emit; a non-host sees no host controls; leave shows the quiz and then emits `room:leave` and calls `POST /leave`
- `frontend/tests/characterization/pages.test.tsx`: Explore, Dashboard and Profile call the same endpoints and render data from the fixtures; a Profile save sends `PUT /api/users/profile` with the form body
- `frontend/playwright.config.ts`; `frontend/e2e/helpers/{mock-api.ts,fake-socket-io.ts}`; `frontend/e2e/flows.spec.ts` (landing → login → explore → dashboard → profile; study lobby → join room → chat round-trip through the fake socket → pomodoro start → leave), each step with a `toHaveScreenshot`; `frontend/e2e/flows.spec.ts-snapshots/*` (the baselines from the old code)
- Added in the refactor commits: `frontend/tests/unit/*.test.ts(x)` for the new hooks
- Runner setup: dev dependencies `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `@playwright/test`, `@types/react`, `@types/react-dom` (all pre-approved). `typescript` and `@types/node` are already present.

## Contract changes
- None. The FE types are read from the frozen baseline in CONTRACTS.md, and this spec does not edit it.

## Boundaries
- Always:
  - Run `npm test`, `npm run typecheck`, `npm run build` and `npm run test:e2e` before reporting.
  - Keep every user-visible string, class name, API path, method, request body and emitted event identical (moving them is fine).
  - Follow `docs/memory/CONVENTIONS.md`.
  - Keep the diff as small as possible.
- Ask first (via `orca orchestration ask`):
  - any dependency not listed above;
  - any edit outside scope;
  - a characterization test that cannot pass on the old code;
  - a contract shape that does not match what the FE does today.
- Never:
  - change behaviour or looks, or fix the bugs listed below;
  - add a router or state library;
  - edit, delete or re-record tests or screenshot baselines after `test(002)`;
  - write `docs/memory` or `docs/specs`;
  - commit `.env`;
  - push or merge.

## Open questions
- Known FE quirks to keep and list in `worker_done`, not fix:
  - Reactions on live messages use the temp `msg-…` id, so they fail silently on the server.
  - `StudyRoom` keeps the socket alive across screens by staying mounted while hidden.
  - The HTTP and socket base URL defaults to `http://localhost:4000`, which contradicts the `127.0.0.1` convention; the user decides whether to change it in a later spec.
  - The `index.html` title is still "My Google AI Studio App".
- Screenshot baselines depend on the OS. They are recorded on darwin, so CI on Linux would need its own baselines (default: none, since there is no CI yet).

## Commands
- Prereq (once): `cd frontend && npm install && npx playwright install chromium`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && lsof -nP -iTCP:3100 -sTCP:LISTEN; npm run test:e2e`
- Run: `cd frontend && lsof -nP -iTCP:3000 -sTCP:LISTEN; npx vite --host 127.0.0.1 --port 3000` (with the BE from spec 001 on `127.0.0.1:4000` and `VITE_API_BASE_URL=http://127.0.0.1:4000`)

## Playwright
Automated flows live in `frontend/e2e/flows.spec.ts` and run against the mocked API. With `playwright-cli`, against `http://127.0.0.1:3000` and the real BE if it is merged (otherwise report `pending: BE not merged`), check and screenshot each step to `artifacts/screenshots/002/`:
1. `/` -> click Login -> fill email/password -> submit -> Explore shows the rooms and trending topics
2. Sidebar Dashboard -> the metrics, achievements and skill tree render; Sidebar Profile -> edit headline -> save -> the new headline shows
3. Sidebar study room -> create a room -> the room view opens with you as host; send a chat message -> it appears; start the pomodoro -> the countdown runs; pause -> it stops
4. Leave -> the quiz modal -> submit -> back in the lobby, with the room in history

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; proof that the characterization tests pass on the old code (the run output at the test commit); the test output re-run by the worker lead (command + pass/fail counts for vitest and playwright)
- Output of the `find`/`grep`/`wc` checks in the acceptance criteria, plus `npm run typecheck` and `npm run build`
- Playwright screenshot paths (if UI)
- Quirks found (not fixed), open issues, assumptions

## Failure semantics
A non-zero test exit, or a test or baseline changed after the red commit, means the task failed (not a deliverable).
