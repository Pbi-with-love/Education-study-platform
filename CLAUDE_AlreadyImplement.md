# CLAUDE.md

## Project Snapshot

This repository is building an AI-powered social learning platform with:

- futuristic dark/glass UI
- realtime study rooms
- JWT auth with refresh-cookie flow
- room chat/video/voice foundation
- analytics/profile/dashboard prototypes

Current repo structure:

- `frontend/`: Vite + React UI
- `backend/`: Express + PostgreSQL + Redis + Socket.IO
- `docs/database-design.md`: detailed DB design

## What Has Been Implemented

### 1. Database and backend foundation

Completed:

- designed a detailed PostgreSQL schema in `docs/database-design.md`
- created `backend/schema.sql`
- applied schema to Supabase successfully
- added backend scripts:
  - `npm run db:test`
  - `npm run db:apply`

Important backend files:

- `backend/src/db.js`
- `backend/src/app.js`
- `backend/src/server.js`

### 2. Auth system

Implemented auth with:

- access token via JWT
- refresh token via HTTP-only cookie
- Redis storage for refresh session `jti`
- Express auth routes

Routes available:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `GET /api/auth/me`
- `POST /api/auth/logout`

Important files:

- `backend/src/routes/auth.js`
- `backend/src/lib/auth.js`
- `backend/src/middleware/authenticate.js`
- `backend/src/redis.js`

Frontend auth support:

- login/register page
- auth service layer
- fetch wrapper with auto-refresh retry
- login/logout entry from landing/topbar

Important files:

- `frontend/src/pages/Login.jsx`
- `frontend/src/services/authService.js`
- `frontend/src/lib/http.js`
- `frontend/src/App.jsx`
- `frontend/src/pages/Landing.jsx`
- `frontend/src/components/layout/Topbar.jsx`

### 3. Study room lobby + realtime room

`StudyRoom.jsx` was redesigned from a static "already in room" screen into:

- room lobby state before entering
- create room form
- room history list
- public room list
- active realtime room state after joining

Room REST API:

- `GET /api/rooms`
- `POST /api/rooms`
- `POST /api/rooms/:roomId/join`
- `POST /api/rooms/:roomId/leave`
- `POST /api/rooms/:roomId/close`
- `GET /api/users/last-session` ← NEW

Important file:

- `backend/src/routes/rooms.js`
- `backend/src/routes/users.js` ← NEW

### 4. WebSocket + WebRTC signaling

Socket.IO server supports:

- socket auth by JWT access token
- room presence
- room join/leave
- live chat
- mic/camera state sync
- WebRTC signaling for media
- room close broadcast
- screen share signaling/state foundation

Socket events currently implemented:

- `room:join` (supports `lurk: true` for silent join)
- `room:leave`
- `room:presence`
- `room:user-joined`
- `room:user-left`
- `room:closed`
- `room:close:error`
- `room:phase:set` ← NEW (host sets PROBLEM/DISCUSSION/SOLUTION)
- `room:phase:changed` ← NEW (broadcast to room)
- `chat:send`
- `chat:new`
- `participant:media`
- `participant:status` ← NEW (coding/reading/stuck)
- `participant:screen-share`
- `reaction:send` ← NEW
- `reaction:remove` ← NEW
- `reaction:new` ← NEW
- `reaction:removed` ← NEW
- `question:ask` ← NEW (anonymous questions)
- `question:new` ← NEW
- `question:upvote` ← NEW
- `question:upvoted` ← NEW
- `pomodoro:start` ← NEW (host starts shared timer)
- `pomodoro:pause` ← NEW
- `pomodoro:resume` ← NEW
- `pomodoro:cancel` ← NEW
- `pomodoro:sync` ← NEW (broadcast timer state)
- `pomodoro:ended` ← NEW
- `webrtc:offer`
- `webrtc:answer`
- `webrtc:ice-candidate`
- `screen-share:offer`
- `screen-share:answer`
- `screen-share:ice-candidate`

Important files:

- `backend/src/socket.js`
- `frontend/src/lib/socket.js`
- `frontend/src/services/roomService.js`

### 5. StudyRoom UI behavior

Current frontend room behavior:

- if not logged in: prompts login
- if logged in and not in room: lobby shown
- create room and auto-enter
- join public/history room
- local mic/camera toggle using `getUserMedia`
- live participant tiles with status badges
- live websocket chat
- leave room
- close room button visible only to host
- **Smart Rejoin**: "Continue where you left off" suggestion at top of lobby ← NEW
- **Lurk mode**: Eye checkbox on public rooms to join silently ← NEW

### 6. Room Phases (PROBLEM → DISCUSSION → SOLUTION) ← NEW

- Host can advance phase via pill buttons in room header
- Phase shown as colored indicator to all participants
- Description strip below header explains the current phase
- Chat is **locked** in PROBLEM phase (input disabled, locked banner shown)
- Phase broadcast instantly to all clients via socket

### 7. Micro-interaction System ← NEW

- Emoji reactions (👍 🤯 ❓) under each chat message
- Toggle behavior: click to add, click again to remove
- Reaction counts shown on each emoji
- Persisted to `message_reactions` DB table
- "I don't understand" quick button in chat panel

### 8. Anonymous Questions ← NEW

- In-room Questions panel (center section tab)
- Questions sorted by upvote count
- Users can post anonymously (checkbox toggle)
- Upvote/downvote toggle on each question
- Stored in-memory per room session (resets on room close)
- Questions loaded on join via `room:joined` payload

### 9. Presence Status ← NEW

- Status: `coding` / `reading` / `stuck`
- User selects their own status in the participant sidebar
- All participants' status shown with colored badges in sidebar
- VideoTile also shows status badge
- Broadcast via `participant:status` socket event

### 10. Focus Mode / Pomodoro ← NEW

- Shared Pomodoro timer synchronized for all room participants
- Timer types: focus (25m), short break (5m), long break (15m)
- Host controls: start (dropdown), pause/resume, cancel
- Timer display in room header with countdown
- Persisted to `pomodoro_cycles` DB table
- Client-side countdown (computed from `endsAt` timestamp)

### 11. AI Assistant ← NEW

- Cold start: when first user joins empty room → AI warm-up question injected after 4 seconds
- Inactivity detection: if no chat for 10 minutes → AI hint broadcast to room
- AI messages styled differently in chat (purple, "AI Assistant" label)
- Hints are predefined motivational/study nudges (no external AI API)
- AI messages stored in `room_messages` with `message_type='ai'`

### 12. Social Gamification ← NEW

- Achievement tracking in join route
- Milestones: 1st room, 5th room, 10th room, 25th room
- `achievements` + `user_achievements` tables used
- Achievement toast appears on join when a new one is earned
- `GET /api/users/achievements` endpoint available

## Key Issues Already Encountered

### Room member conflict issue

Fix applied:

- room membership logic in `backend/src/routes/rooms.js` now manually checks existing membership and performs `UPDATE` or `INSERT`

### Supabase connection string

The password contained `@`, so it had to be URL-encoded correctly.

Working format used:

- password interpreted as `AnhTai123@@`
- encoded URI in backend env

## Current State of Important Files

### Backend

- `backend/src/app.js`: mounts auth, room, and user routes
- `backend/src/server.js`: creates HTTP server and Socket.IO server
- `backend/src/socket.js`: realtime room logic with all new features
- `backend/src/routes/auth.js`: auth endpoints
- `backend/src/routes/rooms.js`: room endpoints + achievement tracking
- `backend/src/routes/users.js`: user endpoints (last-session, achievements)

### Frontend

- `frontend/src/App.jsx`: screen switching + auth bootstrap
- `frontend/src/pages/Landing.jsx`: login/logout entry points
- `frontend/src/pages/Login.jsx`: auth page
- `frontend/src/pages/StudyRoom.jsx`: lobby + active room UI (all features)
- `frontend/src/lib/http.js`: token/interceptor layer
- `frontend/src/lib/socket.js`: socket client
- `frontend/src/services/roomService.js`: API service layer

## What Still Needs To Be Done

- connect frontend screen-share UI to backend screen-share events
- test multi-user browser flow end-to-end with real Redis running
- add stronger room authorization checks at socket layer
- router-based navigation instead of screen-state switching
- profile/dashboard backed by real APIs
- real Explore page integration with live room API
- whiteboard/shared notes real persistence

## Useful Commands

### Backend

```bash
cd backend
npm install
npm run db:test
npm run db:apply
npm run start
```

### Frontend

```bash
cd frontend
npm install
npm run dev
npm run build
```

## Env Notes

Backend expects:

- `DATABASE_URL`
- `REDIS_URL`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `CORS_ORIGIN`
- `HOST`
- `PORT`

Frontend expects:

- `VITE_API_BASE_URL`

## Design Direction

Frontend styling should continue to preserve the existing system:

- dark background
- glass panels
- blue/purple gradient accents
- rounded corners
- minimal futuristic mood

Do not drastically change the visual language unless explicitly requested.
