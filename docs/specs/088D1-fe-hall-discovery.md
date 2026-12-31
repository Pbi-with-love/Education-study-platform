---
area: fe
depends_on: ["088D1A", "088D1B", "088D1C", "087"]
parallel_with: ["088D3A"]
reads: [docs/design/r3/integration.md, docs/memory/CONVENTIONS.md, frontend/docs/style-guide.md, docs/memory/CONTRACTS.md]
---

# Spec 088D1 — Explore in 2D and 3D

**Merges only after a live check with 092.** Build and review do not wait for it.

## Goal
Make the hall a second view of the existing Explore page. **Explore keeps every function it has today; HallListView and web_list do not replace it.** Entry uses the existing RoomProvider and room route.

## Acceptance criteria
Detail: design note sections 1 (function map), 2 (journeys), 3 (view model, focus, AppShell), 5, 6 and 7, and "Entry in D1d" in section 8.
- [ ] 2D opens first and looks and works as today, plus one **3D hall** button placed as in section 3. `?view=hall` opens the hall. The choice is remembered per user and applied once, on a bare `/explore`, never for reduced motion. Back always leaves the hall.
- [ ] `pages/Explore.tsx` owns the shared state and stays mounted behind the hall. Search, topic, level, state, sort and page are one URL source for both views; the URL differs only by `view`. Friend text and the open Preview never enter the URL or storage.
- [ ] One Quick study timer for both views. It survives switching. Preview says "Your Quick study timer ends when you enter a table." while a timer exists.
- [ ] The hall has one of each control and the slots of section 1: filters, trending, pager, Quick study, study plan, bell with live toasts, Rejoin, and the Sidebar destinations in Nexus. `showChrome` is not switched off.
- [ ] Tapping a table opens Preview of that room. Rooms without a place stay in search and in 2D.
- [ ] Sit and Watch go through one entry function that calls the existing `enterRoom` with camera and microphone off, then open `/rooms/:slug` with route state `{ view: 'hall' }`. A refusal stays in Preview with its message; a locked preview or any refusal other than full also offers **Open room page**. Rejoin from the hall also starts with both off.
- [ ] Edit avatar covers the stage, pauses the hall and saves through `useHallData`; only one scene draws. Table visibility is saved the same way.
- [ ] The 2D view loads no Three.js or hall assets. In the hall, rooms refresh every 30 s, and trending and feed polling stop. `useHallData` becomes active at the first frame, or when the scene fails.
- [ ] No WebGL or a failed scene: section 5. The learner keeps Explore, filters and focus.
- [ ] The rooms that have a table come from `GET /api/rooms/hall-rooms` (contract, delivered by 092) and go to `useHallData` as `firstPage`; read again on a `tables` invalidation. While the backend answers 404, use the first unfiltered page of public rooms.
- [ ] Faults the reviews left for this slice are gone:
  - Replacing or disposing an avatar frees its bone texture (`mesh.skeleton.dispose()` in `avatarLoader.ts`): 20 look changes leave the texture count where it was.
  - With more people than are drawn (24), the drawn ones follow the learner's position while walking, without rebuilding people who stay.
  - A full hall stays below 300k triangles at the worst of 8 tables × 24 headings (measured 304.9k), with no visible jump between near and far people while walking.
  - An unknown hair or top from the server falls back to `DEFAULT_APPEARANCE` instead of failing the hall.
  - At 200% text no label leaves its button. In the editor at 320×568 the avatar is large enough to judge an outfit and no control covers it.
- [ ] Performance record, because the user judges this first hall before any other hall enters the app. On the production build at 1440×900 and 375×812, hall empty and full: extra download when the hall opens, time to the first frame (cold and warm), triangles and draw calls at the worst spot, p50, p95 and longest frame over a 30 s walk, long tasks while loading, memory over 8 open/close rounds, and the entry bundle before and after this spec. Say that phones and weak laptops were not measured.

## Decisions (Opus's call, override if wrong)
- This slice alone may repair faults in files of 088D1A, 088D1B and 088D1C. It removes the copied types in `view/types.ts` and passes the world promise to `loadAvatarFactory` (prepared by 088D1C).
- The learner appears in the default look until preferences arrive after the first frame, then changes in place. This follows the loading order in section 7.
- The route state tells 088D3 which view to open; it is not stored.

## Scope
- May edit: `frontend/src/pages/Explore.tsx`; `frontend/src/app/{layout,router}.tsx`; `frontend/src/features/explore/**`; `frontend/src/components/layout/Sidebar.tsx`; `frontend/src/lib/preferences.ts`; `frontend/src/services/queries.ts`; `frontend/src/features/hall-integration/{HallView.tsx,index.ts}`; `frontend/tests/room/088D1.test.tsx`; `frontend/e2e/088D1.spec.ts`; `artifacts/screenshots/088D1/`.
- Only to repair a fault found while joining: the `src/` and `frontend/e2e/helpers/` files owned by 088D1A, 088D1B and 088D1C, except `frontend/src/features/hall/index.ts` and `frontend/src/features/hall/table/**` (088D3A). List each repair in `worker_done`.
- Also `frontend/tests/fixtures/088D1/**` for the measuring script; it finishes in about a minute per size.
- Must not touch: everything else, including the frozen tests of the other slices.
- Existing Explore, r2-076, r2-077, r2-079 and 088A, 088B, 088C tests stay unedited. No mock or sample data in `src/`; fakes live in tests, fixtures and `frontend/e2e/helpers/`.
- Tables: take anchors from `AnchorId`, the layout data (`places.tables`, `places.seats`) or the response. New code never assumes 8 tables. More halls are designed separately and are not part of this spec.

## Tests
Commit `test(088D1)` red first, then freeze. Section 9, D1d, items 1 to 9; add `hall-rooms` with its 404 fallback, the drawn people following the learner, the freed bone texture and the look fallback. Browser tests use `frontend/e2e/helpers/mock-hall-api.ts`.

## Contract changes
None. Uses hall-rooms, hall-seating, Friends, preferences, `hall:sync`, `hall:invalidate` and preview. Until 092, tests fake these answers at the HTTP boundary; no mock in `src/`.

## Quality bar
- Order of authority: `frontend/docs/style-guide.md` (Study lamp) first, then the design note, then the approved preview in `docs/design/r3/preview/screens/`. The preview guides the look; exact pixels are not required.
- Follow the skills `ui-ux-pro-max:design`, `taste-skill:design-taste-frontend` and the CloudAI-X `threejs-*` skills. If you do not have them, the same rules are in the design note (sections 4 to 7) and the style guide.

## Boundaries
- Always: tests first, smallest diff that passes, `docs/memory/CONVENTIONS.md`, the import rules in `frontend/tests/unit/architecture.test.ts`.
- Ask first: new dependencies, edits outside scope, a frozen type, test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, edit or import the preview, read `.env`, use Cloud or remote databases, push or merge.

## Open questions
None blocking the build.

## Commands
From the worktree root, one at a time. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/room/088D1.test.tsx tests/room/r2-076.test.tsx tests/room/r2-076-account-switch.test.tsx tests/room/r2-077.test.tsx tests/room/r2-079.test.tsx tests/app/explore-filters.test.tsx tests/app/explore-sort.test.tsx tests/app/filters.test.ts tests/app/queries.test.tsx tests/app/routing.test.tsx tests/unit/preferences.test.ts tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- e2e/088D1.spec.ts e2e/r2-076.spec.ts e2e/r2-077.spec.ts e2e/r2-079.spec.ts e2e/r2-079-focus.spec.ts e2e/flows.spec.ts --workers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
npm run dev -w frontend -- --host 127.0.0.1 --port 3000 --strictPort   # run; check the port is free first
```
Add the tests of a slice when you repair its files. `flows.spec.ts` holds the `03-explore` picture; never update that picture.

## Playwright
Screenshots at 1440×900, 1024×768, 768×1024, 375×812 and 320×568 of 2D, hall, Preview and Edit avatar. Compare with `web_hall`, `web_preview_panel`, `web_avatar_editor` and their phone pairs; `web_list` is not a target.
1. `/explore` -> set search and two filters, **3D hall** -> same results; walk, tap a table, `E` -> Preview; **List view** -> switch to Explore without losing filters or the timer; Back never traps.
2. Edit avatar on desktop and phone -> Save, Cancel, failed save, conflict from a second tab.
3. Force a WebGL failure, then reduced motion -> reach Explore, Friends and Preview by keyboard with visible focus and one of each control.

## Live check before merge (lead, once 092 is merged)
Local backend with 091 and 092, loopback only: two accounts see each other's table and name by consent, a switch to Private in a second tab removes the name and friend table at once, and Sit enters once.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), screenshots in `artifacts/screenshots/088D1/` with visual findings per width, browser and server cleanup, the performance record as a table, contract needs, open issues.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
