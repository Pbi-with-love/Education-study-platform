# Conventions
Owner: Opus. Workers read only.

## Shared
- Layout: `backend/` (BE area), `frontend/` (FE area). A spec's `May edit` stays inside its area.
- Local servers bind to `127.0.0.1` (never just `localhost`, which can resolve to `::1` and hit another app). Ports: keep the existing ones (BE `PORT` default 4000, FE `vite --port=3000`); tests use an ephemeral port. Check a port first with `lsof -nP -iTCP:<port> -sTCP:LISTEN`.
- Test-first: worker commits `test(NNN): ...` (red), then `feat(NNN): ...` (green). Tests are read-only after the red commit. Refactor specs: the `test(NNN)` commit holds characterization tests that already pass on the old code (black-box: HTTP, socket events, rendered UI), and they must still pass, unchanged, after the refactor.
- Smallest diff that meets the spec; no new dependency without `orca orchestration ask`.

## BE
- TypeScript (strict), Node ESM, run with `tsx` in dev; tests with Vitest (+ `supertest`, `socket.io-client` for integration).
- Layers: routes → controllers → services → repositories (SQL only). Services get their dependencies (repositories, redis, AI client) passed in; no module-level singletons imported inside services.
- Integration tests use a real local DB and Redis: `TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test`, `TEST_REDIS_URL=redis://127.0.0.1:6379/15`. They apply `schema.sql` and clean up themselves. The Gemini client is always faked in tests.

## FE
- Stack: React 19 + TypeScript (strict) + Vite 6, Tailwind CSS 4, `motion`, `lucide-react`, `socket.io-client`. `package.json`, `vite.config.ts`, `tsconfig.json` live in `frontend/`. No router library (the app switches pages by state); do not add one.
- Tests: Vitest + Testing Library (jsdom) for units; Playwright for flows.
- UI text: follow the existing frontend.
- Playwright screenshots → `artifacts/screenshots/<spec-id>/`.
