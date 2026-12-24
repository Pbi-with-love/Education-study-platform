---
area: be
depends_on: [012, 013, 014]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 014b: Backend as a modular monolith

## Goal
Move the whole backend into `src/main`, `src/platform` and `src/modules/{identity,rooms,sessions,discussion,progress}`, with enforced boundaries and lint. HTTP and socket behaviour does not change.

## Acceptance criteria
**Structure**
- [ ] `backend/src` contains exactly `server.ts`, `main/`, `platform/`, `modules/`. The old `routes`, `controllers`, `services`, `repositories`, `socket`, `lib`, `middleware` folders and root files are gone, with no re-export shims.
- [ ] The files, exported functions and ports are those under "Design". A module reaches another only through that module's `index.ts` or a port.
- [ ] Every table is named in SQL only by its owner's `repository.ts`.
- [ ] `architecture.test.ts` passes, and it catches one planted violation per rule.

**Behaviour**
- [ ] Every HTTP response, socket event, payload, status code, message, order and limit is as before. The two intended differences are listed under Decisions.
- [ ] All existing tests under `tests/integration` and `tests/helpers` pass with no edit.
- [ ] The number of SQL queries per request does not grow with the number of rows returned.
- [ ] Create room, join and close each run in one transaction across modules. A failure in any step leaves no row changed.
- [ ] Inside a transaction every query uses it. No call takes a second pool connection.

**One close**
- [ ] Closing a room is one function, `closeRoom` in `modules/rooms/service.ts`. HTTP and socket both call it, and it announces the close itself after the commit.

**Lint**
- [ ] Root `eslint.config.js` covers `backend/**/*.ts` and `packages/contracts/**/*.ts`: `typescript-eslint` recommended, plus `no-floating-promises`, `no-explicit-any` and `no-unused-vars` as errors. A comment marks where spec 022 adds the frontend block.
- [ ] `npm run lint -w backend` and `npm run lint -w @nexus/contracts` pass. There is no `eslint-disable` comment.
- [ ] The `backend` job in `.github/workflows/ci.yml` runs both after `npm ci`.

## Design

### `server.ts` and `main/`
- `src/server.ts` stays the API entry, so `node src/server.ts`, the scripts and the test boot keep working. It only reads config, calls `createContainer(config)`, creates the HTTP server from `app`, calls `io.attach(server)` and listens.
- `main/container.ts` is the only place that builds and connects modules. It returns `{ app, io }`.
- `main/app.ts` builds Express: cors, cookies, JSON, health routes, module routers, error handler. Routers are mounted with one `authenticate` per prefix, so a request is authenticated once:

| Prefix | Mounted |
|---|---|
| `/api/auth` | `identity.authRoutes` (only `/me` is authenticated, inside the router) |
| `/api/rooms` | `authenticate`, `rooms.roomRoutes`, `sessions.roomRoutes`, `discussion.roomRoutes` |
| `/api/users` | `authenticate`, `identity.userRoutes`, `rooms.userRoutes`, `progress.userRoutes` |
| `/api/topics` | `authenticate`, `rooms.topicRoutes` |

Build order: pool and Redis → `identity` → `io` (not attached yet) → `rooms` → `sessions` → `discussion` → `progress` → `app`. Ports that point to a module built later are arrow functions, e.g. `liveSessions: (ids) => sessions.liveSessions(ids)`. On `connection` the container calls `registerSocket(socket)` of rooms, sessions and discussion.

### `platform/`
| File | Content |
|---|---|
| `config.ts`, `redis.ts` | moved as they are |
| `db.ts` | `createPool`, `Database`, a type export of `Pool`, `probe(db)` (from `healthRepository`), and `transactional` (below) |
| `httpError.ts` | `HttpError`, moved; no Express import |
| `http.ts` | `route(handler)`, which passes a rejected promise to `next`, and `errorHandler` |
| `currentUser.ts` | type `CurrentUser` (today's `AuthRow`) and the Express `Request.user` declaration |
| `socket.ts` | the socket types left after 013, `guard`, and `createSocketServer({ corsOrigin, authenticate })`, which returns an unattached `io` with the handshake check and its three messages |

`transactional(pool, methods)` keeps its shape and gains two things: `transaction(work)` calls `work(repo, tx)` with the open transaction as second argument, and `within(tx)` returns the repository bound to a transaction that another module opened. Exported functions that take `tx` use `repo.within(tx)`.

`errorHandler`: `error instanceof HttpError` → its status; JWT errors → 401; everything else → 500 with `error.message`, as today. Do not read `error.status` of other errors: malformed JSON is a 500 today. With this, the per-status `catch` blocks in the controllers go away.

### Module files
`http.ts` holds the Express routers, `socket.ts` the socket handlers, `index.ts` the `create<Name>Module` factory plus the exported types. Extra files are allowed where one file would mix concerns:

| Module | Files | Tables |
|---|---|---|
| `identity` | `http.ts` (auth and profile routers, `authenticate`, refresh cookie), `service.ts` (`createAuthService`), `profile.ts` (`createProfileService`), `tokens.ts` (JWT and refresh sessions, no Express), `repository.ts` | users, user_profiles, user_settings |
| `rooms` | `http.ts`, `socket.ts` (`room:close`), `service.ts` (`createRoomService`), `topics.ts` (`createTopicService`), `policy.ts` (`isHost(room, userId)`, `isOpen(room)`), `repository.ts` | study_rooms, room_members, room_topics, topics |
| `sessions` | `http.ts` (join, leave), `socket.ts` (join, leave, disconnect, phase, status, media, screen share, pomodoro, `announceClosed`), `signaling.socket.ts`, `service.ts` (`createSessionService`), `pomodoro.ts` (`createPomodoroService`), `roomStore.ts`, `repository.ts` | room_sessions, session_participants, pomodoro_cycles |
| `discussion` | `http.ts` (knowledge feed), `socket.ts` (chat, reactions), `service.ts`, `repository.ts` | room_messages, message_reactions |
| `progress` | `http.ts`, `service.ts`, `repository.ts` | user_daily_metrics, user_topic_progress, achievements, user_achievements, activity_feed |

Types and helpers exported "from index.ts" are defined in an inner file and re-exported, so no file inside a module imports its own `index.ts`. In `rooms/socket.ts`, any `HttpError` from `closeRoom` becomes `room:close:error` with today's fixed message, also for an unknown room; other errors go to `guard`.

Import order: `identity` < `rooms` < `sessions` < `discussion` < `progress`. A module may import any module to its left, never one to its right.

### Exported by each module
Dependencies are passed in by the container. Type them narrowly, e.g. `identity: Pick<Identity, 'publicProfiles'>`. `tx?` means "use this transaction if given". Batch functions accept an empty list and drop duplicates.

**identity** — `createIdentityModule({ pool, config, ensureRedis })`
```ts
authRoutes, userRoutes: Router          // userRoutes: PUT /profile
authenticate: RequestHandler
authenticateSocket(token: string): Promise<CurrentUser | null>
publicProfiles(ids: string[], tx?: Database): Promise<Map<string, PublicProfile>>
ownProfile(userId: string): Promise<OwnProfile>   // the `user` object of GET /profile; throws 404
// from index.ts, not from the factory:
type PublicProfile = { username: string; displayName: string; avatarUrl: string | null }
defaultAvatarUrl(seed: string): string            // the dicebear URL, today written in five places
```
`authenticateSocket` keeps today's rule: it does not check `users.status`, while HTTP `authenticate` does.

**rooms** — `createRoomsModule({ pool, identity, sessions: RoomSessions, announceClosed })`
```ts
roomRoutes, userRoutes, topicRoutes: Router   // rooms: GET /, POST /, POST /:roomId/close; users: GET /last-session
registerSocket(socket: RoomSocket): void
admitMember(userId: string, roomId: string, tx: Database): Promise<RoomView>  // 404, 409, then the member upsert
touchMember(roomId: string, userId: string): Promise<void>
isActive(roomId: string): Promise<boolean>
isHost(roomId: string, userId: string): Promise<boolean>
roomTitles(ids: string[]): Promise<Map<string, string>>
topicsByIds(ids: string[]): Promise<Map<string, { name: string; category: string; slug: string }>>
countJoinedRooms(userId: string, tx?: Database): Promise<number>
// from index.ts: type RoomView (today's mapRoom result), roomClosedError(): HttpError (409)

// Ports, declared here and supplied by sessions:
type RoomSessions = {
  startSession(room: { id: string; title: string; roomType: string; hostUserId: string }, tx: Database): Promise<string>
  endSessions(roomId: string, tx: Database): Promise<void>      // ends sessions and closes attendance
  busyRoomIds(): Promise<string[]>                              // open session with at least one open attendance
  liveSessions(roomIds: string[]): Promise<Map<string, { sessionId: string; participantCount: number }>>
}
announceClosed: (roomId: string, closedByUserId: string) => void
```

**sessions** — `createSessionsModule({ pool, io, rooms, recentMessages, unlockRoomMilestone })`
```ts
roomRoutes: Router                       // POST /:roomId/join, POST /:roomId/leave
registerSocket(socket: RoomSocket): void
announceClosed(roomId: string, closedByUserId: string): void     // today's onClosed
startSession, endSessions, busyRoomIds, liveSessions             // the RoomSessions port
studyMinutesByDay(userId: string): Promise<{ date: string; minutes: number }[]>  // newest first, at most 7
totalStudyMinutes(userId: string): Promise<number>

// Ports, declared here:
recentMessages: (roomId: string, tx: Database) => Promise<JoinMessage[]>                 // supplied by discussion
unlockRoomMilestone: (userId: string, tx: Database) => Promise<UnlockedAchievement | null> // supplied by progress
```
`JoinMessage` and `UnlockedAchievement` have the fields the join response has today.

**discussion** — `createDiscussionModule({ pool, io, identity, rooms })`
```ts
roomRoutes: Router                       // GET /knowledge-feed
registerSocket(socket: RoomSocket): void
recentMessages(roomId: string, tx: Database): Promise<...>   // last 50, oldest first, names and avatars filled in
countMessages(userId: string): Promise<number>
```

**progress** — `createProgressModule({ pool, identity, rooms, sessions, discussion })`
```ts
userRoutes: Router                       // GET /profile, /metrics, /skill-tree, /feed, /achievements
unlockRoomMilestone(userId: string, tx: Database): Promise<UnlockedAchievement | null>
```

### How today's cross-table queries are replaced
| Today | New |
|---|---|
| Lobby, public rooms (order: participants, then newest; limit 12) | `busyRoomIds()` → `repo.publicRooms(busyIds)`: public active rooms that are in `busyIds` or among the 12 newest, `ORDER BY created_at DESC` → `liveSessions(ids)` → stable sort by count in JS → first 12. Any room of today's top 12 is busy or among the 12 newest. Sorting only by count in JS keeps Postgres' microsecond order. |
| Lobby, history (limit 8) | own tables in SQL, then one `liveSessions` and one `publicProfiles` for both lists |
| Last session | own tables in SQL, then `publicProfiles` and `liveSessions` for that room |
| Create room | rooms opens the transaction: insert room, member, topic, then `sessions.startSession(room, tx)`, which adds the host's attendance |
| Join | sessions opens the transaction: `rooms.admitMember(tx)` → open session (with the conflict handling from 014) → attendance → `recentMessages(tx)` → `unlockRoomMilestone(tx)`. The response overrides `participantCount: 0` and `activeSessionId` on the `RoomView`. |
| Leave | sessions closes attendance, then `rooms.touchMember`; two statements without a transaction, as today |
| Close | rooms opens the transaction: checks, archive, `sessions.endSessions(roomId, tx)`; after the commit `announceClosed` |
| Achievement milestones | the list and both queries move to progress; the count comes from `rooms.countJoinedRooms(userId, tx)`. Its errors stay non-fatal, caught inside `unlockRoomMilestone`. |
| Join messages, knowledge feed | discussion's own tables with order and limit in SQL, then `publicProfiles` and `roomTitles` |
| Activity feed, skill tree | progress' own tables, then `publicProfiles` (no profile → `null`) and `topicsByIds` |
| `GET /profile` | progress composes `identity.ownProfile`, `rooms.countJoinedRooms`, `discussion.countMessages` and its own achievements |
| Metrics | own daily rows, else `sessions.studyMinutesByDay`; plus `totalStudyMinutes`, `countJoinedRooms`, `countMessages` |

The near-identical session and attendance inserts of create and join become one repository method each.

### Order of work
One commit per step, `feat(014b): <step>`. After each step the full suite passes except `architecture.test.ts` and the socket rollback test, until the step that fixes them.
1. `platform and main`: move the plumbing; the container still builds the old services.
2. `identity`
3. `rooms and sessions` (one step, they need each other). The container feeds `recentMessages` and `unlockRoomMilestone` from what is left of the old room service.
4. `discussion`
5. `progress`: the last old folder disappears.
6. `lint`

## Decisions (Opus's call, override if wrong)
- **One spec, one worker.** About 2,600 lines move, but the design is fixed here and the commits are small. A split after `sessions` would need a temporary design for join.
- **`server.ts` stays at `src/`.** The test boot imports it and must not change. All wiring is in `main/`.
- **rooms owns create and close, sessions owns join and leave.** Create makes a room; join is about attendance. This needs the fewest ports.
- **progress serves `GET /api/users/profile`.** The page mixes identity with counts from three higher modules. progress may read all of them; identity would need three ports.
- **`tokens.ts` lives in identity, not platform.** It knows users and refresh sessions. The cookie code moves to `identity/http.ts`, so services return the refresh token instead of taking `res`.
- **`CurrentUser` lives in platform** because transport attaches it to each request and socket. It keeps its snake_case fields, which unit tests pin.
- **`io` is created first and attached last** (`io.attach(server)`), so sessions gets `io` without a late lookup. Checked with the installed Socket.IO 4: the constructor's CORS settings still apply.
- **`achievementCount` is the length of the achievements list.** The foreign key makes both numbers equal.
- **Intended difference 1:** closing by socket is now atomic. Today a failure halfway leaves an archived room with open sessions.
- **Intended difference 2:** a failed refresh sends the "clear cookie" header once. Today it is sent twice for two of the errors.
- **Kept on purpose, although wrong:** estimated focus minutes, a host who re-joins becomes `member`, private rooms in the knowledge feed, swallowed reaction errors, sockets of suspended users. Specs 015 to 019 own them.
- **The architecture test has no exceptions list.** None is needed.
- **Lint covers tests and scripts too.** In a trial with ESLint 10 on today's code, `tests/` had no finding; `src/` and `scripts/` had 13, all small.

## Scope
- May edit: `backend/src/**`, `backend/tests/**` as listed under Tests, `backend/scripts/seed.ts` and `backend/scripts/test-connection.ts` (import paths and lint fixes), the `scripts` block of `backend/package.json`
- Agreed exceptions to the area rule: `eslint.config.js` (new, root), the `scripts` block of `packages/contracts/package.json`, lint fixes in `packages/contracts/**`, one lint step in `.github/workflows/ci.yml`
- Must not touch: `package-lock.json`, dependencies, the root `package.json`, `backend/migrations/**`, `backend/tests/helpers/**`, existing files in `backend/tests/integration/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(014b)` first; tests are read-only after that commit, except the unit-test edits listed below.

**1. `backend/tests/integration/http/module-parity.test.ts`** — passes on the old code and must pass unchanged at the end:
- Lobby: make all existing rooms private with SQL, then add 14 public rooms. The oldest has 2 participants, the second oldest 1, the newest has an open session with nobody in it, another has no open session. Assert the 12 ids in exact order with `participantCount`, `activeSessionId` and `hostName`. With 9 joined rooms, history has the latest 8.
- Join: 51 messages from two users and one without a sender return the last 50, oldest first, with names and avatars.
- Knowledge feed: order by reactions, then newest; limit 10; a text without reactions is left out.
- Profile counts; skill order; an activity row without an actor has `actor_name` and `actor_avatar` `null`.
- Rollback: with a temporary trigger that rejects inserts into `session_participants`, create and join answer 500 and leave no room and no member row. With one that rejects updates, HTTP close answers 500 and the room stays `active`. Drop the triggers in `finally`.
- Query count: the server runs in the test process, so spy on `pg.Client.prototype.query`. Lobby, join, knowledge feed, activity feed and skill tree use the same number of queries for 2 rows as for 8.
- Malformed JSON answers 500 with `{ ok: false, message }`. A suspended user gets 401 over HTTP but can still connect a socket.

**2. `backend/tests/integration/socket/close-once.test.ts`**
- Closing an unknown room id emits `room:close:error` with `Only the room creator can close this room.` (passes on the old code).
- With the update trigger, a socket close leaves the room `active`, emits nothing, and logs `[socket room:close]` (red on the old code).

**3. `backend/tests/unit/architecture.test.ts`** — red on the old code. No dependencies; Node `fs` and regular expressions. `violations(files: Record<string, string>): string[]` takes paths relative to `src/` with their contents, so each rule is tested both on the real tree and on a planted example:

| Rule | Check | Planted violation |
|---|---|---|
| a | an import into another module, from anywhere in `src/`, ends in that module's `index.ts` | `rooms/service.ts` imports `../identity/repository.ts` |
| b | a module imports only modules to its left in the import order, and never `main`; no file is part of an import cycle | `rooms` imports `sessions/index.ts`; two files import each other |
| c | a table name after `FROM`, `JOIN`, `INTO`, `UPDATE` or `TABLE` appears only in the owner's `repository.ts`; `.query(` appears only in `repository.ts` files and `platform/` | `discussion/repository.ts` reads `user_profiles`; `rooms/service.ts` calls `db.query(` |
| d | in a module, every file except `http.ts`, `socket.ts`, `*.http.ts`, `*.socket.ts`, `repository.ts` and `index.ts` imports none of `express`, `socket.io`, `pg` (type imports count) | `sessions/service.ts` has `import type { Server } from 'socket.io'` |
| e | `platform/` imports neither `modules/` nor `main/` | `platform/http.ts` imports `../modules/identity/index.ts` |
| f | the entries of `src/` are exactly the four listed above | a file `services/x.ts` |

Imports include `import type`, `export ... from`, side-effect imports and `import()`. One ownership map, `table → module`, is used for rule c. A further test reads `backend/migrations/*.sql` and fails if a `CREATE TABLE` has no owner in the map, so a later spec that adds a table adds one line there.

**4. Allowed edits to the existing unit tests**, in the commit that moves the file they import:
- import paths, and the arguments of `createAuthService`, `createRoomService`, `createTopicService`, `createPomodoroService` and `createUserService` (now `createProgressService`), including the fakes passed in. Example: `total` and `durations` become fakes of the `sessions` dependency.
- `authService.test.ts`: `registerUser` and `loginUser` lose their first argument `res`.
- Every expected value and every service method name stays (`getRoomLobby`, `getUserMetrics`, ...). Keep `createTopicService({ repo: { trending } })` and the `(store, userId, data, emit)` calls of the pomodoro service working as they are.

How the worker proves it: `git diff <test-sha>..HEAD --stat -- backend/tests` lists only the seven unit files `authService`, `db`, `pomodoroEnd`, `realtimeService`, `roomService`, `topicService` and `userService`, and the full `git diff <test-sha>..HEAD -- backend/tests` is pasted in the report. The number of tests per file does not change.
- Runner setup: none.

## Lint notes
- Use typed linting: `parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }`.
- `no-unused-vars` with `argsIgnorePattern: '^_'` (Express needs the fourth error-handler argument). `no-namespace` with `allowDeclarations: true` (the Express `Request` declaration).
- Unused catch variables become `catch {`.
- `socket.join()` and `socket.leave()` get `void`, not `await`, so the order of events stays the same.
- Both `lint` scripts are `eslint .`.

## Contract changes
- none

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, keep one commit per step, move code before changing it
- Ask first (via `orca orchestration ask`): new dependencies, schema changes, edits outside scope, a port or exported function not listed here, an existing integration test that fails
- Never: fix a behaviour listed as "kept on purpose", add an exceptions list or `eslint-disable`, edit tests beyond the list above, touch the lockfile, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- An SQL error while awarding an achievement is caught, but Postgres has already aborted the transaction, so the join answers 200 and saves nothing. Default: keep it, because spec 019 moves achievements out of this transaction.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_014b`
- Test: `npm run typecheck -w backend && npm run typecheck -w @nexus/contracts && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_014b TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test -w backend` (the lint scripts exist from step 6 on)
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_014b?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/15 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`, then `curl -s http://127.0.0.1:4000/health`

## Evidence required in worker_done (one consolidated report)
- Files changed + the commit sha of each step
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), and the suite result after each step
- The unit-test proof described under Tests, and `git diff <test-sha>..HEAD --stat -- backend/tests/integration backend/tests/helpers` being empty
- `ls backend/src` and the `curl` output from `Run`
- Open issues / assumptions

## Failure semantics
Non-zero test exit, or a test changed after the test commit beyond the allowed unit-test edits, = Task failed (not a deliverable).
