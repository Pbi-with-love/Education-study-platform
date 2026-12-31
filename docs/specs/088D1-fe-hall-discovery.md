---
area: fe
depends_on: ["088A","088B","088C","087","092"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md, docs/specs/088-fe-threejs-hall.md, frontend/docs/style-guide.md]
---

# Spec 088D1 — Explore in 3D and List

## Goal
Make the approved hall and List two views of one Explore selection. Preserve the existing room route for actual admission.

## Acceptance criteria
- [ ] Meet 088 discovery, movement, appearance and accessibility criteria. Compare web_hall, web_list, web_avatar_editor and web_preview_panel under preview/screens and all available phone pairs. Use the warm baked hall as the stage with one HallOverlay for navigation, search, labels, bottom shortcuts and joystick. Hide duplicate scene controls. Preserve deep links and warn before interrupting Quick Study.
- [ ] Drive scene selection, camera-projected labels and Preview from the same authorized room ID. Hide occluded labels. Cancel paths and keys on sheets, blur, hidden tab and modal. Resume keyboard movement after Save or Cancel. Keep unplaced tables in List. Preserve existing non-hall Explore destinations.
- [ ] Register listeners before sync. Implement scoped generations, stale response rejection, 30 s freshness, separate Friends query, invalidation and removal of stale accessible labels. Never infer consent. Test both 11/12 preference races, conflict review, failed saves, Cancel and another tab invalidating a draft.
- [ ] Use one live scene at a time for editing. Share canonical appearance, lazy packs, tips and suppression. List-first preference loads no Three.js or GLBs until explicit 3D action. Handle lost context and repeated mount cleanup. Use only production assets.

## Decisions
Apply the reviewed R3 step 3 contract at 20644079 and plan v2. Use production assets and Study lamp components. Keep the 2D route usable throughout. Device measurements are deferred by the user, never inferred from emulation.

## Scope
- May edit: frontend/src/{app,features/hall,features/hall-overlay,features/hall-avatar,features/explore,pages/Explore.tsx}, frontend/src/features/hall-integration/, frontend/tests/room/088D1.test.tsx, frontend/e2e/088D1.spec.ts.
- Keep unrelated modules, preview files, dependency manifests and lockfiles unchanged.

## Tests
Commit test(088D1) red first at the listed test paths. Exercise each criterion through public boundaries, including negative cases. Freeze tests, implement the smallest green change and rerun affected regressions. Verify focus, reduced motion and keyboard and touch flows.

## Contract changes
Consume hall seating, preferences, Friends, sync, invalidation and preview. No new API. See docs/memory/CONTRACTS.md under R3 step 3 for exact shapes, errors and compatibility.

## Boundaries
Follow CONVENTIONS. Ask lead before changing schema outside scope, dependencies or frozen tests. Never push, merge, edit memory or specs, read .env or access Cloud or remote databases.

## Open questions
None blocking this slice.

## Commands
Run one at a time under `HEAVY_ALONE=1 bash scripts/heavy.sh` with explicit local configuration.
- `npm test -w frontend -- tests/room/088D1.test.tsx --maxWorkers=1`
- `npm run typecheck -w frontend` and `npm run lint -w frontend`
- `npm run test:e2e -w frontend -- e2e/088D1.spec.ts --workers=1`
- `npm run dev -w frontend -- --host 127.0.0.1 --port 3000`

## Playwright
1. At /explore compare 1440, 1024, 375×812 and 320 px layouts. Walk, Shift, select via E and tap, open Preview and switch to List without losing filters.
2. Edit skin and hair on phone and desktop. Save, reopen, cancel and retry a failed write. Test two tabs changing visibility.
3. Force WebGL failure and reduced motion. Reach List, Friends and Preview by keyboard with visible focus and no duplicate controls.

## Evidence and failure semantics
Report base, frozen test and candidate SHAs, commands, counts, cleanup, screenshots under artifacts/screenshots/088D1/ and browser traces and outstanding checks in worker_done. A failing check, changed frozen test or missing evidence blocks PASS.
