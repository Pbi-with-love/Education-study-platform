---
area: fe
depends_on: ["088D2", "088D3A", "092"]
parallel_with: []
reads:
  - docs/design/r3/integration.md § Who owns what
  - docs/design/r3/integration.md § 5. States
  - docs/design/r3/integration.md § 6. Layouts
  - docs/memory/CONTRACTS.md § room:snapshot, room:join ack and room:seating
  - docs/memory/CONVENTIONS.md
  - frontend/docs/style-guide.md
---

# Spec 088D3 — Seated 3D inside the live room

**Merges only after a live check with 092.**

## Goal
Keep one study session alive while the learner changes the view of their table.

## Acceptance criteria
- [ ] The seated scene comes from 088D3A; this spec only mounts it. Swap only the video stage of `ActiveRoomView`, through the header toggle. Chat, draft, timer, seat, sharing, call, sidebar and header stay mounted, with the 087 controls and one RoomProvider.
- [ ] The room opens in the view the learner entered from: 3D with route state `{ view: 'hall' }` (088D2), otherwise 2D.
- [ ] Match `web_table.webp` and `web_table_phone.webp`: baked light, seated pose, side video column and the Join video, mic, camera and Leave controls.
- [ ] People come from the authorized `RoomSeating` by `seatId`. Watchers, seats beyond the drawn chairs and tables without a place use 2D, with the complete 2D roster. No looks for Watch. No duplicate chair, renderer or input loop.
- [ ] On context loss return to 2D in place and keep focus. Leave stays reachable with the soft keyboard. Reduced motion, tab hiding and disposal work, and repeated toggles cause no new capture, join or socket subscription.

## Decisions (Opus's call, override if wrong)
Follow the R3 step 3 contract in `docs/memory/CONTRACTS.md` and the design note. The 2D room stays usable throughout. Device measurements are deferred by the user and never inferred from emulation.

## Scope
- May edit: `frontend/src/features/room/components/**`; `frontend/src/features/{hall,hall-integration,hall-avatar}/**`; `frontend/src/pages/StudyRoom.tsx`; `frontend/tests/room/088D3.test.tsx`; `frontend/e2e/088D3.spec.ts`; `artifacts/screenshots/088D3/`.
- Must not touch: everything else.
- Existing Explore, r2-076, r2-077, r2-079 and 088A, 088B, 088C tests stay unedited. No mock or sample data in `src/`; fakes live in tests, fixtures and `frontend/e2e/helpers/`.
- Tables: take anchors from `AnchorId`, the layout data (`places.tables`, `places.seats`) or the response. New code never assumes 8 tables. More halls are designed separately and are not part of this spec.

## Tests
Commit `test(088D3)` red first, then freeze. Section 9, D3: switching twice in a call keeps the call, chat draft, timer and seat; context loss returns to 2D in place; watchers never get looks. Add the negative cases of each criterion.

## Contract changes
None. Reads the authorized `RoomSeating` and 087 state only.

## Quality bar
- Order of authority: `frontend/docs/style-guide.md` (Study lamp) first, then the design note, then the approved preview in `docs/design/r3/preview/screens/`. The preview guides the look; exact pixels are not required.
- The design note and the style guide already carry the rules of the design and `threejs-*` skills. Load one such skill only when a step is not covered there.

## Boundaries
- Always: tests first, smallest diff that passes, `docs/memory/CONVENTIONS.md`, the import rules in `frontend/tests/unit/architecture.test.ts`.
- Ask first: new dependencies, edits outside scope, a frozen type, test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, edit or import the preview, read `.env`, use Cloud or remote databases, push or merge.

## Open questions
None blocking this slice.

## Commands
From the worktree root, one at a time. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/room/088D3.test.tsx tests/room/087.test.tsx tests/room/087-watch-roster.test.tsx tests/unit/088D3A.test.tsx tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- e2e/088D3.spec.ts e2e/087.spec.ts --workers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
npm run dev -w frontend -- --host 127.0.0.1 --port 3000 --strictPort   # run; check the port is free first
```

## Playwright
Screenshots at 1440×900, 1024×768, 768×1024, 375×812 and 320×568.
1. Join from the hall, switch twice during a call and while sharing, then leave with the keyboard open. Inspect media, timer and draft.
2. Watch and 2D-only paths, disconnect and context loss.

## Live check before merge (once 092 is merged)
Run the combined 088 flows with the local backend and loopback LiveKit. Record the device benchmark as deferred.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), screenshots in `artifacts/screenshots/088D3/` with visual findings per width, browser and server cleanup, contract needs, open issues.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
