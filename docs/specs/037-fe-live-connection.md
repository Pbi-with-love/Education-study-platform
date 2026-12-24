---
area: fe
depends_on: [030]
parallel_with: [032, 033, 034, 035, 036, 055, 055b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 037: One live connection for the whole login (frontend)

## Goal
Today the browser listens to the server only during a stay in a room. Groups, group chat and notifications concern people on every page. This spec adds a second, small connection for the whole login, and moves the achievement toast to it. It needs nothing new from the backend, so it can run beside 032 to 036.

## Words used here
- **Live connection:** one socket per tab, open while someone is logged in. It never joins a room.
- **Room connection:** the socket of 022, open during a stay. It does not change.
- **Notice:** a toast about something that happened, as opposed to an error of my own action.

## Acceptance criteria

**Connection (`features/live`)**
- [ ] It opens after login, register and a restored session, on every page, and closes at logout, account deletion and when another user logs in. Logged out there is none.
- [ ] It sends no event. The room behaves as before: entering, leaving or losing a room does not touch it, and the other way round. For everybody else I am still one person, and I am in no room because of it.
- [ ] After a drop, also when the server closed the socket, it comes back by itself, each time with a fresh token if the server closed it: at once, then after 1, 2, 5 and then every 10 s, and at once on the browser's `online` event. Never two attempts at a time.
- [ ] A refused handshake: `refreshSession()` once, then try with the new token. If the refresh answers 401 or 403 it stops and says nothing, until the next login; the next request of the app deals with it as today (056 shows a suspended person why). If it fails in another way, it goes on as after a drop.
- [ ] Nothing about this connection is ever shown: no strip, no toast. Pages still work without it.
- [ ] Parts of the app can do two things: listen to a server event while mounted, and be told after each **re**connect, to load again what they may have missed. A listener is removed with its component.

**Achievements**
- [ ] `achievement:unlocked` is read from the live connection only, so the toast also comes when I am in no room (known limit of 022b). It shows once per `code` until another user logs in, also if the event comes twice.

**Notices**
- [ ] One function shows a notice. While Focus Mode holds things back (028), notices wait and come afterwards, each once, in order. The achievement toast uses it, and the holding code in `features/room` for it goes.
- [ ] Errors of my own actions and the room's own messages are not notices and never wait.

**Quality**
- [ ] No visible change, no baseline image changes. `architecture.test.ts` and lint pass unchanged.

## Design
```
features/live/  liveConnection.ts (plain TypeScript), LiveProvider.tsx, index.ts
index.ts exports: LiveProvider, useLiveEvent(event, handler), useLiveReconnect(handler), useNotice()
```
- `LiveProvider` sits in `app/`, inside the session and above the pages. It gets `currentUser` and `held: boolean` as props. The shell reads `held` from the room, whose `index.ts` exports it; `features/live` imports no other feature.
- `lib/socket.ts` gets one function that makes a socket without connecting it; room and live connection both use it, with `reconnection: false` as in 022.
- `useLiveEvent` keeps the newest handler in a ref, so a new render does not bind again. Event names and payloads are typed by `@nexus/contracts`.

## Decisions (Opus's call, override if wrong)
- **A second socket, not one shared by both.** The room's socket has strict rules about joining, waiting and ending (022). Mixing them would put every room test at risk for one saved connection. The server allows several sockets per user, and presence counts only sockets in a room. Mark it `shortcut: two sockets per tab during a stay, share one when the number of connections matters`.
- **Its own waiting times.** The room promises 3 s, this one promises nothing and should not hammer a server that is down.
- **Alone in one spec,** because it needs no new backend and all later frontend specs need it.

## Scope
- May edit: `frontend/src/features/live/**` (new), `frontend/src/app/**`, `frontend/src/lib/socket.ts`, in `frontend/src/features/room/**` only the achievement listener, the held notices and `index.ts`, the tests below
- Must not touch: any `package.json` or lockfile, any baseline image, `packages/**`, `backend/**`, `docs/**`, other features and pages

## Tests (written test-first by the area worker)
Worker commits `test(037)` red first; tests are read-only after that commit. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/unit/live-connection.test.ts` (fake socket, fake timers): the waiting times, `online`, no two attempts; refused handshake with a good, a 401, a 403 and a failed refresh; closed by the server, then the same four; stop during each step; no listener left; a reconnect is told, the first connect is not.
- `frontend/tests/app/live-provider.test.tsx` (`<App/>`): opens after login, register and restore; closes at logout and account deletion; new user; two sockets during a stay, one before and after; a room drop leaves it alone; a live drop shows nothing.
- `frontend/tests/app/notices.test.tsx`: an achievement on Explore without a stay, in a room, twice, for the next user; held in focus and shown after it, two in order; an error in focus shows at once.
- `frontend/e2e/live.spec.ts`: login, no room, the server sends an achievement: the toast shows on Dashboard. Drop and restore: a second one shows.

**Allowed edits to existing tests, all in `test(037)`**
- `tests/helpers/fake-socket.ts` and `e2e/helpers/fake-socket-io.ts`: several sockets at once; helpers name which one they mean, by default the room's.
- Tests that count sockets or look at "the" socket. Achievement tests of 022b, 028 and `e2e` send the event on the live connection; what they expect stays.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`
- Never: join a room or send a command on the live connection; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- None.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 026b, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/live.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/037/`. Browsers A and B, new users.
1. A logs in and stays on Explore -> one open WebSocket, no `room:join` in it. A creates a room -> two; leaves -> one again; logs out -> none.
2. B joins A's room and at once opens the Dashboard -> the toast for the first room shows there, once. Save `achievement-dashboard.png`.
3. A and B in one room: A sees B as one tile, "1 of N people online" on Explore counts B once.
4. B goes offline for 20 s and back -> no message about the live connection; the room returns as before.
5. A runs a focus timer with Focus Mode on; an achievement earned during it shows only after focus has ended.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
