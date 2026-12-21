# Architecture
Owner: Opus. `shipper` updates it at Ship.

## Stack (as of 2026-12-21, after specs 001, 002, 004)
- BE `backend/` (TypeScript, `npm run typecheck`, vitest): Node ESM + Express 4 + Socket.IO 4, `pg` (`src/db.ts`), Redis 4 (`src/redis.ts`). No AI, no Gemini, no Prisma (removed by spec 004). JWT access + refresh-cookie auth. Port `PORT` (default 4000) on `HOST` (default 127.0.0.1).
- DB: Postgres 17, 17 tables. Source of truth is `backend/schema.sql` (applied by `npm run db:apply`). Existing dev DBs still hold the 21 dropped tables until `npm run db:drop-unused` is run in `backend/` (user-run only).
- FE `frontend/` (TypeScript since spec 002): React 19 + Vite 6 + Tailwind 4 + `motion` + `lucide-react` + `socket.io-client`. No router: `App.tsx` switches pages by state. API base `VITE_API_BASE_URL` (default `http://localhost:4000`). FE AI/questions UI removal is spec 005 (in progress).

- FE design tokens in `frontend/src/index.css`: `--color-fg`, `--color-fg-muted`, `--color-fg-subtle`, `--color-surface`, `--color-focus` (used for the 2px focus outline). Accessibility e2e suite: `frontend/e2e/a11y.spec.ts` (8 tests). Audit: `frontend/docs/ui-audit.md`.

## BE modules
routes → controllers → services → repositories (`src/repositories/*`, all SQL) → `db`. Realtime split into `src/socket/` (transport), `realtimeService`, `pomodoroService`, `realtimeRepository`.

## FE modules
`pages/` (Landing, Login, Explore, Dashboard, Profile, StudyRoom: thin page shells), `features/<area>/` (explore, landing, profile, study-room with `components/`, `hooks/`, `types.ts`, `constants.ts`, `format.ts`), `components/layout` (Sidebar, Topbar), `services/` (auth, room), `lib/` (http with token refresh, socket), `types/`.

## Known coupling
- StudyRoom emits `room:join` before hook listeners bind (safe while the socket is disconnected before join).
