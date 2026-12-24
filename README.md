# Education Online — AI-Powered Social Learning Platform

A futuristic, AI-augmented study platform built for Gen Z learners. Learning here is **visible**, **social**, **structured**, **emotional**, and **identity-building**.

---

## Product Vision

> A system where learning becomes a social, gamified, and AI-assisted experience — not just passive content consumption.

Key design principles driving the product:

| # | Insight | Feature |
|---|---------|---------|
| 1 | Learning is performative | Live status avatars (Coding / Reading / Stuck) |
| 2 | Micro-interactions > deep interactions | Emoji reactions, anonymous questions, solution voting |
| 3 | Fear of asking "stupid questions" | Anonymous question mode + AI rephrasing |
| 4 | Progress must be felt | AI personal recap, skill tree visualization |
| 5 | Learning fails without structure | AI-enforced room phases (Problem → Discussion → Solution) |
| 6 | Users need belonging | Persistent groups with identity, streaks, progress |
| 7 | Competition creates motivation | Group vs Group weekly battles with AI judge |
| 8 | Random rewards increase engagement | Badges, XP boosts, highlight moments |
| 9 | Flow state > content | Deep Focus Mode, shared Pomodoro, break windows |
| 10 | AI should trigger debate | AI challenges solutions, introduces opposing views |
| 11 | Joining friction kills retention | Smart rejoin — resume last room instantly |
| 12 | Safe preview before commitment | Room preview mode, silent lurk join |
| 13 | Voice fatigue is real | Speech-to-text, AI chat summarization, quick replies |
| 14 | Monetization must be trust-based | Tutor unlock, tip system, group funding |
| 15 | Knowledge decay requires reinforcement | AI quizzes, 3-day spaced recap, room reunions |
| 16 | Cold start is critical | AI warm-up quizzes, shadow replays, smart notifications |
| 17 | Debate-generated knowledge is high value | AI captures "aha moments", auto-generates flashcards |
| 18 | Tutors need demand matching | SOS bounty system, tutor matchmaking, demand heatmap |
| 19 | Learning needs tangibility | Virtual desk, achievement items, portfolio PDF, LinkedIn share |
| 20 | Learning is identity building | Skill-based profiles, achievement-based reputation |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Vite + React |
| Backend | Node.js + Express |
| Database | PostgreSQL (Supabase) |
| Realtime | Socket.IO |
| Cache / Presence | Redis |
| Auth | JWT (access token) + HTTP-only cookie (refresh token) |
| AI | Gemini 2.5 Flash (via `backend/src/lib/gemini.js`) |

---

## Repository Structure

```
education_online/
├── backend/
│   └── src/
│       ├── app.js              # Express app, route mounts
│       ├── server.js           # HTTP + Socket.IO server bootstrap
│       ├── socket.js           # All realtime room logic
│       ├── db.js               # PostgreSQL connection pool
│       ├── redis.js            # Redis client
│       ├── routes/
│       │   ├── auth.js         # Auth endpoints
│       │   ├── rooms.js        # Room endpoints + achievement tracking
│       │   └── users.js        # User endpoints
│       ├── middleware/
│       │   └── authenticate.js # JWT middleware
│       ├── lib/
│       │   ├── auth.js         # Token helpers
│       │   └── gemini.js       # Gemini AI wrapper
│   └── migrations/             # Versioned PostgreSQL migrations
├── frontend/
│   └── src/
│       ├── App.jsx             # Screen switching + auth bootstrap
│       ├── pages/
│       │   ├── Landing.jsx     # Homepage
│       │   ├── Login.jsx       # Auth page
│       │   ├── StudyRoom.jsx   # Lobby + active room (all features)
│       │   ├── Explore.jsx     # Room discovery
│       │   ├── Profile.jsx     # User identity + skills
│       │   └── Dashboard.jsx   # Analytics + AI insights
│       ├── components/
│       │   └── layout/
│       │       ├── Topbar.jsx
│       │       └── Sidebar.jsx
│       ├── services/
│       │   ├── authService.js
│       │   └── roomService.js
│       └── lib/
│           ├── http.js         # Fetch wrapper with auto-refresh retry
│           └── socket.js       # Socket.IO client
└── docs/
    └── database-design.md      # Full DB schema design doc
```

---

## Implemented Features

### Auth System
- Register / Login / Logout
- JWT access token + HTTP-only refresh cookie
- Redis-backed refresh token session (`jti`)
- Auto-refresh retry via `http.js` fetch wrapper

**Endpoints:**
```
POST /api/auth/register
POST /api/auth/login
POST /api/auth/refresh
GET  /api/auth/me
POST /api/auth/logout
```

### Study Room Lobby
- Create room form
- Public room list
- Room history list
- Smart Rejoin: "Continue where you left off" at top of lobby
- Lurk mode: Eye checkbox for silent join

**Room Endpoints:**
```
GET  /api/rooms
POST /api/rooms
POST /api/rooms/:roomId/join
POST /api/rooms/:roomId/leave
POST /api/rooms/:roomId/close
GET  /api/users/last-session
```

### Realtime Room (Socket.IO)
- JWT-authenticated socket connection
- Room presence, join/leave broadcasting
- Live chat
- Mic/camera toggle with `getUserMedia`
- WebRTC peer-to-peer signaling for video/audio
- Screen share signaling
- Room close broadcast to all participants

### Room Phases
Host can advance the room through structured phases:
- **PROBLEM** — Chat locked, problem definition phase
- **DISCUSSION** — Open brainstorming
- **SOLUTION** — Presenting and evaluating answers

Phase shown as colored indicator; phase description strip below header.

### Micro-interaction Reactions
- Emoji reactions per chat message: 👍 🤯 ❓
- Toggle: click to add, click again to remove
- Reaction counts displayed
- Persisted to `message_reactions` DB table
- "I don't understand" quick button in chat panel

### Anonymous Questions
- In-room Questions panel
- Post questions anonymously (checkbox toggle)
- Questions sorted by upvote count
- Upvote/downvote toggle
- In-memory per room session (resets on close)

### Presence Status
Users set their own status visible to all room participants:
- `coding` / `reading` / `stuck`
- Status badges in participant sidebar and video tiles

### Shared Pomodoro (Focus Mode)
- Synchronized timer for all room participants
- Types: Focus (25m), Short Break (5m), Long Break (15m)
- Host controls: start, pause, resume, cancel
- Timer display in room header with countdown
- Persisted to `pomodoro_cycles` DB table

### AI Assistant
- **Cold start**: AI warm-up question injected 4s after first user joins empty room
- **Inactivity**: AI hint broadcast after 10 minutes of chat silence
- AI messages styled distinctly (purple, "AI Assistant" label)
- Stored in `room_messages` with `message_type='ai'`
- Powered by **Gemini 2.5 Flash** for @AI mentions

### Social Gamification
- Achievement tracking on room join
- Milestones: 1st room, 5th room, 10th room, 25th room
- Achievement toast on unlock
- `GET /api/users/achievements` endpoint

---

## Socket Events Reference

| Event | Direction | Description |
|-------|-----------|-------------|
| `room:join` | client → server | Join room (supports `lurk: true`) |
| `room:leave` | client → server | Leave room |
| `room:presence` | server → client | Current participants |
| `room:user-joined` | server → client | Broadcast new member |
| `room:user-left` | server → client | Broadcast departure |
| `room:closed` | server → client | Room closed by host |
| `room:phase:set` | client → server | Host sets phase |
| `room:phase:changed` | server → client | Broadcast phase change |
| `chat:send` | client → server | Send message |
| `chat:new` | server → client | Broadcast new message |
| `participant:media` | client → server | Mic/camera state |
| `participant:status` | client → server | coding/reading/stuck |
| `participant:screen-share` | client → server | Screen share state |
| `reaction:send` / `reaction:remove` | client → server | Toggle reactions |
| `reaction:new` / `reaction:removed` | server → client | Broadcast reaction |
| `question:ask` | client → server | Post (anonymous) question |
| `question:new` | server → client | Broadcast question |
| `question:upvote` | client → server | Upvote question |
| `question:upvoted` | server → client | Broadcast upvote |
| `pomodoro:start/pause/resume/cancel` | client → server | Host timer controls |
| `pomodoro:sync` | server → client | Timer state broadcast |
| `pomodoro:ended` | server → client | Timer finished |
| `webrtc:offer/answer/ice-candidate` | both | WebRTC peer signaling |
| `screen-share:offer/answer/ice-candidate` | both | Screen share signaling |

---

## Database Schema Overview

PostgreSQL database hosted on Supabase. Full design: [`docs/database-design.md`](docs/database-design.md)

### Core Tables

| Domain | Tables |
|--------|--------|
| Identity | `users`, `user_profiles`, `auth_accounts`, `user_settings` |
| Learning Graph | `topics`, `topic_relations`, `user_topic_progress` |
| Rooms | `study_rooms`, `room_topics`, `room_members`, `room_invites` |
| Sessions | `room_sessions`, `session_participants` |
| Collaboration | `room_messages`, `message_reactions`, `shared_notes`, `whiteboards` |
| Focus | `pomodoro_cycles`, `pomodoro_participants` |
| AI | `ai_interactions`, `ai_room_summaries`, `ai_user_insights`, `ai_stuck_signals` |
| Social | `user_connections`, `direct_conversations`, `direct_messages` |
| Achievements | `achievements`, `user_achievements`, `user_contributions`, `activity_feed` |
| Notifications | `notifications` |
| Analytics | `event_logs`, `user_daily_metrics`, `user_weekly_summaries`, `room_daily_metrics` |

---

## Setup & Running

### Prerequisites
- Node.js 22.18+
- PostgreSQL (or Supabase account)
- Redis instance

Run `npm install` once at the repository root for all workspaces.

### Backend

```bash
cd backend
```

Create `backend/.env`:
```env
DATABASE_URL=your_supabase_connection_string
REDIS_URL=redis://localhost:6379
JWT_ACCESS_SECRET=your_access_secret
JWT_REFRESH_SECRET=your_refresh_secret
CORS_ORIGIN=http://localhost:5173
HOST=0.0.0.0
PORT=3000
GEMINI_API_KEY=your_gemini_api_key
```

```bash
npm run db:test     # verify DB connection
npm run db:migrate  # apply pending migrations from backend/migrations/
npm run start       # start server
```

### Frontend

```bash
cd frontend
```

Create `frontend/.env`:
```env
VITE_API_BASE_URL=http://localhost:3000
```

```bash
npm run dev         # dev server at http://localhost:5173
npm run build       # production build
```

---

## Design System

The UI follows a consistent futuristic dark aesthetic:

- **Background**: Deep dark base
- **Panels**: Frosted glass effect
- **Accents**: Blue/purple gradient highlights
- **Shape**: Rounded corners, minimal chrome
- **Mood**: Futuristic, focused, immersive

---

## What's Still To Do

- [ ] Connect screen-share UI to backend screen-share socket events
- [ ] End-to-end multi-user browser testing with live Redis
- [ ] Stronger room authorization checks at socket layer
- [ ] Migrate from screen-state switching to proper router-based navigation
- [ ] Profile and Dashboard pages backed by real APIs
- [ ] Explore page connected to live room API
- [ ] Whiteboard real-time persistence
- [ ] Group identity, group battles, leaderboards
- [ ] Tutor SOS + matchmaking system
- [ ] AI-generated flashcards from discussion capture
- [ ] Spaced repetition quiz system
- [ ] Portfolio PDF export + LinkedIn integration
