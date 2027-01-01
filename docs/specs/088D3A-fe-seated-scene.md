---
area: fe
depends_on: ["088D1A", "088D1C"]
parallel_with: ["088D1"]
reads:
  - docs/design/r3/integration.md § Scene controller
  - docs/design/r3/integration.md § Data mapping
  - docs/design/r3/integration.md § 5. States
  - docs/design/r3/integration.md § 7. Performance and loading order
  - docs/memory/CONTRACTS.md § room:snapshot, room:join ack and room:seating
  - docs/memory/CONVENTIONS.md
  - frontend/docs/style-guide.md
---

# Spec 088D3A — Seated scene for one table

## Goal
A standalone scene of one hall table with its seated people in their own looks, driven by `RoomSeating` fixtures. 088D3 mounts it in the live room later. Merges after review; needs neither 091 nor 092.

## Acceptance criteria
- [ ] `HallTableScene` in `features/hall/table/` is exported by one line in `features/hall/index.ts` and loads three.js only when it mounts.
- [ ] Each connected person sits on the chair of their `seatId`, in the saved look, with the approved seated clip. The chair index is the seat's zero-based index; a seat past the chairs the layout has for that anchor draws nobody (the 2D roster shows them).
- [ ] A newer `seating` adds, moves, redresses or removes only what changed, without a new renderer. `seating: null` clears every person at once. Nobody is invented, and no name is drawn in the scene.
- [ ] Framing and light follow `web_table_clean.webp` and `web_table_phone_clean.webp`. The table keeps its plate with the room title, or stays blank without one.
- [ ] Sizes to its container, pauses when hidden, reports loading, ready, failure, lost context and missing WebGL to its parent, and releases everything on unmount. Mounting twice leaves one renderer. Reduced motion: fixed camera and still pose.

## Decisions (Opus's call, override if wrong)
- Props, because the note leaves them open and 088D3 is the only user:
```ts
type HallTableSceneProps = {
  anchorId: AnchorId; title: string; seating: RoomSeating | null; reducedMotion: boolean;
  onPhaseChange(phase: HallPhase, errorMessage?: string): void;
};
```
- No buttons, text or error card inside the scene: 088D3 has the room's own controls and falls back to 2D.
- A person with `connected: false` is not drawn, as in the 2D roster of people present.
- Reuse the world and avatar loaders of `features/hall`; no second loader or copied asset.

## Scope
- May edit: `frontend/src/features/hall/table/**` (new); one export line in `frontend/src/features/hall/index.ts`; `frontend/tests/unit/088D3A.test.tsx`; `frontend/tests/fixtures/088D3A/**`; `artifacts/screenshots/088D3A/`.
- Must not touch: every other file in `features/hall/` (088D1 may be repairing them at the same time) and everything else.
- Existing Explore, r2-076, r2-077, r2-079 and 088A, 088B, 088C tests stay unedited. No mock or sample data in `src/`; fakes live in tests, fixtures and `frontend/e2e/helpers/`.
- Tables: take anchors from `AnchorId`, the layout data (`places.tables`, `places.seats`) or the response. New code never assumes 8 tables. More halls are designed separately and are not part of this spec.

## Tests
Commit `test(088D3A)` red first, then freeze. Section 9, D3a: people sit on the chairs of their `seatId`; seats past the chairs draw nobody; mounting twice leaves one renderer. Add: `seating: null` clears everyone, and an update keeps the renderer.

## Contract changes
None. Uses the `RoomSeating` type of 089.

## Quality bar
- Order of authority: `frontend/docs/style-guide.md` (Study lamp) first, then the design note, then the approved preview in `docs/design/r3/preview/screens/`. The preview guides the look; exact pixels are not required.
- The design note and the style guide already carry the rules of the design and `threejs-*` skills. Load one such skill only when a step is not covered there.

## Boundaries
- Always: tests first, smallest diff that passes, `docs/memory/CONVENTIONS.md`, the import rules in `frontend/tests/unit/architecture.test.ts`.
- Ask first: new dependencies, edits outside scope, a frozen type, test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, edit or import the preview, read `.env`, use Cloud or remote databases, push or merge.

## Open questions
None.

## Commands
From the worktree root, one at a time. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088D3A.test.tsx tests/unit/088A.test.ts tests/unit/088A-review.test.tsx tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
npm run dev -w frontend -- --host 127.0.0.1 --port 3193 --strictPort   # run; check the port is free first
```

## Playwright
Fixture: http://127.0.0.1:3193/tests/fixtures/088D3A/. Screenshots at 1440×900, 1024×768, 768×1024, 375×812 and 320×568.
1. Empty table, one person, all chairs taken, one seat past the chairs -> only the right chairs are filled.
2. Change a look, move and remove a person, set `seating: null` -> updates in place.
3. Remount, resize, hide the tab, lose the context, reduced motion -> one renderer, phases reported.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), screenshots in `artifacts/screenshots/088D3A/` with visual findings per width, browser and server cleanup, contract needs, open issues.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
