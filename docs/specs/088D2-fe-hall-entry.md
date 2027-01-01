---
area: fe
depends_on: ["088D1", "091"]
parallel_with: []
reads:
  - docs/design/r3/integration.md § 2. Journeys and action counts
  - docs/design/r3/integration.md § 5. States
  - docs/memory/CONTRACTS.md § Room identity, placement and seat capacity
  - docs/memory/CONTRACTS.md § Entry, attachment and release on existing routes
  - docs/memory/CONTRACTS.md § GET /api/library/entries
  - docs/memory/CONTRACTS.md § room:snapshot, room:join ack and room:seating
  - docs/memory/CONVENTIONS.md
  - frontend/docs/style-guide.md
---

# Spec 088D2 — Join, recover and leave from any view

**Merges only after a live check with 092.**

## Goal
Keep the learner in Preview until the server confirms the matching stay, with an explicit recovery path if a request is interrupted.

## Acceptance criteria
- [ ] Replaces the inside of 088D1's one entry function. Its callers stay as they are.
- [ ] One request ID per visible action across HTTP and socket. Use the existing RoomProvider, route and connection generation. Handle pending cancellation, a lost acknowledgement, the owned status read and late replies. Legacy backends keep Explore and normal entry. Never claim a seat from HTTP success alone.
- [ ] Apply the first-seat Public / Private disclosure and the private fallback. Preserve invitation, group and history paths. After `ROOM_FULL` show the refreshed Preview with an accessible announcement and no automatic Watch. Offer explicit Leave for conflicts. No capture before Join video. Rejoin starts with camera and mic off in both views.
- [ ] Accept only matching connected self seating. Buffer the newest matching full replacement around the snapshot and clear it on loss of authority. Show `still_seated` or `still_watching` and do not reconnect a leaving tab. Watch takes no seat and never receives private look data.
- [ ] Preview announces before entry that a running Quick study timer ends.
- [ ] The room opens with route state `{ view: 'hall' }` when entered from the hall, for 088D3.

## Decisions (Opus's call, override if wrong)
Follow the R3 step 3 contract in `docs/memory/CONTRACTS.md` and the design note. The 2D route stays usable throughout. Device measurements are deferred by the user and never inferred from emulation.

## Scope
- May edit: `frontend/src/features/{room,hall-integration,hall-overlay}/**`; `frontend/src/pages/{Explore,StudyRoom}.tsx`; `frontend/src/app/router.tsx` (the entry and Rejoin callbacks live there); `frontend/src/services/roomService.ts` (`joinRoom` sends `requestId`); `frontend/tests/room/088D2.test.tsx`; `frontend/e2e/088D2.spec.ts`; `artifacts/screenshots/088D2/`.
- Must not touch: everything else.
- Existing Explore, r2-076, r2-077, r2-079 and 088A, 088B, 088C tests stay unedited. No mock or sample data in `src/`; fakes live in tests, fixtures and `frontend/e2e/helpers/`.
- Tables: take anchors from `AnchorId`, the layout data (`places.tables`, `places.seats`) or the response. New code never assumes 8 tables. More halls are designed separately and are not part of this spec.

## Tests
Commit `test(088D2)` red first, then freeze. Section 9, D2: a race for the last seat; a lost answer never joins twice; no seat shown before the matching snapshot; leaving a timer is announced before entry. Add the negative cases of each criterion.

## Contract changes
None. Uses 091 admission, the owned entry status and cancel, and 092 snapshots including `entryRequestId`. Watch defaults stay.

## Quality bar
- Order of authority: `frontend/docs/style-guide.md` (Study lamp) first, then the design note, then the approved preview in `docs/design/r3/preview/screens/`. The preview guides the look; exact pixels are not required.
- The design note and the style guide already carry the rules of the design and `threejs-*` skills. Load one such skill only when a step is not covered there.

## Boundaries
- Always: tests first, smallest diff that passes, `docs/memory/CONVENTIONS.md`, the import rules in `frontend/tests/unit/architecture.test.ts`.
- Ask first: new dependencies, edits outside scope, a frozen type, test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, edit or import the preview, read `.env`, use Cloud or remote databases, push or merge.

## Open questions
None: `roomService.ts` is in the scope.

## Commands
From the worktree root, one at a time. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/room/088D2.test.tsx tests/room/room-provider.test.tsx tests/room/r2-076.test.tsx tests/room/r2-077.test.tsx tests/room/r2-079.test.tsx tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- e2e/088D2.spec.ts e2e/r2-063-rejoin.spec.ts e2e/r2-076.spec.ts --workers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
npm run dev -w frontend -- --host 127.0.0.1 --port 3000 --strictPort   # run; check the port is free first
```
Add `088C` or `088D1` tests when you change their files.

## Playwright
Screenshots of Preview while waiting, full, in conflict and on first seat at 1440×900, 1024×768, 768×1024, 375×812 and 320×568.
1. Race two accounts for the last chair -> only one sits; the loser keeps Preview and can choose Watch where allowed.
2. Two tabs join, leave, lose an acknowledgement and reconnect -> a stale cancellation never evicts a replacement.

## Live check before merge (once 092 is merged)
Repeat both flows on the local backend. Measure Sit to the matching snapshot over at least 20 successes, p95 ≤2 s; list failures separately.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), screenshots in `artifacts/screenshots/088D2/` with visual findings per width, browser and server cleanup, contract needs, open issues.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
