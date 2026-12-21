# Status

Topic: Education Online

## Done
- 2026-12-21: spec 001 BE TypeScript refactor merged (939c4de). API contract unchanged; `/api/users/metrics` 500 fixed.
- 2026-12-21: spec 002 FE TypeScript refactor merged (3c0b986). Live-BE check pending for the integrate step.
- 2026-12-21: spec 004 BE remove AI and unused tables merged (351f879). BE has no AI/Prisma, 17 tables. USER ACTION: run `npm run db:drop-unused` in `backend/` to drop the 21 tables from the dev DB (agents did not run it).
- 2026-12-21: spec 005 FE remove AI and questions merged (reviewer PASS round 2). FE no longer references `question:*`/`ai:*` events.
- 2026-12-21: spec 006 BE bugfixes merged. Fixed: temp chat ids, socket handler try/catch, HTTP close notifies sockets, socket close sets left_at, deprecated cookie maxAge, db:seed CHECK failure, metrics fixes.
- 2026-12-21: spec 003 FE UI audit merged (reviewer PASS round 3). 36 audit rows, 32 high/medium fixed, title Nexus Learning, 44px header targets, a11y e2e suite (8 tests). Audit in `frontend/docs/ui-audit.md`.
- 2026-12-21: spec 007 FE bugfixes merged (reviewer PASS).

## In progress
- Next: spec 008 FE, spec 009 BE (emit `pomodoro:ended` even when timer-end DB update fails; remove dead `userRepository.rooms`), then final integrate.

## Blockers
- Spec 002 reviewer risk: StudyRoom emits room:join before hook listeners bind (safe today because the socket is always disconnected before join; bind-before-emit if that changes).
- Spec 002 preserved quirks: temp msg- reaction ids, hidden StudyRoom mount, localhost:4000 default, darwin-only Playwright baselines.
- Known bugs still open:
  - PUT /profile cannot clear fields (by design)
  - Dashboard Study Velocity bars render 0px tall (columns lack height under items-end; pre-existing); for spec 008
- Spec 006 review notes:
  - pomodoro timer-end DB failure skips `pomodoro:ended`; clients could see a timer stuck at zero (consider emitting ended anyway)
  - `userRepository.rooms` is now unused dead code

## Factory
- 2026-12-13: factory roles: BE Codex Astra (decides) + Terra (tests), FE Neon (design) + Hydrogen (UI), Opus plan/spec/review, Sonnet ship/integrate. Not yet smoke-tested.
