---
area: be
depends_on: ["089"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md]
---

# Spec 090 — Save appearance and table visibility

## Goal
Keep avatar and table consent independent while making every confirmed read consistent across tabs.

## Acceptance criteria
- [ ] Persist owner settings with separate revisions and atomic account writes. Migrate absent preferences as unset, effective private. Include export and deletion. Validate canonical catalog and reject unknown fields, stale writes and unsupported versions.
- [ ] Test both write orders and both delivery orders at revisions 11 and 12, concurrent same-field conflict, no-op, rollback, disconnect and two accounts. GET and both PUTs return the complete committed snapshot. Never stamp old data with newer revisions.
- [ ] Implement subscription replacement, empty unsubscribe, authenticated registration before ack, per-account scope isolation, process epoch reset and 30 s maximum freshness. Publish owner preference changes after commit only. Provide module ports for later table, friend and seating invalidation. Do not expose public names yet.

- [ ] Register hall:sync through the existing authenticated pipeline using the standalone hallSyncSchema from 089. Test before joining and while seated. Preserve queue ordering, validation, revocation checks and rate limits. Require no roomId for this account event. Regression-test that all existing room events still enforce their original room and role checks.

- [ ] Both PUTs invalidate the affected account preferences on failed account or current-state verification. Verify revision advance, isolation and fresh sync. A failed commit after successful verification remains silent. Preserve existing frozen tests.

## Decisions
Apply the reviewed R3 step 3 contract at 20644079 and plan v2. Keep one backend, the authenticated socket pipeline and existing module ownership. No new cache or gateway.

## Scope
- May edit: backend/migrations/0032_hall_preferences.sql, backend/src/modules/{identity,social}/, backend/src/main/, backend/src/platform/pipeline.ts, backend/tests/integration/090.test.ts (frozen), backend/tests/integration/090-put-outage.test.ts, backend/tests/unit/architecture.test.ts (only register hall_preferences under identity).
- Keep unrelated modules, preview files, dependency manifests and lockfiles unchanged.

## Tests
Commit test(090) red first at the listed test paths. Exercise each criterion through public boundaries, including negative cases. Freeze tests, implement the smallest green change and rerun affected regressions. Use isolated loopback PostgreSQL and Redis. Coordinate races with barriers, never timing guesses. Check persisted state as well as replies.

## Contract changes
Implement hall-preferences, hall-visibility, hall-appearance and the common hall:sync and hall:invalidate subscription and stamp machinery. See docs/memory/CONTRACTS.md under R3 step 3 for exact shapes, errors and compatibility.

## Boundaries
Follow CONVENTIONS. Ask lead before changing schema outside scope, dependencies or frozen tests. Never push, merge, edit memory or specs, read .env or access Cloud or remote databases.

## Open questions
None blocking this slice.

## Commands
Run one at a time under `HEAVY_ALONE=1 bash scripts/heavy.sh` with explicit local configuration.
- `npm test -w backend -- tests/integration/090.test.ts tests/integration/090-put-outage.test.ts tests/unit/architecture.test.ts --maxWorkers=1`
- `npm run typecheck -w backend` and `npm run lint -w backend`
- `PORT=4000 npm run dev -w backend` on 127.0.0.1 only

## Evidence and failure semantics
Report base, frozen test and candidate SHAs, commands, counts, cleanup, Terra verification on the candidate and outstanding checks in worker_done. A failing check, changed frozen test or missing evidence blocks PASS.
