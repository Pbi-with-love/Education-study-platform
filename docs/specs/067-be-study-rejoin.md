---
area: be
depends_on: [062]
parallel_with: [063]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 067 — Protect live room presence against stale reconnects

## Goal
Fix 063 review finding msg_309260ea571d without losing single-tab reconnect recovery.

## Acceptance criteria
- [ ] A disconnects with activity, B stays and clears it. A rejoins with stale status and activity. The acknowledged snapshot, emitted snapshot, subsequent updates and observer view must not restore stale text. Test both a modern clear and a legacy status-only clear to undefined.
- [ ] Also preserve a newer non-empty activity. Read the other ready member at the final join decision after asynchronous work. Exclude the joining socket itself, lurkers, other rooms, sessions and users. Never fall back to stale payload fields on a missing live activity or studyPresence.
- [ ] Keep solo rejoin recovery, repeated same-socket join semantics, validation, and explicit participant:status updates. Verify with real local socket clients.

## Decisions
Only the server can distinguish cleared legacy presence from no other live tab. Prefer the whole live pair when available, keep cached input for solo recovery. Avoid client replay, storage and new fields.

## Scope
- May edit: backend/src/modules/sessions/routes/socket.ts and backend/tests/integration/socket/study-rejoin-067.test.ts
- Approved exception after 2d42685 only for observer synchronization in study-rejoin-067.test.ts and backend/tests/integration/socket/study-presence-062.test.ts. Await preceding valid observer delivery before disconnect or negative checks. Preserve all assertions and verify the correction separately.
- Must not touch: FE, shared types, other tests or other files.

## Tests
Commit test(067) with the new regression file first. Show failing behaviour on the base, freeze tests, then commit fix(067) and have Terra independently verify that SHA.

## Contract changes
Apply 067 in docs/memory/CONTRACTS.md. No new endpoints or payload fields.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/be.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files.

## Open questions
None blocking.

## Commands

Use a dedicated local DB and Redis. Check 6467 is free first, then run `createdb -h 127.0.0.1 -U camlynh education_online_test_067` and `redis-server --bind 127.0.0.1 --port 6467 --save '' --appendonly no --daemonize yes --pidfile /tmp/ghostshark-067-redis.pid` once. Keep for Terra and review.
- Every shell including Terra and reviewer: `export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_067 TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_067 REDIS_URL=redis://127.0.0.1:6467/9 TEST_REDIS_URL=redis://127.0.0.1:6467/9`
- Test: `bash scripts/heavy.sh npm test -w @nexus/contracts -- --maxWorkers=2 && bash scripts/heavy.sh npm test -w backend -- tests/integration/socket/study-rejoin-067.test.ts tests/integration/socket/snapshot.test.ts tests/integration/socket/study-presence-062.test.ts tests/integration/socket/presence.test.ts tests/integration/socket/presence-review.test.ts tests/integration/socket/room-joined-shape.test.ts --maxWorkers=2 && npm run typecheck -w backend && npm run lint -w backend && npm run typecheck -w @nexus/contracts && npm run lint -w @nexus/contracts`
- Run: `HOST=127.0.0.1 PORT=4167 JWT_ACCESS_SECRET=local067a JWT_REFRESH_SECRET=local067b npm start -w backend`

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
