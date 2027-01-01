# Architecture
Owner: Opus. `shipper` updates it at Ship.

## R3 hall projections (092)

Rooms allocates tables on room creation and after attendance cleanup. Migration 0034 removes trigger-based placement and makes each room eligible for one placement across halls. Allocation uses a transaction lock and batched study times from Sessions to reclaim idle tables when active rooms are waiting. Rooms serves public hall rooms and seating. Social reads mutual follows and uses the same visibility rules as hall seating to resolve Friends locations. Tables invalidations use a shared revision and Friends invalidations are scoped to affected accounts.

Hall geometry is map version 2 (specs 095, 096): anchors `L1`-`L10` with ten drawn chairs each (`frontend/public/hall/probes.json`); migration 0035 moves `T1`-`T8` to `L1`-`L8`. Discovery hides rooms the viewer is banned from.

## R3 hall preferences (090)

Identity owns hall_preferences (0032) and returns visibility and appearance together. Authenticated hall:sync uses the existing socket pipeline even before room entry. Failed preference verification invalidates only the owner’s subscribed tabs. Room permissions remain separate.

## R3 seats and entry (091)

Migration 0033 makes open attendance (`session_participants`, owned by sessions) the seat hold: one live hold per account and per room chair, enforced in PostgreSQL, with capacity checked by trigger. Sessions also owns room_entry_attempts (owned, cancellable entry requests) and room_seat_revisions. Rooms owns hall_table_placements (map version 1, anchors 1–8). Every entry path goes through one admission transaction.

## R3 seated table scene (088D3A)

`features/hall/table/HallTableScene` loads its Three.js runtime on mount and uses the hall's existing world and avatar loaders. It reconciles visible avatars from `RoomSeating` in the same renderer. In the live room, `ActiveRoomView` lazy-loads `SeatedStage` for the 3D view. The room components own the stage rules and resolve the table anchor when a seat becomes available during the stay.

## R3 hall discovery (088D1)

`frontend/src/features/hall-integration/` has two halves: `view/` (HallStage: the 3D scene with table tags, fed by props) and `state/` (useHallData: tables, friends, preferences and preview from HallService, REST and the live connection's `syncHall`, which sends `hall:sync`). The overlay, scene and avatar editor carry the matching look changes. Explore mounts the hall as a second view, shares the public room query state and Quick study timer across both views, and sends Sit and Watch through the existing room entry flow. In 088G, clicking a placed table in the 3D scene starts a walk and opens Preview on arrival if that room still occupies the table. Reduced motion opens Preview immediately.

## R3 hall entry (088D2)

Entry from either view goes through `RoomProvider`, with one request ID per action across HTTP and socket. A stay is shown only after a matching snapshot (rules in `features/room/state/admission.ts`: connected self seat, or a lurker snapshot for Watch); a lost answer is resolved by the owned entry status read, and a pending entry can be cancelled. Entry and Rejoin start with camera and mic off. This replaces the remembered device choice of spec 028 at entry.

## R3 hall overlay (088C)

The standalone overlay in `frontend/src/features/hall-overlay/` supports discovery, friends, list and table preview. The fixture in `frontend/tests/fixtures/088C/` supplies mock state. Application wiring and live data remain pending.

## R3 avatar editor (088B)

The standalone editor in `frontend/src/features/hall-avatar/` previews the shared hall assets in 3D with a static fallback. The fixture in `frontend/tests/fixtures/088B/` exercises editing and saving. Application wiring remains with 088D.

## R3 reading hall (088A)

The standalone React scene in `frontend/src/features/hall/` loads Three.js r188 lazily and uses the Blender assets in `frontend/public/hall/`. The fixture at `frontend/tests/fixtures/088A/` uses a local layout. The application still opens the existing 2D room. Spec 088D owns integration.

## R3 room client (086)

The room media client owns joining, source state and cleanup. The LiveKit adapter isolates SDK calls. 087 connects this client to the 2D room on explicit join. Seated callers use separate LiveKit rooms for calls and screens. Watch receives only the call room. Chat, seats and timers continue independently during media outages.

## R3 media webhook (085C)

Signed LiveKit events at POST /api/media/webhook request an authoritative room check. The periodic one-second check remains enabled. Shutdown waits for queued checks, room rotations and grant cleanup before closing stores.

## R3 media publication (085B)

The backend now manages source reservations, permissions and track reconciliation. Source state comes from the media provider. The frontend adapter stays inactive through 086 until 087 replaces mesh. See spec 085 Decisions for the approved partial withdrawal exception.

## R3 media provider (084A, historical)

The isolated backend media module exposes provider types through its index. The LiveKit adapter signs restricted initial grants and maps provider management calls. There is no runtime registration yet. 084B owns room authorization, selection of opaque targets and application wiring.

## Stack (as of 2026-12-24, after spec 014)
- npm workspaces (spec 013): `packages/*`, `backend`, `frontend`; Node >= 22.18; one root `package-lock.json`, `npm install` at the root. Root `test`, `typecheck`, `build` run in every workspace.
- `packages/contracts` (`@nexus/contracts`): the one source of HTTP and socket shapes (Zod schemas in `src/http.ts`, `src/socket.ts`), loaded from TypeScript source with no build step. FE imports types only; BE parses every client socket event with them (spec 015); HTTP bodies and `:roomId`/`sessionId` params too (spec 015b). `src/errors.ts` has `ErrorCode` and `AckResult`.
- BE `backend/` (TypeScript, `npm run typecheck`, vitest): Node ESM + Express 4 + Socket.IO 4, `pg` (`src/platform/db.ts`), Redis 4 (`src/platform/redis.ts`). No AI, no Gemini, no Prisma (removed by spec 004). JWT access + refresh-cookie auth. Port `PORT` (default 4000) on `HOST` (default 127.0.0.1).
- DB: Postgres 17, migrations up to `0028`. Source of truth is `backend/migrations/` (SQL files run by node-pg-migrate, `npm run db:migrate`; forward only). Unique partial indexes allow one open session per room and one open attendance row per user in a session.
- FE `frontend/` (TypeScript since spec 002): React 19 + Vite 6 + Tailwind 4 + `motion` + `lucide-react` + `socket.io-client`. Routing by `react-router`, server data through TanStack Query (spec 020). API base `VITE_API_BASE_URL` (default `http://localhost:4000`). The FE AI UI is removed (spec 005).

- FE looks (spec 031b): `frontend/docs/style-guide.md` is the source for colour, type, spacing, motion and shared components; new screens follow it. Tokens live in `frontend/src/index.css` (surface steps, `line`/`control`, `fg`, `primary`, `accent`, state hues; `--color-focus` is the 2px focus outline). Fonts are self-hosted in `src/assets/fonts/`. Pages use `components/layout/Page.tsx` (`Page`, `PageHeader`). `Button` has a `soft` variant (`primary-tint` with `primary` text) for secondary actions, one `default` button per screen. Guarded by `tests/ui/theme.test.ts` and `style-rules.test.ts`. Accessibility e2e suite: `frontend/e2e/a11y.spec.ts`. Audit: `frontend/docs/ui-audit.md`.
- CI (spec 012): `.github/workflows/ci.yml` runs backend (Postgres 17 + Redis 7), frontend and a gitleaks working-tree scan on PRs and pushes to `main`. It uses the root `npm ci`.

## BE modules
Modular monolith since spec 014b. `backend/src` holds only:
- `server.ts` (entry: calls `startServer`, starts the ticker, stops on `SIGTERM`/`SIGINT`) and `main/` (`start.ts` `startServer(config)` builds the container, listens and returns `{ ticker, stop }`; `container.ts` builds and connects modules, ports and ticker jobs; `app.ts` mounts routers).
- `platform/`: config, db (`transactional`), redis, HTTP errors and error handler, socket server and guard, `CurrentUser`, `ticker.ts` (named interval jobs, no overlap; spec 017). Knows no module.
- `modules/{identity,groups,rooms,sessions,discussion,progress,admin,notifications,social}`: `routes/` → `services/` → `repositories/` (the only SQL), with pure rules in `policies/` and Redis/memory stores in `cache/` (`identity` only); the only door is `index.ts`. Every other module file lies directly in one of those five folders (spec 061). Enforced by `tests/unit/architecture.test.ts`; `npm run lint` (root `eslint.config.js`) runs in CI for backend and contracts.

## Groups, admin and sharing (specs 032, 033, 049, 052, 055, 055b)
- `modules/groups` (032): study groups (owner, moderators, members, invitations, invite link), routes under `/api/groups`; a change sends `group:changed` to members' sockets. `rooms`, `sessions` and `progress` add their own `/api/groups` routers.
- Group room (033): a room can belong to a group; `rooms` keeps it in step through the `room` port of `groups`, and members need no invite. A removed member's sockets get `member:removed` `left_group`.
- `modules/admin` (055): system roles are `user` and `admin`; routes under `/api/admin`, every change is written to `admin_actions`. First admin: `npm run admin:grant -w backend -- <email>`.
- Suspension (055b): `identity` refuses a suspended account on HTTP and socket handshake, and its sockets are cut.
- Room pass (055b): an admin enters a room silently with a time-limited pass; a pass viewer is read only.
- Group chat (034): `discussion/services/groupChat.ts`, routes under `/api/groups`; messages, mentions (rooms too, `message_mentions`) and reports of a group (`reports.group_id`). Members get `group:message` and `group:message:deleted` on every socket, sent after the commit; a failure there is logged, not answered.
- Weekly goal and challenge (049): `groups/services/challenges.ts`; `progress` keeps the group focus minutes (`group_focus`), passed in as the `groupFocus` port.
- Share links (052): `progress/services/shares.ts`; `/api/users/shares` to manage, `GET /api/shares/:code` without an account (nothing else is mounted on that path).

## Notifications and notes (specs 035, 036)
- `modules/notifications` (035): stored notifications and per-type settings under `/api/notifications`. It is fed only by domain events (`message.mentioned`, `question.answered`, `answer.accepted`, `session.started`, `group.invited`, `note.public_asked`), run by the `events` ticker job next to `progress`'s handlers (`mergeHandlers` in `main/container.ts`). Access is checked again when the notification is made. `notification:new` and `notification:read` go to the user's own sockets.
- Notes (036): `discussion/services/notes.ts`, table `notes`, routes under `/api/notes` and `/api/groups`. A note points to a message and is public only with its author's consent; asking records `note.public_asked`.

## Follows, buddies, ranking and question board (specs 042, 043, 044, 050)
- `modules/social`, routes under `/api/social`: follows, per-kind sharing and the study feed (042, computed on read), study buddies (043, `services/buddies.ts`), ranking among mutual follows (050, `services/ranking.ts`). Off until its owner switches it on. Other modules' reads come in as ports from `main/container.ts`.
- Question board (044): `discussion/services/board.ts`, routes under `/api/board`; reports on it have no room or group and only admins read them. `board.answered` makes a notification. A suspended author keeps the name on the board.

## Posts (spec 045)
- `discussion/services/posts.ts`, routes under `/api/posts`: a post holds only its author's text; quotes are notes (`notes.post_id`) and show only while their contributor agrees. Reports on posts have no room or group, only admins read them.
- A transaction uses its own connection only (a second pool connection inside it can hang the server); the pool has a timeout.

## Following, board and login in the frontend (specs 046, 047, 057)
- `/people`, `/people/:userId` (`features/social/`); `/board`, `/board/mine`, `/board/:id` (`features/board/`, Sidebar entry "Community").
- `features/auth/`: brand mark, password field with show/hide and the decorative study room of `/login` and `/register`.

## Posts, share links, challenge and ranking in the frontend (specs 048, 053, 054)
- `/posts`, `/posts/new`, `/posts/:id`, `/posts/:id/edit` (`features/posts/`; the feed's post card is `PostTeaser`).
- `features/share-links/`: the owner's links on Profile; `/share/:code` is the public page (`pages/SharedAchievements.tsx`, matched in `App.tsx`).
- Desk in `features/profile/`; week goal and challenge in `features/groups/`; ranking in `features/social/`.

## Study desk (spec 051)
- `progress/policies/desk.ts`, `GET`/`PUT /api/users/desk`: six places, badge items and surprise items (drawn after a completed focus timer), off the social profile until shown.

## Groups, notifications, notes and admin in the frontend (specs 038-041, 056)
- Pages `/groups`, `/groups/:id` (tabs "Chat", "Notes", and "About" below 1024 px), `/notes`, `/admin`, `/admin/people`, `/admin/rooms`, `/admin/log` (lazy, `app/AdminPages.tsx`).
- `features/chat/` is what room, group and notes share (menus, report dialog, history, scroll, mentions). The room wraps `ContentMenu` to hide "Report" in an admin's logged visit.
- `features/notifications/` (bell, panel, toasts, per-type switches), `features/notes/`, `features/groups/`, `features/admin/`, `features/suspension/` (suspended screen).
- `lib/http.ts`: a refresh that answers with another user ends the session; the request is not repeated.

## Socket pipeline (spec 015)
- `platform/pipeline.ts` is the only `socket.on` for client events: per-socket cap (500 per 10 s) → Zod parse → `payload.roomId` equals `socket.data.roomId` (except `room:join`) → role check (passed in by `main/container.ts`) → optional limit → handler → ack. `AppError` acks its `code`, anything else `INTERNAL`.
- Events of one socket, and its `disconnect`, run in order through one queue. Handlers take room, session and user from `socket.data`, never `sessionId` from the payload.
- Each module's `routes/socket.ts` declares the access level (`viewer`, `member`, `host`, `controller`) when it registers an event; the rules are pure functions in `policies/policy.ts`. For `controller` events, `main/container.ts` asks `sessions` who controls the room. Sliding-window limits (`platform/limiter.ts`) live in process memory.

## Presence and attendance (spec 017)
- One ticker job, `attendance`, every 10 s: stamps `last_seen_at` for users with a visible socket, then closes stays not seen for 30 s. In `sessions`, `closeStays` is the only code that sets `left_at` and `endSession` the only code that sets `ended_at`.
- One tile per user: `modules/sessions/policies/tiles.ts` (pure) merges visible sockets and open seen stays; lurkers only count as viewers. People's live state is in `socket.data`.

## Timer, phase and control (spec 018)
- Phase is `room_sessions.phase`; the timer is `pomodoro_cycles` (`ends_at` / `remaining_ms`, at most one live cycle per room) with `pomodoro_segments` (one row per stretch it ran). Time is the database's `clock_timestamp()`.
- Ticker job `timer`, every 1 s, completes due cycles; `completeDueCycles` is the only code that sets `completed` (the ticker for all rooms, `endSession` for one).
- Who controls a room is one pure function, `controllerOf` in `modules/sessions/policies/policy.ts`, computed per command and never stored. It is in the snapshot and in `room:controller`, which the `attendance` job also sends every 10 s.

## Events and progress (spec 019)
- `platform/events.ts` alone names `domain_events`: `recordEvents(tx, …)` writes in the caller's transaction, `processEvents` handles waiting rows one transaction each, giving up after 5 attempts. Ticker job `events`, every 1 s.
- `sessions` records `session.joined`, `session.left`, `session.ended`, `focus.completed`; `identity` records `user.timezone_changed`; `progress` handles `session.joined`, `session.left`, `focus.completed` and `user.timezone_changed` (recomputes all days); one refresh there also fills topic progress, achievements and the activity feed, and records `achievement.unlocked`, whose handler sends `achievement:unlocked` to the user's sockets (spec 019b).
- `progress` recomputes a user's `user_daily_metrics` from stays and pomodoro segments (`sessions.studyDays`); nothing is estimated. `npm run progress:rebuild -w backend` recomputes everyone.

## Goals and summary (spec 023)
- `sessions/services/goals.ts`: `goal:set` replaces the sender's list (1-3), `goal:toggle` sets a tick; each command first locks the open session, so goals are frozen once it ends. The first tick records `goal.completed`. A session that ends while the room stays open sends `session:ended`.
- `sessions/services/summary.ts`: `GET /api/sessions/:sessionId/summary` (router `sessionRoutes`, mounted at `/api/sessions`), only for someone who attended, computed on read and writing nothing. Feed rows carry `entity_id`, the session id for `session_studied`.

## Questions and the snapshot (spec 024)
- `discussion/services/questions.ts` holds questions, votes and accepted answers; an answer is a chat message with `question_id`. The query for sending never returns the author of an anonymous question; only `reportedContent`, for storing a report, reads it for someone else. `sessions` gets `roomQuestions` and `questionCounts` as ports.
- The `room:join` snapshot is read at most 3 times, again while goal, question, deletion or session-end events went to the socket during the read. Only the events of the last read are replayed after it, the latest per key.

## Passwords and login limit (spec 024b)
- `identity/services/passwords.ts` hashes and compares in one worker thread (`passwordWorker.ts`): 32 places, of which registrations hold at most 16; when full, 429 `RATE_LIMITED`.
- `identity/cache/loginLimit.ts` counts login attempts per IP in process memory and in Redis (10 failed in 15 min); the stricter count wins, so it also holds while Redis is down.
- The Redis deadline and handshake timers (`platform/redis.ts`) count 10 turns of 100 ms, so a blocked event loop costs one turn.

## Rhythm, Explore and silent entry (spec 025)
- `sessions` exports `liveRooms()` (`roomId` to session, online count of distinct visible users, state). `rooms` passes it into one list query that filters, sorts and pages in Postgres, so `rooms` names no session table. `participantCount` in lists is people online.
- One entry policy, `canEnter`, takes `silent`, which skips only `ROOM_FULL`. A silent join or `lurk: true` needs no member row and writes none; a viewer of a private room sends the invite code again on every reconnect. History reading uses the same rule.
- Chat is locked only in `PROBLEM` outside a break (`canChat`, fed by `sessions.rhythm`). Phases include `SUMMARY`.
- Chill rooms (`room_type = 'chill'`) have no phase; only `rooms` knows (`isChill`), and the stored phase stays `PROBLEM` and is sent as `null`.

## Onboarding, deleting and reports (spec 026)
- `identity/services/onboarding.ts`: answers are on `user_profiles` (`topic_ids`, `study_level`, `study_goal`); done is `users.onboarding_stage = 'completed'`. `rooms` supplies the active topics; `GET /api/rooms?sort=for_you` asks `identity` for the user's topic ids.
- Time zone: onboarding, register, login and refresh take `timeZone`, stored only if both `Intl` and Postgres know it. Study days and streak are days in that zone (UTC until set).
- `message:delete` and `question:delete` (author, host or moderator) only set `deleted_at`; the text stays stored. Both are replayed after a join snapshot.
- `rooms/services/reports.ts`: `POST /api/reports` copies the text (port `reportedContent`, supplied by `discussion`); host and moderators list them. No answer names the reporter, an anonymous author, or a report about the reader. 10 per user per 10 minutes, in process memory. A live viewer of an open room may report too.

## Export, deletion and logs (spec 026b)
- `identity/services/account.ts` owns `GET /api/users/me/export` (one `REPEATABLE READ` transaction) and `DELETE /api/users/me`; the other modules' `exporters` and `releasers` are passed in by `main/container.ts`.
- Deleting really deletes the user row, in one transaction. Messages, questions and reports about them stay without an author; hosted rooms are passed on or closed.
- `platform/logger.ts` (pino): one JSON line per HTTP request (route pattern, `X-Request-Id`) and socket event, without private content; `question:*` events and chat answers name no user or socket. `LOG_LEVEL`, default `info`.
- `platform/config.ts` always loads `.env`; variables already set win.

## FE modules
`pages/` (Landing, Login, Explore, Dashboard, Profile, StudyRoom, SessionSummary, Onboarding, Settings: thin page shells), `features/<area>/` (explore, landing, live, onboarding, profile, progress, room, see below, session-summary and settings), `app/` (spec 020: `providers`, `router`, `session`, and `layout`, the app shell), `components/layout` (Sidebar, Topbar), `services/` (API calls; query keys and options in `queries.ts`), `lib/` (http with token refresh, socket, `queryClient`), `types/` (UI-only types; wire types come from `@nexus/contracts`).

`components/ui/` (spec 021): shadcn/ui components on Radix, for dialogs, menu, tabs, tooltip, toast (sonner) and form controls; `cn` in `lib/utils.ts`, theme variables in `index.css` map to the existing colours, no `dark:` classes.

## FE URLs, shell and server data (spec 020)
- URLs: `/`, `/login`, `/register`, `/explore`, `/dashboard`, `/profile`, `/onboarding`, `/settings`, `/sessions/:sessionId/summary`, `/rooms`, `/rooms/:slug` (an old id link is replaced by the slug); anything else is a 404 page. A logged-out visit to a protected URL returns there after login.
- StudyRoom is mounted by the app shell for the whole login and hidden outside `/rooms*`, because its `<video>` elements also play the sound.
- Server data is read with TanStack Query: refetch on mount and focus, no retry; Explore also polls every 5 s.

## FE live room (spec 022)
- `features/room/` is imported only through its `index.ts` (tests may import its files): `state/` (pure `roomReducer`, plain-TypeScript `roomConnection`, `RoomProvider` with `useRoom()`, `messages`, `rhythm`, `entry`, `useFocusMode`, `chatRecovery`), `media/` (`useLocalMedia`, `useWebRtc`), `components/`, `hooks/useLobby`.
- `RoomProvider` sits in `app/layout.tsx` above the routed pages, so room state survives a page change; `pages/StudyRoom.tsx` picks the view and loads the preview.
- Reconnect, run by us (Socket.IO's own is off): `refreshSession()`, connect, `room:join`, then the snapshot from its ack replaces the state and queued events apply on top; a failed attempt repeats after 1 s or on `online`. A 401 or 403 from refresh, or a refused join, ends the stay; peer connections are rebuilt after every snapshot.

## Preview, Explore and the room's rhythm (spec 028)
- `/rooms/:slug` outside that room is the preview (`components/RoomPreview.tsx`). Every entry except Rejoin goes through it; "Watch silently" enters as a viewer.
- Explore's filters and page live in the URL (`features/explore/filters.ts`); the server filters.
- Camera and mic are off the first time (`lib/preferences.ts` remembers the choice) and are asked for only after entry.
- One peer connection per socket, with one audio and one video transceiver set at creation; tracks go in and out with `replaceTrack`. A peer closes when its user is away or gone, or its own connection ends.
- Only a person's newest tab plays sound and sends mic and camera.
- Focus Mode (fold, mute once, hold toasts) is in `state/useFocusMode.ts`, the rules in `state/rhythm.ts`; it sends nothing of its own besides the mic change.
- `VIEWERS_SEE_VIDEO` (`features/room/constants.ts`, `true`) decides whether viewers get video or sound only; the client alone keeps it.

## Pending chat and achievements (spec 022b)
- Sent messages that are not confirmed yet are an outbox in `roomReducer` (`sending` or `failed`), one `clientMessageId` each; the ack or `chat:new` with that id removes the entry.
- After a return, `sending` entries are sent again with the same id. One whose body matches a new own message in the snapshot is only hidden until its ack. A `failed` one waits for Retry.
- Older chat messages come from the message pages (spec 027b): `state/history.ts` merges them without sorting; `hooks/useChatScroll.ts` holds the reading position.
- If the 50 messages of a return snapshot do not reach what was held, up to 5 pages are read back towards it. A gap that stays is marked as missed messages, with older pages still loadable.
- Goals and questions are part of the room state (spec 027): every snapshot replaces them. After leaving, `/sessions/:sessionId/summary` shows `features/session-summary/`, entered through its `index.ts`.

## Live connection (spec 037)
- `features/live/`: a second socket per tab, open while someone is logged in, on every page. It sends nothing and joins no room; the room connection is separate and unchanged.
- It reconnects by itself (at once, then 1, 2, 5, 10 s, and on `online`), refreshing the token when the server refused or closed it. `useLiveEvent` and `useLiveReconnect` are how features listen.
- `useNotice` toasts are held during Focus Mode. `achievement:unlocked` shows `AchievementToast` on any page, once per `code` per logged-in user.

## Room access and invites in the frontend (spec 029)
- The create form sets type, visibility and size. Invite links are `/rooms/:slug?invite=<code>`; the login redirect keeps the query.
- Host and moderators: `components/access/` (invite codes) and `components/moderation/` (member and content menus, reports, ban list), through `hooks/useRoomAccess.ts` and `services/moderationService.ts`.
- Error texts are chosen by `code` in `lib/errors.ts`.

## Progress, onboarding, settings and deletion (spec 030)
- Dashboard and profile show only loaded numbers (`features/progress/`).
- A new registration goes to `/onboarding` first, except when it came from a room link.
- `/settings`: data export and account deletion. `deleteAccount` refreshes first, stops if the cookie now belongs to another user, and never retries after a refresh.

## FE boundaries (spec 022b)
Checked by `frontend/tests/unit/architecture.test.ts`; no import cycles. Another feature is entered only through its `index.ts`. `npm run lint -w frontend` runs in CI. `npm run typecheck -w frontend` also covers `tests/` and `e2e/` (`tsconfig.tests.json`, spec 027).

| Rule | A file in | may import from `src/` only |
|---|---|---|
| a | `lib/`, `types/` | `lib/`, `types/` |
| b | `services/` | `services/`, `lib/`, `types/` |
| c | `components/ui/` | `components/ui/`, `lib/` |
| d | `components/layout/` | `components/`, `lib/`, `types/` |
| e | `features/<x>/` | its own files, another feature's `index.ts`, `components/ui/`, `services/`, `lib/`, `types/` |
| f | `pages/` | features' `index.ts`, `components/`, `services/`, `lib/`, `types/` |
| g | `app/`, `App.tsx`, `main.tsx` | anything, features only through `index.ts` |
| h | a `.tsx` in `components/` or `features/` outside `state/` | also not `services/`, `lib/http`, `lib/socket`, `@tanstack/react-query` |

## Target architecture for R1 (agreed with the user 2026-12-24; overrides docs/refactor-plan.md)
One Express + Socket.IO process, Postgres as the truth, Redis only for refresh tokens and login limits. **No BullMQ, no Redis presence, no Redis socket adapter, no separate worker process in R1.** Second server and worker process come when R2 or load needs them; nothing below may keep truth in RAM, so that step stays small.

### Modules (`backend/src/modules/`)
| Module | Owns | Tables |
|---|---|---|
| `identity` | auth, profile, settings, onboarding | users, user_profiles, user_settings |
| `rooms` | rooms, members, roles, invites, bans, reports, topics, entry policy | study_rooms, room_members, room_topics, topics, room_invites, reports |
| `sessions` | session, attendance, presence, phase, pomodoro, goals, summary | room_sessions, session_participants, pomodoro_cycles, pomodoro_segments, session_goals |
| `discussion` | chat, reactions, questions, notes, board, posts, knowledge feed | room_messages, message_reactions, questions, question_votes, notes, board_questions, board_answers, posts, post_marks |
| `progress` | daily metrics, streak, achievements, skill tree, activity feed, group weeks and focus, share links | user_daily_metrics, user_topic_progress, achievements, user_achievements, activity_feed, group_weeks, group_focus, share_links |
| `groups` | study groups, members, invitations, weekly goal, challenges | study_groups, group_members, group_invitations, group_challenges |
| `admin` | admin commands and their log | admin_actions |
| `notifications` | stored notifications; the per-type settings stay in `user_settings` (`identity`) | notifications |
| `social` | follows, activity sharing, study buddies, friends ranking | user_follows, activity_sharing, buddy_lists, buddy_suggestions, friend_ranking |

Order: identity < groups < rooms < sessions < discussion < progress < admin < notifications < social; only `main` imports `progress`, `notifications` or `social`. Notes (036), the question board (044) and posts (045) live in `discussion`.

Allowed imports: only from a later module in that order to an earlier one. `progress` is driven by events and may call read functions exported by the others; nobody imports `progress` except `main`. Shared plumbing (db, redis, http errors, socket pipeline, ticker, logger, events table) is `src/platform/`.

### Module boundaries (modular monolith; user priority 2026-12-24)
One deployable, modules that could be split later. Checked by `backend/tests/unit/architecture.test.ts` (spec 014b), so a violation fails CI:
- **One door:** a module is imported only through its `index.ts`. It exports a small set of functions and types, never its repository or row types.
- **One direction:** only the allowed imports above. No cycles. When a lower module needs something from a higher one, it declares the function it needs as a parameter (a port) and `main/container.ts` passes it in. Example: `rooms` needs live participant counts, `sessions` supplies them.
- **One owner per table:** only the owning module's `repositories/` names a table, for reads and writes. Data from another module comes from its exported read functions, in batches (`publicProfiles(ids)`), never one call per row.
- **Side effects by event:** a module that only reacts (progress, feed, notifications) listens to `domain_events`; the source module does not know it exists.
- **Layers inside a module:** `routes/` translate and call the service; `services/` hold the rules and know nothing about Express, Socket.IO or SQL; `policies/` are pure functions (who may do what); `repositories/` are SQL only; `cache/` is `identity`'s token and login-limit stores.
- A transaction that spans modules is started by the service that owns the use case, and the open transaction is passed to the other module's exported function.
- `platform/` knows no module. `main/` is the only place that builds and connects modules.

### Clean code
Small functions named after what they do; one reason to change per file; no duplicated rule (one policy function, called by HTTP and socket); no dead code, no commented-out code, no `any`; errors are thrown as typed `HttpError`/`AppError` with a `code`, not swallowed. No abstraction with a single user, except the module door and ports above.

Loose coupling (user rule, 2026-12-29): the "Loose coupling" rule in `docs/agents/_shared.md` is part of this section, so the reviewer checks it too. FAIL when new logic breaks it; code from before the rule goes under "Later".

### Rules
1. **Socket commands go through one pipeline:** Zod parse → the socket is in that room → role check → rate limit → service → ack `{ ok: true, data }` or `{ ok: false, code, message }`. Room and session come from `socket.data` (set by `room:join`), never trusted from the payload. Signalling events check that both sockets are in the same room.
2. **HTTP and socket call the same service function.** Closing a room exists once.
3. **Presence = live sockets + open attendance.** Who is connected is read from Socket.IO (`socket.data`, grouped by `userId`). Attendance is a `session_participants` row with `left_at IS NULL`; every 10 s the server sets `last_seen_at` for its connected users; a sweeper closes rows not seen for 30 s with `left_at = last_seen_at`. That one path covers a closed tab, a network drop and a server crash. An explicit leave closes the row at once if the user has no other socket in the room. When the last row closes, the session ends.
4. **The timer lives in Postgres.** `pomodoro_cycles.ends_at` / `remaining_ms`; a 1 s ticker completes due cycles with one atomic `UPDATE ... WHERE sync_status='running' AND ends_at <= clock_timestamp() RETURNING`. Clients count down from `ends_at` corrected by the server time offset.
5. **Focus minutes are measured:** overlap of a user's attendance with `pomodoro_segments` (one row per stretch the focus timer really ran; pause closes it, resume opens a new one). A cancelled cycle still counts the minutes that ran. A streak day needs at least one completed focus cycle, in the user's time zone. Never estimate.
6. **Domain events:** the service writes the row in `domain_events` in the same transaction as the data. The ticker picks `processed_at IS NULL` rows with `FOR UPDATE SKIP LOCKED`. Handlers must be safe to repeat: recompute the user's day from the source tables and upsert, or `ON CONFLICT DO NOTHING`. No `event_consumptions` table.
7. **Reconnect = snapshot.** `room:join` answers with `room:snapshot`: participants, phase, timer, goals, questions, last 50 messages, server time. The client merges messages by id and loads older pages over HTTP. There is no `lastMessageId` (ids are random UUIDs and cannot be ordered). Join the Socket.IO room before reading the snapshot, so no event falls between.
8. **Who controls the room** is computed when a command arrives, not stored: the host if present (or away for less than 2 minutes), else a present moderator, else the member who has been present longest.
9. **Leaving the page is not leaving the room:** opening the dashboard keeps the user in the room, as today.
10. **Private rooms never leak:** the knowledge feed and lobby only read public rooms; the preview shows a private room only to someone who may watch it.
11. **Watch presence (083).** Rooms persist preview settings and revisions. Sessions serialize admission by account and count ready Watch tabs once per account. Only the current host receives the named list. On departure, include a ready tab already removed from Socket.IO when comparing counts and replay the current host list even when empty. Watch creates no attendance.
