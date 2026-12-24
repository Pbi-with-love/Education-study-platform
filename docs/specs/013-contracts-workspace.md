---
area: be
depends_on: []
parallel_with: [012]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md]
---

# Spec 013: npm workspaces and the shared contracts package

## Goal
Turn the repo into npm workspaces and give FE and BE one source for HTTP and socket shapes: `packages/contracts` (`@nexus/contracts`). App behaviour does not change.

## Acceptance criteria
**Workspaces**
- [ ] Root `package.json`: private, `type: module`, `workspaces: ["packages/*", "backend", "frontend"]`, `engines.node: ">=22.18"`. Scripts `test`, `typecheck`, `build` each run the same script in every workspace (`--workspaces --if-present`).
- [ ] One root `package-lock.json`. `backend/package-lock.json` and `frontend/package-lock.json` are deleted. From a tree with no `node_modules`, `npm ci` at the root succeeds.
- [ ] `backend` and `frontend` list `"@nexus/contracts": "*"` in `dependencies`. Workspace names and existing scripts stay as they are.
- [ ] Installed now, unused until later specs:
  - backend `dependencies`: `zod`, `node-pg-migrate`, `pino`
  - frontend `dependencies`: `react-router@^7`, `@tanstack/react-query`, `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`, `tw-animate-css`, `sonner`
  - root `devDependencies`: `eslint`, `typescript-eslint`, `vite@^6.2.0`
- [ ] Version ranges already in `backend/package.json` and `frontend/package.json` are unchanged. Express stays on 4.

**`packages/contracts`**
- [ ] `package.json`: name `@nexus/contracts`, private, `type: module`, `exports: { ".": "./src/index.ts" }`, no build script; scripts `test` (`vitest run`) and `typecheck` (`tsc --noEmit`); dependency `zod` (v4), dev dependencies `typescript` 5.9 and `vitest` (same ranges as backend).
- [ ] Source is `src/index.ts` (re-exports only), `src/http.ts`, `src/socket.ts`: erasable syntax only, relative imports end in `.ts`. Its `tsconfig.json` uses the same compiler options as `backend/tsconfig.json`.
- [ ] `src/http.ts` exports the Zod schemas in the table below with their inferred payload types, plus plain TypeScript types for every response and shared shape now in `frontend/src/types/api.ts`, with the same names and fields. It adds `CloseRoomResponse` (`{ ok: boolean; roomId: string; message: string }`).
- [ ] `src/socket.ts` exports `clientEventSchemas`, one object keyed by event name covering all 20 client → server events, plus `ClientToServerEvents` derived from it (`z.input`) and a plain `ServerToClientEvents`. Event names and fields match `CONTRACTS.md`.

**Use in the apps**
- [ ] Backend: `Incoming` and `Outgoing` in `backend/src/socket/types.ts` are gone, replaced by `ClientToServerEvents` and `ServerToClientEvents`. `Cycle` is the `pomodoro:start` payload type. No schema is called at runtime yet (spec 015).
- [ ] Frontend: `frontend/src/types/api.ts` and `socket.ts` are deleted and every import updated. `ScreenId` and `AuthMode` move to `frontend/src/types/ui.ts`; `TypedSocket` is exported from `frontend/src/lib/socket.ts`. All imports from `@nexus/contracts` are `import type`.
- [ ] The package loads without a build in plain Node, `tsx`, Vite, Vitest and both `tsc` runs. See the two proof commands under `Commands`.
- [ ] The 57 backend tests, 55 frontend tests and 11 Playwright tests pass, with only type import paths changed (plus whatever spec 012 adds, if merged first). Playwright screenshot baselines are unchanged.
- [ ] `README.md` setup says Node 22.18+, one `npm install` at the repo root, then the existing `cd backend` / `cd frontend` commands. `frontend/README.md` says the same for its install step.

## Schemas for what clients send
`id` = `z.string().min(1)`; `?` = optional. Objects are plain `z.object` (unknown keys are dropped). No transforms except `.trim()`, no defaults (the services keep them).

| Schema (type) | Shape |
|---|---|
| `registerSchema` (`RegisterPayload`) | `email` min 1, `password` min 8, `username?`, `displayName?` strings |
| `loginSchema` (`LoginPayload`) | `email` min 1, `password` min 1 |
| `createRoomSchema` (`CreateRoomPayload`) | `title` trimmed min 1; `description?`, `topic?`, `roomType?`, `difficultyLevel?` strings |
| `leaveRoomSchema` (`LeaveRoomPayload`) | `sessionId` id |
| `updateProfileSchema` (`UpdateProfilePayload`) | `displayName?`, `bio?`, `headline?`, `username?` strings, empty allowed |

| Event | Shape |
|---|---|
| `room:join` | `roomId` id, `sessionId` id, `mediaState?` `{ isMicOn, isCameraOn, isScreenSharing }` booleans, `lurk?` boolean |
| `room:leave` | `roomId` id, `sessionId` string, nullish (the FE sends it today) |
| `room:close`, `pomodoro:pause`, `pomodoro:resume`, `pomodoro:cancel` | `roomId` id |
| `room:phase:set` | `roomId` id, `phase` enum |
| `participant:status` | `roomId` id, `status` enum |
| `participant:media` | `roomId` id, `isMicOn`, `isCameraOn` booleans |
| `participant:screen-share` | `roomId` id, `isScreenSharing` boolean |
| `chat:send` | `roomId` id, `sessionId` id, `body` trimmed min 1 |
| `reaction:send`, `reaction:remove` | `roomId` id, `messageId` id, `reaction` enum of the five emojis |
| `pomodoro:start` | `roomId` id, `sessionId` string nullish, `cycleType?` enum, `durationMinutes?` positive number (fractions allowed) |
| `webrtc:` / `screen-share:` `offer`, `answer` | `targetSocketId` id, `roomId` id, `description` `{ type: 'offer'\|'answer'\|'pranswer'\|'rollback', sdp?: string }` |
| `webrtc:` / `screen-share:` `ice-candidate` | `targetSocketId` id, `roomId` id, `candidate` `{ candidate?: string, sdpMid, sdpMLineIndex (number), usernameFragment }`, last three nullish |

`ParticipantStatus`, `RoomPhase`, `PomodoroCycleType` and `ReactionType` are inferred from the enums used here, not written twice.

## Decisions (Opus's call, override if wrong)
- Install every R1 dependency now although nothing uses it yet. Why: 014, 020 and later specs run in parallel and must not touch the lockfile. ESLint gets no config or `lint` change here.
- `vite@^6.2.0` as a root dev dependency. Why: in a trial install npm put Vite 8 (from Vitest) at the root and Vite 6 under `frontend/`, so the Vite plugins were typed against the wrong copy and `frontend` typecheck failed. With Vite 6 at the root it passes.
- Pin `react-router` to `^7`. Why: the plan says v7, and `latest` is now v8.
- Generate a fresh lockfile. Why: merging two is not supported. Existing packages move only within their current ranges; a trial install passed the frontend unit tests, build and Playwright screenshots.
- IDs are non-empty strings, not UUIDs, and no maximum lengths. Why: `CONTRACTS.md` states neither, and this spec changes no rule.
- Signalling payloads are Zod objects, not DOM types. Why: 015 needs to validate them, and they type-check against the browser's own types (checked).
- Keep the existing FE names for payloads and responses. Why: import paths change, code does not.
- Not listed in `parallel_with`: 014 and 020, which start after this spec.

## Scope
Agreed exception to the area rule: one BE worker edits both sides.
- May edit:
  - `package.json`, `package-lock.json` (new), `backend/package-lock.json`, `frontend/package-lock.json` (delete), `packages/contracts/**` (new)
  - `backend/package.json`, `backend/tsconfig.json`, `backend/src/**` (type-only edits: imports, annotations, `as const`)
  - `frontend/package.json`, `frontend/tsconfig.json` (`allowImportingTsExtensions`), `frontend/vite.config.ts`, `frontend/vitest.config.ts`, `frontend/playwright.config.ts` (only if resolution needs it; the trial did not)
  - `frontend/src/**` (type imports, the two deleted files, `types/ui.ts`, `lib/socket.ts`), `frontend/tests/**` (type import paths only)
  - `README.md`, `frontend/README.md` (install steps only)
- Must not touch: `.github/**`, `CLAUDE_AlreadyImplement.md`, `backend/tests/**` (spec 012), `backend/schema.sql`, `backend/scripts/**`, `frontend/e2e/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(013)` red first; tests are read-only after that commit.
- `packages/contracts/tests/schemas.test.ts`, table-driven, importing from `../src/index.ts`:
  1. For each of the 5 HTTP schemas and 20 socket events: at least one valid payload parses and one invalid payload fails. The table is typed so that a missing event is a type error.
  2. Edge rows: a 7-character password; a title and a chat body of only spaces; `chat:send` returns the trimmed body; an unknown phase, status, reaction and cycle type; `durationMinutes` 0 fails and 0.05 passes; `room:leave` with `sessionId: null` passes; an ICE candidate with only `candidate` passes.
- The `test(013)` commit also holds what the test needs to run: the workspace `package.json` files, the root lockfile with every dependency, and the contracts `tsconfig.json`. It fails only because `src/` is missing.
- `frontend/tests/**`: five files import `TypedSocket` from `src/types/socket`. Change those paths in `feat(013)`, when the export moves. This is the only edit allowed to a test after the red commit.

## Contract changes
- None. The package mirrors `CONTRACTS.md` as it is.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): a dependency not listed here, edits outside scope, an existing test or screenshot that fails, a mismatch between `CONTRACTS.md` and what the code sends
- Never: change runtime behaviour, call a schema from app code, upgrade Express, update Playwright baselines, edit tests after the red commit (except the five paths above), write `docs/memory` or `docs/specs`, commit secrets, push or merge

## Open questions
- None.

## Commands
- Prereq: local Postgres and Redis running, then `npm ci` at the repo root (`npm install` while creating the lockfile). npm's "install scripts not yet covered" warning is harmless.
- Environment for backend tests. Before 012 is merged the guard accepts only these values; make sure no other backend test run is using them:
  `export TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15`
  If 012 is already in the base, use `education_online_test_013` (`createdb -h 127.0.0.1 education_online_test_013`) and Redis `/14`.
- Test (root): `npm run typecheck && npm test && npm run build`
- E2E: `lsof -nP -iTCP:3100 -sTCP:LISTEN; npm run test:e2e -w frontend` (port must be free)
- Fast loop: `npm test -w @nexus/contracts`
- Proof 1, runtime import by plain Node (the app's own imports are types and get erased, so starting the server does not prove this): `cd backend && node -e "import('@nexus/contracts').then(m => console.log(Object.keys(m.clientEventSchemas).length))"` prints `20`
- Proof 2 / Run (root, against the local test stores): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL="$TEST_DATABASE_URL?sslmode=disable" REDIS_URL="$TEST_REDIS_URL" JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 node backend/src/server.ts`, then `curl -s http://127.0.0.1:4000/health`. Stop it afterwards.

## Playwright
No new flows. The existing suite (`E2E` above) must pass against the committed baselines.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (implementer, test runner)
- Test-commit SHA; `Test` and `E2E` output re-run by the worker lead (command + pass/fail counts per workspace)
- `npm ci` from a tree with no `node_modules`, and the output of both proof commands
- `git diff <test-sha>..HEAD -- frontend/tests packages/contracts/tests` showing only the five import paths
- Open issues / assumptions

## Failure semantics
Non-zero test exit, or a test changed after the red commit beyond the five import paths, = Task failed (not a deliverable).
