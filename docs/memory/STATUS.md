# Status

Topic: Education Online

## Done
- 2026-12-21: spec 001 BE TypeScript refactor merged (939c4de). API contract unchanged; `/api/users/metrics` 500 fixed.
- 2026-12-21: spec 002 FE TypeScript refactor merged (3c0b986). Live-BE check pending for the integrate step.
- 2026-12-21: spec 004 BE remove AI and unused tables merged (351f879). BE has no AI/Prisma, 17 tables. `db:drop-unused` was removed by spec 014, so any of the 21 dropped tables still in a dev DB must now be dropped by hand.
- 2026-12-21: spec 005 FE remove AI and questions merged (reviewer PASS round 2). FE no longer references `question:*`/`ai:*` events.
- 2026-12-21: spec 006 BE bugfixes merged. Fixed: temp chat ids, socket handler try/catch, HTTP close notifies sockets, socket close sets left_at, deprecated cookie maxAge, db:seed CHECK failure, metrics fixes.
- 2026-12-21: spec 003 FE UI audit merged (reviewer PASS round 3). 36 audit rows, 32 high/medium fixed, title Nexus Learning, 44px header targets, a11y e2e suite (8 tests). Audit in `frontend/docs/ui-audit.md`.
- 2026-12-21: spec 007 FE bugfixes merged (reviewer PASS).
- 2026-12-21: spec 009 BE merged (0adfba3). `pomodoro:ended` now always emits at timer end; dead `userRepository.rooms` removed. Known limit: if `completeCycle` fails, the `pomodoro_cycles` row stays 'running' (log only).
- 2026-12-21: spec 008 FE merged (4afaaa9). Dashboard Study Velocity bars now render with height; e2e `velocity-bars.spec.ts`; 04-dashboard baseline updated. Test uses Dashboard's real day order Mon..Sun (spec said Sun..Sat).
- 2026-12-21: spec 010 BE merged (bbcc3a3). Join returns 409 and socket room:join emits nothing for non-active rooms. Risk: room:join now awaits a DB lookup, so an event sent right after it (e.g. participant:status) could be handled before the join completes.
- 2026-12-21: spec 011 FE merged (ba32016). Closed rooms hidden/disabled in lobby, sidebar logout fixed. Nit: disabled Closed button keeps hover colour.
- 2026-12-24: spec 012 CI and secrets merged (6a6626c). `.github/workflows/ci.yml` (backend, frontend, gitleaks jobs), leaked file deleted, test-store guard accepts `education_online_test_<suffix>`. CI has not run on GitHub yet, and its `npm ci` needs spec 013. USER ACTION: change the leaked database password in Supabase (it remains in git history).

- 2026-12-24: spec 013 npm workspaces and `packages/contracts` merged (30349fe). After merge: typecheck and frontend build pass; tests contracts 28, backend 81, frontend 55 (Playwright not run at ship). Run `npm install` at the repo root; per-app lockfiles are gone. Build warns that the JS chunk is over 500 kB.
- 2026-12-24: spec 014 versioned migrations and live-state guards merged (b510ade). `backend/schema.sql` and `db:apply` are replaced by `backend/migrations/` and `npm run db:migrate`; the DB now enforces one open session per room and one open attendance row per user; parallel joins both succeed. Tests not re-run at ship.
- USER ACTION: the remote database still needs the migrations. Follow `backend/migrations/README.md`: take the backup first; check the fourth preview count, because those messages are deleted for good; the backup command needs the URL to end exactly in `sslmode=no-verify`. Not tested against real Supabase.
- 2026-12-24: spec 014b backend modular monolith merged (c82e0b8). `backend/src` is now `server.ts`, `main/`, `platform/`, `modules/`; HTTP and socket behaviour unchanged except socket close is atomic and a failed refresh clears the cookie once. Lint added to CI. Tests not re-run at ship.
- 2026-12-24: spec 020 FE router and TanStack Query merged (7d8dcd1). Pages have URLs; returning to Dashboard refetches metrics. After merge: 86 unit tests, typecheck, build and 13 Playwright tests pass, baselines unchanged; not run against a live backend. Build still warns that the JS chunk is over 500 kB (616 kB).
- 2026-12-24: spec 015 socket pipeline merged (9f6bac3). Every client event is validated, room-checked, role-checked and acked; join needs an active membership, lurkers are read-only, the knowledge feed shows public rooms only. After merge: typecheck, backend and contracts lint pass; tests contracts 29, backend 130, frontend 86 (Playwright and live app not run). Limits: rate limits live in process memory (one server); "receive only" for lurkers' video is kept by the client; the feed loads all public room ids.
- 2026-12-24: spec 021 shadcn/ui components merged (fa8ef21). Dialogs, pomodoro menu, login tabs, sidebar tooltips, achievement toast and fields use `frontend/src/components/ui/`; same look. After merge: typecheck, 99 unit tests and build pass (Playwright not re-run: `frontend/` had not changed on this branch since 2da4ade; not run against a live backend). Main JS bundle 801 kB.
- 2026-12-24: spec 031 honest landing page merged (044c78d). Landing text describes only merged features, the made-up numbers, schools, photo and company are gone, and the profile skill radar is removed. After merge: typecheck and 109 frontend tests pass (build and Playwright not re-run: `frontend/` had not changed on this branch since 0887b17; not run against a live backend).
- 2026-12-24: spec 015b checked HTTP input merged (4578fb8). HTTP input is validated, every error has a `code`, failed logins are limited per IP (10 in 15 min), and losing Redis no longer hangs login or stops the server. After merge: typecheck, backend and contracts lint pass; tests contracts 41, backend 200, frontend 109 (Playwright and live app not run). Behind a proxy all users share one login counter until "trust proxy" is set (spec 029).
- 2026-12-24: spec 031b FE UI polish merged (b9dd2b6). New look "Study lamp" (warm cream on charcoal), self-hosted fonts, shared `Page` frame and `soft` button; rules in `frontend/docs/style-guide.md`. After merge: typecheck, 122 frontend tests, build and Playwright pass (31 passed, 27 skipped); not run against a live backend. Build still warns that the JS chunk is over 500 kB (787 kB). `npm run test:e2e` leaves untracked files in `artifacts/screenshots/031/`.
- 2026-12-24: spec 016 one rule for who may enter a room merged (8d1f0ff). HTTP join and `room:join` refuse banned, private and full rooms (`BANNED`, `INVITE_REQUIRED`, `ROOM_FULL`); rooms can be created private with a capacity; a re-join no longer demotes the host. After merge: typecheck and lint pass; tests contracts 42, frontend 122, backend 247 (Playwright and live app not run). Until 016b only the host and existing members can enter a private room. Until 017 a closed tab keeps its place, so do not release 016 without 017. Migration `0003_host-roles.sql` also has to run on the remote database.
- 2026-12-24: spec 016b invites, roles, kick and ban merged (b7f6dcc). Host and moderators invite to private rooms with 7-day codes, kick, ban and unban; the host sets moderators; a removed user gets `member:removed` and leaves the room at once. Backend only, no UI yet. After merge: typecheck and lint pass; tests contracts 46, frontend 122, backend 286 (Playwright and live app not run). Migration `0004_room-invites.sql` also has to run on the remote database.
- 2026-12-24: spec 031c FE room UI polish merged (02949d7). The study room, lobby and join screens use the 031b look and the new room layout (rules in the style guide). Frontend only. After merge: typecheck, lint, 124 frontend tests, build and Playwright pass (42 passed, 49 skipped); not run against a live backend. The live `playwright-cli` flows of 031c are still to do, in the integrate step after spec 022.
- 2026-12-24: spec 017 presence and snapshot merged (6feb5fd). Closed tab, network drop or crash ends attendance, one tile per user, `room:join` answers with a room snapshot, viewers use no place; 016 may now be released. No migration. After merge: typecheck and lint pass; tests contracts 47, frontend 124, backend 320 (Playwright and live app not run). Until 022 today's frontend shows your own second tab as another person; until 018 phase and timer are lost on a server restart.

## In progress
- Final integrate (spec 011 FE).

## Blockers
- Spec 002 reviewer risk: StudyRoom emits room:join before hook listeners bind (safe today because the socket is always disconnected before join; bind-before-emit if that changes).
- Spec 002 preserved quirks: temp msg- reaction ids, hidden StudyRoom mount, localhost:4000 default, darwin-only Playwright baselines.
- Known bugs still open:
  - PUT /profile cannot clear fields (by design)

## Factory
- 2026-12-13: factory roles: BE Codex Astra (decides) + Terra (tests), FE Neon (design) + Hydrogen (UI), Opus plan/spec/review, Sonnet ship/integrate. Not yet smoke-tested.
