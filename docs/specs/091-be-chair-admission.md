---
area: be
depends_on: ["090"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md]
---

# Spec 091 — Enforce one live seat per account

## Goal
Make acquisition and release one transaction across existing entry paths so simultaneous requests cannot allocate extra chairs.

## Acceptance criteria
- [ ] With old writers quiesced, reconcile legacy duplicates and excess hosts using Cutover rules. Preserve totals and roles. Enforce live uniqueness in PostgreSQL for account and room chair, s01–s20 within capacity. Persist room revision and hold generation. Test migration twice on equivalent fixtures and rollback in an isolated database.
- [ ] Route host creation, visible HTTP, socket, rejoin and group/invite flows through the same admission policy. Test conflicting rooms, last seat, full host, same-account tabs, pending Watch and audited readers. Confirm rollback leaves no partial room or attendance. Check authorization before disclosing conflicts.
- [ ] Correlate optional requestId with owned attempts. Test idempotent retry, wrong target, cancellation vs confirmation, expiry before sweep and recovery after restart. Bind readiness to matching visit and request. Cover lost ack, stale HTTP leave and late heartbeat, peer admission abort, explicit last leave and disconnect grace at 29/30/31 seconds.
- [ ] Exercise kick, ban, group exit, account removal, suspension, preview lock, private transition and close. Check no minutes for pending entries and no media calls inside locks. Retain 083 and 087 behavior and include previewEnabled. No public projection until 092.

## Decisions
Apply the reviewed R3 step 3 contract at 20644079 and plan v2. Keep one backend, the authenticated socket pipeline and existing module ownership. No new cache or gateway.

## Scope
- May edit: backend/migrations/0033_hall_seats.sql, backend/src/modules/{rooms,sessions,identity,groups,admin,media}/, backend/src/main/, backend/tests/integration/091.test.ts, backend/tests/unit/architecture.test.ts (only register the new table owners). Existing backend integration regressions may change only where an exact assertion contradicts 091: pending seat vs silent preflight (083-pending-seat), bare HTTP leave vs owned cancellation, exact socket leave acknowledgements, and visible join envelopes including entry. Assert the replacement state and retain all unrelated checks. Commit these compatibility tests separately, show red on the original base and freeze before implementation.
- Keep unrelated modules, preview files, dependency manifests and lockfiles unchanged.

## Tests
A supplemental test-only commit may correct the migration fixture to stop at 0032 (verify the applied versions before seeding), assert ROOM_FULL on host re-entry, use a distinct owner for the unrelated second room in 083, and replace obsolete bare HTTP leave teardown in room-entry, attendance, Watch departure and notification fixtures with owned cancellation or socket leave as appropriate. Retain explicit coverage of guarded bare leave. Preserve both earlier red commits and freeze the supplement before Terra.
Commit test(091) red first at the listed test paths. Exercise each criterion through public boundaries, including negative cases. Freeze tests, implement the smallest green change and rerun affected regressions. Use isolated loopback PostgreSQL and Redis. Coordinate races with barriers, never timing guesses. Check persisted state as well as replies.

## Contract changes
Implement entry, attachment, recovery, leave and preview decisions including GET and DELETE /api/library/entries/:requestId. See docs/memory/CONTRACTS.md under R3 step 3 for exact shapes, errors and compatibility.

## Boundaries
Follow CONVENTIONS. Ask lead before changing schema outside scope, dependencies or frozen tests. Never push, merge, edit memory or specs, read .env or access Cloud or remote databases.

## Open questions
None blocking this slice.

## Commands
Run one at a time under `HEAVY_ALONE=1 bash scripts/heavy.sh` with explicit local configuration.
- `npm test -w backend -- tests/integration/091.test.ts --maxWorkers=1`
- `npm run typecheck -w backend` and `npm run lint -w backend`
- `PORT=4000 npm run dev -w backend` on 127.0.0.1 only

## Evidence and failure semantics
Report base, frozen test and candidate SHAs, commands, counts, cleanup, Terra verification on the candidate and outstanding checks in worker_done. A failing check, changed frozen test or missing evidence blocks PASS.
