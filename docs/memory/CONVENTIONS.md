# Conventions
Owner: Opus. Workers read only.

## Shared
- Layout: `backend/` (BE area), `frontend/` (FE area). A spec's `May edit` stays inside its area.
- Local servers bind to `127.0.0.1` (never just `localhost`, which can resolve to `::1` and hit another app). Ports: keep the existing ones (BE `PORT` default 4000, FE `vite --port=3000`); tests use an ephemeral port. Check a port first with `lsof -nP -iTCP:<port> -sTCP:LISTEN`.
- Test-first: worker commits `test(NNN): ...` (red), then `feat(NNN): ...` (green). Tests are read-only after the red commit. Refactor specs: the `test(NNN)` commit holds characterization tests that already pass on the old code (black-box: HTTP, socket events, rendered UI), and they must still pass, unchanged, after the refactor.
- Smallest diff that meets the spec. Every dependency R1 needs is installed by spec 013 into the root lockfile; any other needs `orca orchestration ask`. Specs after 013 do not touch `package-lock.json`.
- npm workspaces since spec 013: install once at the repo root (`npm install`). `packages/contracts` holds the Zod schemas and types for HTTP and socket payloads. BE specs may edit it; FE specs only import it.
- Errors sent to clients carry a stable `code` (e.g. `ROOM_FULL`) next to the human `message`. FE logic branches on `code`, never on `message`.
- Never show made-up data: no estimates, fake counts or placeholder people. Show an empty state.

## BE
- TypeScript (strict), Node ESM, run with `tsx` in dev; tests with Vitest (+ `supertest`, `socket.io-client` for integration).
- Code lives in `src/modules/<name>/` (see ARCHITECTURE) as `index.ts` plus files directly in `routes/` (`http.ts`, `socket.ts`, `*.http.ts`, `*.socket.ts`), `services/`, `repositories/`, `policies/` or `cache/` (`identity` only), no deeper folders (spec 061); skip a folder the module does not need. A module imports another module only through its `index.ts`, and never queries another module's tables. Spec 014b moves all old `src/{routes,controllers,services,repositories,socket}` code there; nothing new goes in those folders. Module boundaries and clean-code rules: ARCHITECTURE.
- Services get their dependencies passed in; no module-level singletons imported inside services. SQL only in `repositories/`.
- Schema changes are new files in `backend/migrations/` (since spec 014). Never edit a merged migration.
- Integration tests use a real local DB and Redis, one pair per worktree so parallel runs do not collide: `TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_<NNN>` (create it with `createdb`; allowed since spec 012, before that use `education_online_test`), `TEST_REDIS_URL=redis://127.0.0.1:6379/<n>` with n from 1 to 15 (use NNN mod 15 + 1). Tests build the schema and clean up themselves.
- Never sleep in tests to wait for a timer: inject the clock or the interval.

## FE
- Stack: React 19 + TypeScript (strict) + Vite 6, Tailwind CSS 4, `motion`, `lucide-react`, `socket.io-client`; since spec 020 React Router and TanStack Query, since spec 021 shadcn/ui in `src/components/ui/`. `package.json`, `vite.config.ts`, `tsconfig.json` live in `frontend/`.
- State: API data in TanStack Query; the live room in one reducer (since spec 022); page, room and filters in the URL; the rest in `useState`.
- Tests: Vitest + Testing Library (jsdom) for units; Playwright for flows.
- UI text: follow the existing frontend.
- Playwright screenshots → `artifacts/screenshots/<spec-id>/`.
