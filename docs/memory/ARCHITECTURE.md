# Architecture
Owner: Opus. `shipper` updates it at Ship.

## Stack (as of 2026-12-21, before the TS refactor)
- BE `backend/` (TypeScript since spec 001, run with `node`/`tsx`, `npm run typecheck`, vitest): Node ESM + Express 4 + Socket.IO 4, `pg` (`src/db.ts`), Redis 4 (`src/redis.ts`), Gemini via `src/ai/index.ts`. JWT access + refresh-cookie auth. Port `PORT` (default 4000) on `HOST` (default 127.0.0.1).
- DB: Postgres 17. Source of truth is `backend/schema.sql` (applied by `npm run db:apply`). `backend/prisma/schema.prisma` is NOT used by code and has drifted (3 extra models).
- FE `frontend/`: React 19 + Vite 6 + Tailwind 4 + `motion` + `lucide-react` + `socket.io-client`. No router: `App.jsx` switches pages by state. API base `VITE_API_BASE_URL` (default `http://localhost:4000`).

## BE modules
routes → controllers → services → repositories (`src/repositories/*`, all SQL) → `db`. Realtime split into `src/socket/` (transport), `realtimeService`, `pomodoroService`, `realtimeRepository`.

## FE modules
`pages/` (Landing, Login, Explore, Dashboard, Profile, StudyRoom = 1800 lines), `components/layout` (Sidebar, Topbar), `services/` (auth, room), `lib/http.js` (fetch + token refresh), `lib/socket.js`.

## Known coupling (refactor targets)
- `gemini` history kept in module state (spec 004 removes AI).
- `StudyRoom.jsx` holds socket wiring, state and all UI in one file.
