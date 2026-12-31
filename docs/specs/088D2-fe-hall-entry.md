---
area: fe
depends_on: ["088D1","091"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md, docs/specs/088-fe-threejs-hall.md, frontend/docs/style-guide.md]
---

# Spec 088D2 — Join, recover and leave from any view

## Goal
Keep the learner in Preview until the server confirms the matching stay, with an explicit recovery path if a request is interrupted.

## Acceptance criteria
- [ ] Use one request ID per visible action across HTTP and socket. Use existing RoomProvider, route and connection generation. Handle pending cancellation, lost acknowledgement, owned status read and late replies. Legacy backends keep List and normal entry. Never claim a seat from HTTP success alone.
- [ ] Apply first-seat disclosure and effective private fallback. Preserve invitation, group and history paths. Show refreshed Preview after ROOM_FULL with accessible announcement and no automatic Watch. Offer explicit leave for conflicts. No capture before Join video.
- [ ] Accept only matching connected self seating. Buffer newest matching full replacement around snapshot and clear on loss of authority. Show still_seated or still_watching and avoid reconnecting a leaving tab. Check Watch takes no seat and never receives private look data.

## Decisions
Apply the reviewed R3 step 3 contract at 20644079 and plan v2. Use production assets and Study lamp components. Keep the 2D route usable throughout. Device measurements are deferred by the user, never inferred from emulation.

## Scope
- May edit: frontend/src/features/{room,hall-integration,hall-overlay}/, frontend/src/pages/{Explore,StudyRoom}.tsx, frontend/tests/room/088D2.test.tsx, frontend/e2e/088D2.spec.ts.
- Keep unrelated modules, preview files, dependency manifests and lockfiles unchanged.

## Tests
Commit test(088D2) red first at the listed test paths. Exercise each criterion through public boundaries, including negative cases. Freeze tests, implement the smallest green change and rerun affected regressions. Verify focus, reduced motion and keyboard and touch flows.

## Contract changes
Consume 091 admission and 092 snapshots including entryRequestId. Keep existing Watch defaults. See docs/memory/CONTRACTS.md under R3 step 3 for exact shapes, errors and compatibility.

## Boundaries
Follow CONVENTIONS. Ask lead before changing schema outside scope, dependencies or frozen tests. Never push, merge, edit memory or specs, read .env or access Cloud or remote databases.

## Open questions
None blocking this slice.

## Commands
Run one at a time under `HEAVY_ALONE=1 bash scripts/heavy.sh` with explicit local configuration.
- `npm test -w frontend -- tests/room/088D2.test.tsx --maxWorkers=1`
- `npm run typecheck -w frontend` and `npm run lint -w frontend`
- `npm run test:e2e -w frontend -- e2e/088D2.spec.ts --workers=1`
- `npm run dev -w frontend -- --host 127.0.0.1 --port 3000`

## Playwright
1. Race two accounts for the last chair. Confirm only one sits, the loser retains Preview and can choose Watch where allowed.
2. Use two tabs to join, leave, lose an ack and reconnect. Verify a stale cancellation never evicts a replacement. Measure Sit to matching snapshot across at least 20 successes, p95 ≤2 s and list failures separately.

## Evidence and failure semantics
Report base, frozen test and candidate SHAs, commands, counts, cleanup, screenshots under artifacts/screenshots/088D2/ and browser traces and outstanding checks in worker_done. A failing check, changed frozen test or missing evidence blocks PASS.
