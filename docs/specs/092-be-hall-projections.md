---
area: be
depends_on: ["091"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md]
---

# Spec 092 — Publish authorized hall and room seating

## Goal
Keep the public map stable and expose only data allowed for each viewer.

## Acceptance criteria
- [ ] Assign T1–T8 under lock with deterministic backfill and persistent null overflow. Test ninth table, release, requalification, concurrent creation, restart and reordered search. Preserve all seats through s20. Register static routes before dynamic identifiers.
- [ ] Check batched reads, mutual follows and loss of friendship, public consent, preview access, private/group rooms, Watch, disconnected and pending holders. Prove null redaction and no names or identities outside the contracted shape. No per-table queries in a loop.
- [ ] Test snapshot/event ordering, seat revision across sessions, look save, stale sockets, grace, reconnect and permission changes during reads. Send complete room seating only to eligible ready seated sockets. No account or raw room broadcast of private data.
- [ ] Invalidate each affected account and scope after commit including prior readers who lost permission. Verify stale read fencing, cross-tab delivery, unsubscribe, expiry, failure and epoch reset. Verify current ERD migration inputs and report regeneration needed to lead.

## Decisions
Apply the reviewed R3 step 3 contract at 20644079 and plan v2. Keep one backend, the authenticated socket pipeline and existing module ownership. No new cache or gateway.

## Scope
- May edit: backend/migrations/0034_hall_placements.sql, backend/src/modules/{rooms,sessions,social,identity,groups,admin}/, backend/src/main/, backend/tests/integration/092.test.ts.
- Keep unrelated modules, preview files, dependency manifests and lockfiles unchanged.

## Tests
Commit test(092) red first at the listed test paths. Exercise each criterion through public boundaries, including negative cases. Freeze tests, implement the smallest green change and rerun affected regressions. Use isolated loopback PostgreSQL and Redis. Coordinate races with barriers, never timing guesses. Check persisted state as well as replies.

## Contract changes
Implement GET /api/rooms/hall-seating, GET /api/social/friends, room:snapshot seating, room:seating and remaining scoped invalidations. See docs/memory/CONTRACTS.md under R3 step 3 for exact shapes, errors and compatibility.

## Boundaries
Follow CONVENTIONS. Ask lead before changing schema outside scope, dependencies or frozen tests. Never push, merge, edit memory or specs, read .env or access Cloud or remote databases.

## Open questions
None blocking this slice.

## Commands
Run one at a time under `HEAVY_ALONE=1 bash scripts/heavy.sh` with explicit local configuration.
- `npm test -w backend -- tests/integration/092.test.ts --maxWorkers=1`
- `npm run typecheck -w backend` and `npm run lint -w backend`
- `PORT=4000 npm run dev -w backend` on 127.0.0.1 only

## Evidence and failure semantics
Report base, frozen test and candidate SHAs, commands, counts, cleanup, Terra verification on the candidate and outstanding checks in worker_done. A failing check, changed frozen test or missing evidence blocks PASS.
