---
area: be
depends_on: []
parallel_with: [069, 070, 071, 072]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 068 — be-private-plan

## Goal
Persist one private ordered study plan per account across devices and rooms.

## Acceptance criteria
- [ ] Implement the exact 068/069 GET and PUT contract through progress.userRoutes, shared strict schemas and response types. Use additive migration 0029 with an owner FK and cascade. Keep plan data independent of metrics rebuilds.
- [ ] Prove owner isolation with two users, unauthenticated denial, no user-id override, validation bounds, completed or missing current item rejection and stable order through edit, clear and reload.
- [ ] Test concurrent first writes and later stale edits using real PostgreSQL. One winner, no partial write or lost update. Verify owner export, deletion and no plan in public reads.

## Decisions
Use the existing progress boundary and an atomic versioned write. This is the only migration approved for this wave. No changes to room goals or sharing.

## Scope
- May edit: backend/src/modules/progress/, backend/migrations/0029_study-plan.sql, packages/contracts/src/{http,index}.ts, backend/tests/integration/http/study-plan-068.test.ts and packages/contracts/tests/study-plan-068.test.ts.
- Approved test-only exception after red 9aafe20 (msg_0341af4ff63c). Add only study_plans ownership by progress in backend/tests/unit/architecture.test.ts and enable session sharing for the synthetic owner before the follow in study-plan-068.test.ts. Preserve all assertions. Verify this diff separately, then freeze the corrected baseline.
- Must not touch: sibling paths, other existing tests, lockfiles, shared configs or unrelated features.

## Tests
Commit test(068) red first in backend/tests/integration/http/study-plan-068.test.ts and packages/contracts/tests/study-plan-068.test.ts. Record the expected failures for each criterion. Freeze tests then implement, verify and commit feat(068) separately.

## Contract changes
Use R2 068/069 in CONTRACTS.md. Live integration follows both merges.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/be.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands

Use a dedicated local DB and Redis. Check 6468 is free first, then run `createdb -h 127.0.0.1 -U camlynh education_online_test_068` and `redis-server --bind 127.0.0.1 --port 6468 --save '' --appendonly no --daemonize yes --pidfile /tmp/ghostshark-068-redis.pid` once. Keep for Terra and review.
- Every shell including Terra and reviewer: `export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_068 TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_068 REDIS_URL=redis://127.0.0.1:6468/9 TEST_REDIS_URL=redis://127.0.0.1:6468/9`
- Test: `bash scripts/heavy.sh npm test -w @nexus/contracts -- --maxWorkers=2 && bash scripts/heavy.sh npm test -w backend -- tests/integration/http/study-plan-068.test.ts tests/integration/http/export.test.ts tests/integration/http/desk.test.ts tests/integration/db/migrations.test.ts tests/unit/architecture.test.ts --maxWorkers=2 && npm run typecheck -w backend && npm run lint -w backend && npm run typecheck -w @nexus/contracts && npm run lint -w @nexus/contracts`
- Run: `HOST=127.0.0.1 PORT=4168 JWT_ACCESS_SECRET=local068a JWT_REFRESH_SECRET=local068b npm start -w backend`

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
