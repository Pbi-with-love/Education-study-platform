# FE ↔ BE contracts
The only place FE and BE meet. Owner: Opus via spec-writer (written in the spec's commit, before dispatch). Workers read only; a change needed → `orca orchestration ask`.

Format per endpoint:

### METHOD /path
- Request: <body / params>
- Response: <status + body>
- Errors: <status + body>
- Status: requested (by <fe|be>, spec NNN) | agreed (spec NNN) | implemented (spec NNN)

The post-merge hook lists every entry not yet `implemented` after each merge.

---

# Baseline API (spec 001, frozen for the TS refactor)
Status of every entry below: implemented (spec 001 baseline). Frozen: spec 001 must not change any path, event, field, status code or message. Only exception: `GET /api/users/metrics` stops returning 500 (bug fix in 001).
Base URL `http://127.0.0.1:4000` (FE: `VITE_API_BASE_URL`). JSON bodies. `undefined` fields are omitted from JSON. Timestamps are ISO strings.

## Shared shapes
- `AuthUser`: `{ id, email, username, displayName, avatarUrl, headline, level }`
- `Room`: `{ id, title, slug, description, roomType, difficultyLevel, visibility, status, hostUserId, hostName, topic, participantCount: number, joinedAt?, lastJoinedAt?, coverImageUrl, activeSessionId, createdAt }` (`joinedAt`/`lastJoinedAt` only present in lobby `history`)
- `Participant`: `{ socketId, userId, username, displayName, avatarUrl, headline, level, isMicOn, isCameraOn, isScreenSharing, status: 'coding'|'reading'|'stuck' }`
- `PomodoroState`: `{ roomId, cycleType: 'focus'|'short_break'|'long_break', endsAt: number(ms epoch)|null, status: 'running'|'paused', remainingMs: number|null }`
- Bearer auth (`Authorization: Bearer <accessToken>`, JWT 15 min): failures → 401 `{ ok: false, message: 'Access token is required.' | 'User not found.' | 'Invalid or expired access token.' }`
- Unhandled error → 500 `{ ok: false, message }`; a `JsonWebTokenError`/`TokenExpiredError` reaching the error handler → 401 `{ ok: false, message }`.
- Refresh cookie `refresh_token`: httpOnly, sameSite lax, path `/api/auth`, maxAge 7 days, `secure` only when `NODE_ENV=production`. Rotated on every login/register/refresh.

## HTTP

### GET /health
- Request: none (no auth)
- Response: 200 `{ ok: true, service: 'education-online-backend', timestamp }`
- Status: implemented (spec 001 baseline)

### GET /health/db
- Request: none (no auth)
- Response: 200 `{ ok: true, database, time }`
- Errors: 500
- Status: implemented (spec 001 baseline)

### POST /api/auth/register
- Request: `{ email, password, username?, displayName? }`
- Response: 201 `{ ok: true, accessToken, user: AuthUser }` + Set-Cookie `refresh_token`
- Errors: 400 `'Email and password are required.'` | `'Password must be at least 8 characters.'`; 409 `'Email is already registered.'` | `'Username is already taken.'`
- Status: implemented (spec 001 baseline)

### POST /api/auth/login
- Request: `{ email, password }`
- Response: 200 `{ ok: true, accessToken, user: AuthUser }` + Set-Cookie `refresh_token`
- Errors: 400 `'Email and password are required.'`; 401 `'Invalid credentials.'`
- Status: implemented (spec 001 baseline)

### POST /api/auth/refresh
- Request: cookie `refresh_token`
- Response: 200 `{ ok: true, accessToken, user: AuthUser }` + new cookie (old token revoked)
- Errors: 401 `'Refresh token is required.'` | `'Refresh session is no longer valid.'` | `'User not found.'` | JWT error message; cookie cleared on every failure
- Status: implemented (spec 001 baseline)

### GET /api/auth/me
- Request: Bearer
- Response: 200 `{ ok: true, user: AuthUser }`
- Status: implemented (spec 001 baseline)

### POST /api/auth/logout
- Request: cookie `refresh_token` (optional, invalid ignored)
- Response: 200 `{ ok: true, message: 'Logged out successfully.' }`, cookie cleared
- Status: implemented (spec 001 baseline)

### GET /api/rooms
- Request: Bearer
- Response: 200 `{ ok: true, publicRooms: Room[] (public+active, ≤12, by participantCount desc then createdAt desc), history: Room[] (rooms the user is a member of, ≤8, by lastJoinedAt desc) }`
- Status: implemented (spec 001 baseline)

### POST /api/rooms
- Request: Bearer; `{ title, description?, topic?, roomType? = 'focus', difficultyLevel? = 'intermediate' }`
- Response: 201 `{ ok: true, room: Room }` (`participantCount: 1`, `activeSessionId` = new session; creator is host member and session participant)
- Errors: 400 `'Room title is required.'`
- Status: implemented (spec 001 baseline)

### GET /api/rooms/knowledge-feed
- Request: Bearer
- Response: 200 `{ ok: true, feed: [{ id, body, createdAt, messageType: 'ai'|'text', roomId, roomTitle, senderName (default 'AI Assistant'), reactionCount: number }] }` (≤10; AI messages or messages with ≥1 reaction; unchanged by spec 004, `'ai'` rows are historic only)
- Status: implemented (spec 001 baseline)

### POST /api/rooms/:roomId/join
- Request: Bearer
- Response: 200 `{ ok: true, room: Room (participantCount: 0), sessionId, unlockedAchievement: { name, description, code, rarity } | null, messages: [{ id, body, messageType, createdAt, senderUserId, senderName, senderAvatarUrl }] }` (last 50, oldest first; opens a session if none is open)
- Errors: 404 `'Room not found.'`; 409 `'This room is closed.'` when the room's `status` is not `'active'` (archived or paused; no member row, session or session row is written) (spec 010)
- Status: implemented (spec 001 baseline); the 409 case: planned (spec 010)

### POST /api/rooms/:roomId/leave
- Request: Bearer; `{ sessionId }`
- Response: 200 `{ ok: true, message: 'Left room successfully.' }`
- Status: implemented (spec 001 baseline)

### POST /api/rooms/:roomId/close
- Request: Bearer (host only)
- Response: 200 `{ ok: true, roomId, message: 'Room closed successfully.' }` (room archived, open sessions ended, participants left). Spec 006: after the DB work, sockets in the room get `room:closed` (same payload as the socket `room:close` path, `closedByUserId` = caller) and are removed from the room.
- Errors: 404 `'Room not found.'`; 403 `'Only the room creator can close this room.'`
- Status: implemented (spec 006)

### GET /api/users/profile
- Request: Bearer
- Response: 200 `{ ok: true, user: { id, email, username, displayName, avatarUrl, bio, headline, level, reputationScore (numeric string, e.g. '0.00') }, stats: { roomsJoined, messagesSent, achievementCount }, achievements: [{ code, name, description, rarity, earned_at }] }`
- Errors: 404 `'User not found.'`
- Status: implemented (spec 001 baseline)

### PUT /api/users/profile
- Request: Bearer; `{ displayName?, bio?, headline?, username? }` (empty/missing fields keep the old value)
- Response: 200 `{ ok: true, user: { userId, username, displayName, bio, headline, avatarUrl, level, reputationScore } }`
- Errors: 404 `'User not found.'`; 409 `'Username is already taken.'`
- Status: implemented (spec 001 baseline)

### GET /api/users/metrics
- Request: Bearer
- Response: 200 `{ ok: true, weeklyMinutes: [{ date: 'YYYY-MM-DD', minutes }] (≤7, oldest first; from user_daily_metrics, else from session_participants), totalMinutes, focusMinutes, roomsJoined, currentStreak, messagesSent }` (spec 006: `date` is a plain `'YYYY-MM-DD'` string on both paths, no time part; `messagesSent` = the same count as `GET /api/users/profile` `stats.messagesSent`)
- Status: implemented (spec 006)

### GET /api/users/skill-tree
- Request: Bearer
- Response: 200 `{ ok: true, skills: [{ name, category, slug, proficiencyScore, confidenceScore, sessionsJoined, totalMinutes }] }`
- Status: implemented (spec 001 baseline)

### GET /api/users/feed
- Request: Bearer
- Response: 200 `{ ok: true, feed: [{ id, activity_type, entity_type, summary, metadata, created_at, actor_name, actor_avatar }] }` (≤20, snake_case rows)
- Status: implemented (spec 001 baseline)

### GET /api/users/last-session
- Request: Bearer
- Response: 200 `{ ok: true, room: { id, title, slug, description, roomType, status, lastJoinedAt, hostName, topic, activeSessionId } | null }` (only rooms with `status = 'active'`; an archived/closed room is never returned)
- Status: implemented (spec 001 baseline)

### GET /api/users/achievements
- Request: Bearer
- Response: 200 `{ ok: true, achievements: [{ code, name, description, icon_name, rarity, earned_at }] }`
- Status: implemented (spec 001 baseline)

### GET /api/topics/trending
- Request: Bearer
- Response: 200 `{ ok: true, topics: [{ id, name, category, slug, levelHint, roomCount, learnerCount }] }` (active topics, ≤12)
- Status: implemented (spec 001 baseline)

## Socket.IO (same origin/port, FE uses `transports: ['websocket']`)
Status of every event: implemented (spec 001 baseline); the spec 006 notes below are implemented (spec 006). Handlers that fail a guard (missing field, not host, not in room, invalid value) emit nothing. Spec 006: a handler that hits a DB error logs it and emits nothing; the socket stays connected.

### Handshake
- Client: `io(url, { auth: { token: accessToken } })`
- Failure → `connect_error` with message `'Access token is required.'` | `'User not found.'` | `'Socket authentication failed.'`

### Client → server
| Event | Payload | Guard | Server emits |
|---|---|---|---|
| `room:join` | `{ roomId, sessionId, mediaState?: { isMicOn, isCameraOn, isScreenSharing }, lurk? }` | roomId, sessionId; room exists with `status = 'active'` (spec 010, planned: otherwise emits nothing, also for lurkers; a DB error is logged as `[socket room:join]`) | self `room:joined`; if not lurk: others `room:user-joined`, room `room:presence` (no AI message since spec 004) |
| `room:leave` | `{ roomId }` | roomId | lurker: nothing; else others `room:presence` (if anyone left) and `room:user-left` |
| `room:phase:set` | `{ roomId, phase: 'PROBLEM'\|'DISCUSSION'\|'SOLUTION' }` | host | room `room:phase:changed` |
| `participant:status` | `{ roomId, status: 'coding'\|'reading'\|'stuck' }` | in room | room `participant:status` |
| `participant:media` | `{ roomId, isMicOn, isCameraOn }` | in room | room `participant:media` |
| `participant:screen-share` | `{ roomId, isScreenSharing }` | in room | room `participant:screen-share` |
| `chat:send` | `{ roomId, sessionId, body }` | non-empty trimmed body, DB insert ok | room `chat:new` (spec 006: emitted after the row is inserted; nothing on insert failure; no AI message since spec 004) |
| `reaction:send` | `{ roomId, messageId, reaction: '👍'\|'🤯'\|'❓'\|'🔥'\|'💯' }` | valid reaction, DB insert ok | room `reaction:new` |
| `reaction:remove` | `{ roomId, messageId, reaction }` | — | room `reaction:removed` |
| `pomodoro:start` | `{ roomId, sessionId?, cycleType?, durationMinutes? }` (defaults focus, 25) | host | room `pomodoro:sync` (running); at end room `pomodoro:ended { roomId, cycleType }` |
| `pomodoro:pause` | `{ roomId }` | host, running | room `pomodoro:sync` (paused, `endsAt: null`, `remainingMs`) |
| `pomodoro:resume` | `{ roomId }` | host, paused | room `pomodoro:sync` (running) |
| `pomodoro:cancel` | `{ roomId }` | host, a cycle exists | room `pomodoro:ended { roomId }` |
| `webrtc:offer` / `webrtc:answer` / `screen-share:offer` / `screen-share:answer` | `{ targetSocketId, roomId, description }` | — | target: same event `{ roomId, sourceSocketId, description }` |
| `webrtc:ice-candidate` / `screen-share:ice-candidate` | `{ targetSocketId, roomId, candidate }` | — | target: same event `{ roomId, sourceSocketId, candidate }` |
| `room:close` | `{ roomId }` | host | non-host: self `room:close:error { roomId, message: 'Only the room creator can close this room.' }`; host: room `room:closed`, then everyone is removed from the room (spec 006: also sets `left_at` on the room's open `session_participants`, same DB effect as `POST /api/rooms/:roomId/close`) |
| `disconnect` | — | was in a room | same as `room:leave` |

### Server → client payloads
- `room:joined`: `{ roomId, sessionId, participants: Participant[] (others, before self joined; for a lurker: all), selfSocketId, phase, pomodoroState: PomodoroState | null, isLurker }` (exactly these keys since spec 004)
- `room:user-joined`: `{ roomId, participant: Participant }`
- `room:presence`: `{ roomId, participants: Participant[] }`
- `room:user-left`: `{ roomId, socketId }`
- `room:phase:changed`: `{ roomId, phase }`
- `participant:status`: `{ roomId, socketId, userId, status }`
- `participant:media` / `participant:screen-share`: `{ roomId, participant: Participant }`
- `chat:new`: `{ id: <room_messages uuid> (spec 006; was a temp 'msg-…' id), roomId, sessionId, body, createdAt, senderUserId, senderName, senderAvatarUrl, messageType: 'text' }`
- `reaction:new`: `{ roomId, messageId, reaction, userId, username }`
- `reaction:removed`: `{ roomId, messageId, reaction, userId }`
- `pomodoro:sync`: `PomodoroState`
- `pomodoro:ended`: `{ roomId, cycleType? }`
- `room:closed`: `{ roomId, closedByUserId, message: 'The room host has closed this room.' }`
- `room:close:error`: `{ roomId, message }`

## Removed (spec 004)
Status of every item below: removed (spec 004). The server no longer registers or emits these, and the FE removes its use in spec 005. They will be redesigned later.
- Client → server events: `question:ask`, `question:upvote`, `ai:room:ask`, `ai:private:ask` (now get no response)
- Server → client events: `question:new`, `question:upvoted`, `ai:room:new` (AI warm-up, welcome, inactivity hint, debate challenge, host AI question and reply), `ai:private:new`
- Field `room:joined.questions`, and the shape `AiRoomMessage`
