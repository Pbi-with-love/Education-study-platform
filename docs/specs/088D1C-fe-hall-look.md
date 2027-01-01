---
area: fe
depends_on: ["088A", "088B"]
parallel_with: ["088D1A", "088D1B"]
reads: [docs/design/r3/integration.md, docs/memory/CONVENTIONS.md, frontend/docs/style-guide.md]
---

# Spec 088D1C — The saved look in the hall

## Goal
Draw the learner's saved outfit, hair and hair tips in the hall, and keep an unsaved editor draft when a refresh arrives. Merges after review.

## Acceptance criteria
Background: design note section 4, last two rows of "What in the delivered code does not fit", and section 8.
- [ ] `createAvatar(look)` keeps its signature. It returns an avatar at once in the near look, then swaps in the outfit, hair pack and tips when the files arrive, unless it was disposed.
- [ ] Packs load only when a look needs them, each file at most once per factory. A failed pack keeps the near look and does not break the scene. Everything loaded is released on dispose, including a pack that arrives after it.
- [ ] Skins, colourways, hair rules and hidden base clothes match what the 088B editor shows for the same look. Pose, walking, light and the far version keep working after the swap.
- [ ] `loadAvatarFactory` also accepts a promise of the world: downloads start at once and building waits for the world. Today's call still works.
- [ ] `AvatarEditor` takes a new `value` only when nothing is unsaved. A refresh or a failed save keeps the draft; Cancel returns to the newest confirmed look.

## Decisions (Opus's call, override if wrong)
- The rules for parts, swaps and tips already exist in `features/hall-avatar`. Share them through its `index.ts` rather than writing them twice, and never load three.js by importing that index.
- The early download is prepared here and switched on by 088D1, because `sceneRuntime.ts` belongs to 088D1A.

## Scope
- May edit: `frontend/src/features/hall/avatarLoader.ts`; `frontend/src/features/hall-avatar/**`; `frontend/tests/unit/088D1C.test.tsx`; `artifacts/screenshots/088D1C/`.
- Must not touch: everything else, in particular the other files in `features/hall/`.
- Existing Explore, r2-076, r2-077, r2-079 and 088A, 088B, 088C tests stay unedited. No mock or sample data in `src/`; fakes live in tests, fixtures and `frontend/e2e/helpers/`.
- Tables: take anchors from `AnchorId`, the layout data (`places.tables`, `places.seats`) or the response. New code never assumes 8 tables. More halls are designed separately and are not part of this spec.

## Tests
Commit `test(088D1C)` red first, then freeze. Section 9, D1c: outfit, hair pack and tips are drawn; a failed pack keeps the near look; a refresh or a failed save keeps the draft. Add: a pack arriving after dispose changes nothing.

## Contract changes
None.

## Quality bar
- Order of authority: `frontend/docs/style-guide.md` (Study lamp) first, then the design note, then the approved preview in `docs/design/r3/preview/screens/`. The preview guides the look; exact pixels are not required.
- Follow the skills `ui-ux-pro-max:design`, `taste-skill:design-taste-frontend` and the CloudAI-X `threejs-*` skills. If you do not have them, the same rules are in the design note (sections 4 to 7) and the style guide.

## Boundaries
- Always: tests first, smallest diff that passes, `docs/memory/CONVENTIONS.md`, the import rules in `frontend/tests/unit/architecture.test.ts`.
- Ask first: new dependencies, edits outside scope, a frozen type, test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, edit or import the preview, read `.env`, use Cloud or remote databases, push or merge.

## Open questions
None.

## Commands
From the worktree root, one at a time. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088D1C.test.tsx tests/unit/088A.test.ts tests/unit/088A-review.test.tsx tests/unit/088B.test.tsx tests/unit/088B-review.test.tsx tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
npm run dev -w frontend -- --host 127.0.0.1 --port 3192 --strictPort   # run; check the port is free first
```

## Playwright
Screenshots at 1440×900, 1024×768, 768×1024, 375×812 and 320×568.
1. http://127.0.0.1:3192/tests/fixtures/088B/ -> change skin, hair and tips, Save, Cancel -> as before.
2. The hall with a saved outfit, a hair pack and tips, standing and walking. The 088A fixture always uses its own avatar, so use an uncommitted scratch page and delete it afterwards. Compare with `skins_sheet`, `hair_sheet` and `hair_colours`.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), screenshots in `artifacts/screenshots/088D1C/` with visual findings per width, browser and server cleanup, contract needs, open issues.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
