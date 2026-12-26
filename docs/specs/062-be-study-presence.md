---
area: be
depends_on: []
parallel_with: [063, 064, 065, 066]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 062 — be-study-presence

## Goal
Support optional availability and activity without breaking existing room clients.

## Acceptance criteria
- [ ] Implement the exact R2 062/063 contract in shared Zod schemas and types. Old inputs and outputs without studyPresence still work. Reject invalid availability, blank, control and oversized activity before mutation.
- [ ] Use current socket member checks and session presence machinery. Room updates apply to all tabs of this member only, broadcast authoritative live updates, and appear in subsequent snapshots. Preserve existing lurker restrictions.
- [ ] Cover two clients, another room, multi-tab join, activity replacement and clearing, legacy status-only update and rejected input without broadcast. No DB or logging of activity.

## Decisions
Use the existing session lifecycle and UI patterns. Keep changes incremental and backwards compatible. No schema migration or new dependency.


## Scope
- May edit: backend/src/modules/sessions/, backend/tests/integration/socket/study-presence-062.test.ts, packages/contracts/src/{socket,http,index}.ts and packages/contracts/tests/study-presence-062.test.ts.
- Must not touch: sibling specs, other areas, shared config, lockfiles, existing snapshots or unrelated tests.

## Tests
Commit test(062) red first covering each criterion in the two new test files in scope. Record expected failures. Preserve all tests from then on. Implement, verify and commit feat(062) separately.

## Contract changes
Use R2 062/063 in docs/memory/CONTRACTS.md.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/be.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files.

## Open questions
None blocking.

## Commands

Use a dedicated local DB and Redis. Check 6462 is free first, then run `createdb -h 127.0.0.1 -U camlynh education_online_test_062` and `redis-server --bind 127.0.0.1 --port 6462 --save '' --appendonly no --daemonize yes --pidfile /tmp/ghostshark-062-redis.pid` once. Keep for Terra and review.
- Every shell including Terra and reviewer: `export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_062 TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_062 REDIS_URL=redis://127.0.0.1:6462/9 TEST_REDIS_URL=redis://127.0.0.1:6462/9`
- Test: `bash scripts/heavy.sh npm test -w @nexus/contracts -- --maxWorkers=2 && bash scripts/heavy.sh npm test -w backend -- tests/integration/socket/study-presence-062.test.ts tests/integration/socket/presence.test.ts tests/integration/socket/presence-review.test.ts tests/integration/socket/room-joined-shape.test.ts --maxWorkers=2 && npm run typecheck -w backend && npm run lint -w backend && npm run typecheck -w @nexus/contracts && npm run lint -w @nexus/contracts`
- Run: `HOST=127.0.0.1 PORT=4162 JWT_ACCESS_SECRET=local062a JWT_REFRESH_SECRET=local062b npm start -w backend`

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
