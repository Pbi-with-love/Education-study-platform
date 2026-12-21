# Architecture
Owner: Opus. `shipper` updates it at Ship.

## Stack (as of 2026-12-21, before the TS refactor)
- BE `backend/`: Node ESM + Express 4 + Socket.IO 4, `pg` (raw SQL, pool in `src/db.js`), Redis 4 (`src/redis.js`: refresh tokens, room state), Gemini via `@google/generative-ai` (`src/lib/gemini.js`). JWT access + refresh-cookie auth (`src/lib/auth.js`, `src/middleware/authenticate.js`). Port `PORT` (default 4000) on `HOST` (default 127.0.0.1).
- DB: Postgres 17. Source of truth is `backend/schema.sql` (applied by `npm run db:apply`). `backend/prisma/schema.prisma` is NOT used by code and has drifted (3 extra models).
- FE `frontend/`: React 19 + Vite 6 + Tailwind 4 + `motion` + `lucide-react` + `socket.io-client`. No router: `App.jsx` switches pages by state. API base `VITE_API_BASE_URL` (default `http://localhost:4000`).

## BE modules
routes (`auth`, `rooms`, `users`, `topics`) → controllers → services (`authService`, `roomService`, `userService`) → `db.query`. Realtime: `src/socket.js` (838 lines: chat, reactions, AI replies, pomodoro, presence) talks to the DB directly.

## FE modules
`pages/` (Landing, Login, Explore, Dashboard, Profile, StudyRoom = 1800 lines), `components/layout` (Sidebar, Topbar), `services/` (auth, room), `lib/http.js` (fetch + token refresh), `lib/socket.js`.

## Known coupling (refactor targets)
- `socket.js` mixes transport, SQL and AI calls; services import the db singleton directly; `gemini.js` keeps per-room history in module state.
- `StudyRoom.jsx` holds socket wiring, state and all UI in one file.
