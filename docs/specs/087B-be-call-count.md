---
area: be
depends_on: ["085", "086"]
parallel_with: []
reads: [docs/memory/CONTRACTS.md, docs/specs/087-fe-room-video.md, docs/design/r3/experience.md]
---

# Spec 087B — In-call total for 087

## Goal
Supply the approved “4 in call” value even when every caller has mic and camera off.

## Acceptance criteria
1. Replay a full count, including zero, to authorized ready room sockets on readiness and to the joining socket on media join. Send changes only to current authorized recipients in that room. No identities or viewer details.
2. Count each seated account once after SFU confirmation of its current main attachment and valid grant. Exclude credential-only grants, Watch, secondary screens and stale participant SIDs. Turning off all devices preserves membership.
3. Drop a caller at withdrawal, including pending revoke, leave, detach or moderation. Confirmed SFU departure also removes them. Fall back to the existing reconciliation cycle for missing notifications. Ignore late confirmations of withdrawn grants.
4. Reset on rotation and close. Count survivors only after fresh confirmation in the new epoch. Order changed payloads by increasing session revision across epochs, including transitions to zero. Replays may reuse the current revision. Never emit stale data to a new session.

## Decisions
Seats overcount, active sources miss silent callers and cached peer keys survive leave. Use the existing backend lifecycle and a separate aggregate. Keep Watch unchanged.

## Scope
Shared socket contract, backend media service and existing sessions socket delivery, composition wiring only if needed. No FE edits. FE consumption follows independent approval.

## Tests (written test-first by the area worker)
Freeze new backend/tests/integration/media/087b-call-count.test.ts and new contracts tests after red. Exercise all criteria with local sockets and a controlled provider, including two rooms, silent join, duplicate endpoints, source clears, delayed departure, rotation with carried SID, stale callback and reconnect replay. Assert exact public payload and unchanged Watch privacy.

## Contract changes
Implement media:call-count as specified in docs/memory/CONTRACTS.md. No client mutation.

## Boundaries
No new persistence, timer, provider dependency, permission changes or live credential probes. No changes to existing tests. No preview, remote services or dotenv.

## Open questions
None for this split of 087.

## Commands
Use a dedicated loopback PG database and isolated local Redis DB. Explicitly set DATABASE_URL, TEST_DATABASE_URL, REDIS_URL and TEST_REDIS_URL. Run each command under `HEAVY_ALONE=1 bash scripts/heavy.sh`.
- `npm test -w @nexus/contracts`
- `npm run typecheck -w @nexus/contracts`
- `npm test -w backend -- tests/integration/media/087b-call-count.test.ts --maxWorkers=1`
- `npm run typecheck -w backend`
- `npm run lint -w backend`

## Playwright
Covered by 087 after integration.

## Evidence required in worker_done (one consolidated report)
Report base, red and candidate SHAs, tests and counts, cleanup and independent Terra verdict on that SHA.

## Failure semantics
Incorrect totals, privacy leakage, stale updates or missing verification block merge. Count delivery must never block seats, chat or timer.
