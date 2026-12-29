---
area: be
depends_on: []
parallel_with: ["083", "084"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 085A — be-source-slots

## Goal
Implement pure source capacity and reservation transitions using immutable fixture state and explicit time. 085B owns locking, persistence and side effects.

## Acceptance criteria
- [ ] Use typed input for one session, verified role, grant, epoch, revision, source and current time. No imports from 084, SDK, database, HTTP or sockets. Return deterministic decisions and next state. No global mutable state.
- [ ] Count pending, active and revoking reservations. Allow four distinct camera holders and one screen holder independently. Microphones consume neither. Reject Watch with READ_ONLY and excess requests with SOURCE_FULL. Identical retries never consume a second slot.
- [ ] Test competing requests in both orders, fifth camera and second screen, stop, cancellation, stale confirmations and idempotent release. Expire unstarted reservations at 15 seconds into revoking. Hold until confirmed removal, ignore stale grant, epoch or revision. Never let a late success revive an expired reservation. Test time boundaries without sleeping.

## Decisions
Use the approved lead baseline and the existing dependencies. This unit is inert until the integration spec. Its internal types stay within media.

## Scope
- May edit only backend/src/modules/media/policies/source-slots.ts and backend/tests/unit/085a.test.ts.
- Keep shared contracts, migrations, other modules, manifests, frontend and preview untouched.

## Tests
Commit test(085a) red first with the listed cases. Freeze assertions. Implement the smallest passing change. Terra verifies the exact SHA independently before fresh Astra review.

## Contract changes
None. Follow the R3 step 2 contract. Unit results alone cannot satisfy 082 or certify an integrated call.

## Boundaries
Follow astra-lead.md, CodeGraph if indexed and Ponytail. No new dependencies, .env, Cloud, remote DB, push or merge. Ask before changing scope. Use the same Git common directory as the other worker for the heavy command lock.

## Commands
The existing Vitest global setup requires disposable stores even for unit tests. Use a dedicated loopback PostgreSQL database education_online_test_085a at 127.0.0.1:5432 as camlynh and isolated Redis 127.0.0.1:16385/8 after PONG. Set DATABASE_URL and TEST_DATABASE_URL to that database and REDIS_URL and TEST_REDIS_URL to that Redis. Close owned services after testing.
- Run and test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/unit/085a.test.ts tests/unit/architecture.test.ts --maxWorkers=1`
- Check: `HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend` then `HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`. Serialize installation with the same wrapper. No application server needed.

## Open questions
Report integration needs to Astra. Do not implement adjacent specs.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, file scope, commands and counts, Terra verdict and SHA, cleanup and outstanding issues.

## Failure semantics
A failed command, changed frozen assertion, missing Terra proof or cross-scope edit blocks acceptance.
