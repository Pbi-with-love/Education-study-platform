---
area: fe
depends_on: ["095"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/agents/fe.md, "docs/memory/CONTRACTS.md (R3 step 3: geometry, seatId, hall-seating)", "~/Documents/Anh_Tai/nexus-r3-halls/BRIEF.md (Data for the app; Limits)", "~/Documents/Anh_Tai/nexus-r3-halls/NOTES.md (library2, when done)"]
---

# Spec 096: Wider library, 10 tables of 10 (frontend)

## Goal
The app shows the new library from its data file, with up to ten people at each of ten tables, inside the triangle and draw-call limits. Built on the 095 branch; both ship in one merge.

## Part A: loader and rules (start now, no new assets)
- [ ] `probes.json` gives `rooms`, `solids`, `tall`, `floor`, `spawn`, `views` (`hero`, `hero_phone`), `light`, `farAt`, `casts`, `signs`, `signBoard`. Type them in `HallPlaces`. Remove the constants they replace: `ROOMS`, the grid and column boxes in `navigation.ts`; `HALL_LIGHT` values, `FAR_AT`, `CASTS_PATTERN`, sun target and shadow box in `worldLoader.ts`; spawn and views in `sampleLayout.ts` and `BLANK_HALL_LAYOUT` in `HallStage.tsx`. One source: no second copy as a fallback. A file without a needed key is a load error, with the existing retry and List.
- [ ] `tall` blocks the camera, `solids` the walker. Table size (click box, "beside" distance, places to stand, camera over tables) follows the table's own solids, not 1.25 × 0.95 and `spotsBeside`. Every table can be reached from the spawn.
- [ ] Room titles are painted on both faces of the table's sign (`signs`, `signBoard`), in the hall and in the seated stage.
- [ ] Plants hide before the camera for `Plant_*` names as well (today only `Prop_Plant*`).
- [ ] Chair = seat index 0-9 in the order of `seats`. Index 10-19 is never drawn and never wraps to another chair. The tag, Preview and the seated view show "+N" for connected people at index 10 and up, and nothing when N is 0; with screen-reader text "N more people". Hidden while seats are unknown, stale or the preview is locked.
- [ ] Seated stage, own seat at index 10 or up: the stage stays usable and the learner counts in "+N".
- [ ] `mapVersion` other than 2: the hall opens List, with rooms, search and Preview usable and no retry loop. Today the schema throws and the hall shows a read error.
- [ ] Drawing rule, one pure function beside `pickDrawnSeats`, by width under 600 px (phone) or not. People outside the view are culled.

| | Laptop | Phone |
|---|---|---|
| Detailed, hall (nearest, within 9 m) | 5 | 3 |
| Detailed, seated stage | 10 | 8 |
| Simple avatar after those | 8, to 16 m | 2, to 12 m |
| Everyone else in view | crowd figure | crowd figure |

- [ ] Shadows: detailed people only; seated people's shadows are drawn again only when who sits changes, not every frame. The learner's own shadow stays live.

## Part B: assets (after the lead gives the designer's list)
- [ ] Copy exactly the listed files to `frontend/public/hall/`, remove the ones they replace. Nobody needs the old geometry.
- [ ] Crowd figures: `crowd.glb`, instanced, in the neutral look all other hall people have. If it is not on the list, leave those people undrawn; the tag still counts them. Final numbers of the table above come from `NOTES.md`.
- [ ] Counts from `renderer.info`, shadow pass included, all 10 tables full, at the main view, the worst spot in `NOTES.md` and a full seated table: laptop at most 200,000 triangles and 100 calls, phone 100,000 and 60. Lower the numbers in the table until they fit; report them.
- [ ] Seated camera (`tableCamera`) shows all ten chairs at both sizes; adjust it if not.

## Keep as it is
Click a table: walk there, then Preview. E, Sit down, search, friends, List, reduced motion, context loss and recovery, slow-device steps. 2D Explore loads nothing of the hall. The seated stage stays lazy with its retry. Names only where the server sends them.

## Decisions (Opus's call, override if wrong)
- The app's version is the wire's `mapVersion: 2`. The designer's file says `hall: library2, mapVersion: 1`; the loader ignores both keys.
- Assets replace the old ones in the same folder: one hall, so no hall registry.
- Reference for the rules: `nexus-r3-halls/preview/src/scene.js` (`who`, `whoSeated`, `draw`), `nav.js`, `crowd.js`. Port the rule, not the file.

## Scope
- May edit: `frontend/src/features/{hall,hall-integration,hall-overlay}/`, `frontend/src/features/room/components/SeatedStage.tsx`, `frontend/src/services/hallService.ts`, `frontend/public/hall/`, `frontend/tests/`, `frontend/e2e/`.
- Must not touch: `backend/`, `packages/contracts/`, `docs/`, the designer's folder (read only), dependencies.

## Tests (test-first, `test(096)` red, then `feat(096)`)
New `frontend/tests/unit/096.test.tsx`, fixture `frontend/tests/fixtures/096/probes.json` in the BRIEF.md shape with the present GLB: data drives navigation, spawn, views, light; paths to all ten tables; missing key; seat index 9, 10 and 19; "+N" in tag, Preview and seated view, and hidden when unknown; unknown version to List; drawing rule for both devices with 100 people.
Existing tests that must change, only in these assumptions: anchors `T…`/`mapVersion: 1` in `unit/088D1A`, `088D1A-review`, `088D1B`, `088D1B-recovery`, `088D1-review`, `088D3A`, `088D3A-review`, `088G`; `room/088D1`, `088D2-review`, `088D3`, `088D3-layout`, `088F`, `088H`; `e2e/088D1`, `088D2`, `088D3` and `helpers/mock-hall-api.ts`. `088D1-review` also reads table positions, `088G` and `088D1A-review` mock places without the new keys.

## Contract changes
None (095 wrote them).

## Out of scope
The three other halls, doors, frame rate and real-device measuring.

## Open questions
- None.

## Commands (gate; full suites run after the merge)
- `bash scripts/heavy.sh npm test -w frontend -- 096 088`, then `npm run typecheck -w frontend`, `npm run lint -w frontend`
- Part B: `HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- 088D1 088D2 088D3`
- Pictures at 1440×900 and 375×812 in `artifacts/screenshots/096/`: main view, Preview with "+N", a full seated table.
