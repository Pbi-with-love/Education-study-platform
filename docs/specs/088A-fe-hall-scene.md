---
area: fe
depends_on: []
parallel_with: ["085", "086", "087"]
reads: [docs/specs/088-fe-threejs-hall.md, docs/design/r3/README.md, docs/design/r3/experience.md, docs/design/r3/preview/README.md, frontend/docs/style-guide.md]
---

# Spec 088A — Walkable Reading Hall

## Goal
User approved immediate isolated React implementation before device measurement. Defer real-device benchmarks. Provide a locally playable hall at /tests/fixtures/088A/ with the production scene component and a neutral local avatar. Keep app integration in 088.

## Acceptance criteria
- [ ] Match approved web_hall and web_hall_phone framing, warm baked light, green lamps, carpet, upper stacks and avatar scale. Preserve authored lighting, probes, environment, animation clips and colour. Compare clean references for the scene. No fake live presence.
- [ ] Walk locally with focused WASD/arrows at 1.6 m/s, Shift at 2.8 m/s, click or tap to walk, drag or swipe to turn, recenter and accessible turn buttons. Phone joystick supports full-speed movement. Avoid obstacles and camera clipping. Stop input on blur, hide or focus transfer. Respect reduced motion.
- [ ] Size to the container, pause on hide, dispose resources on remount and exit, prevent stale load callbacks and duplicate frame loops. Show accessible loading, error, retry and 2D exit paths. Keep controls keyboard and touch accessible at 320px.
- [ ] No changes to application routing, room state, live media, backend or avatar editor. No benchmark gate for this isolated work. Do not claim real-device performance.

## Decisions and scope
Use a lazy Three.js r188 scene inside React. Adapt the approved Blender assets into frontend/public/hall/ as production copies and implement the scene under frontend/src/features/hall/ with public index.ts. Never import from or edit the design preview. Keep UI in app components and style tokens. Use local sample layout only. No external design workspace. No new contracts.
May edit only those paths, frontend/tests/fixtures/088A/, frontend/tests/unit/088A.test.ts and artifacts/screenshots/088A/. Lead owns frontend/package.json and package-lock.json. No other installs.

## Tests and verification
1. Neon writes deterministic red tests for navigation, movement, timing, input reset and scene lifecycle. Commit test(088A) then freeze. Use fe-design, ui-ux-pro-max, design-taste-frontend and CloudAI-X Three.js skills. Hydrogen implements in disjoint files.
2. Run focused tests, FE typecheck and lint, then full FE tests serially. Use HEAVY_ALONE=1 bash scripts/heavy.sh for each heavy job.
3. Use a free loopback port and the Vite fixture. Playwright verifies actual rendered geometry, walk, Shift, click, touch, resize, context failure, recovery and remount. Record desktop and phone screenshots, compare with approved screens and fix material discrepancies. Check 320, 375, 1024 and 1440 widths. Close owned browser sessions and server.

## Commands
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088A.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=1
npm run dev -w frontend -- --host 127.0.0.1 --port 3188 --strictPort
```

## Evidence
Report exact SHAs, frozen diff, worker results, screenshot paths, visual deviations, cleanup and limitations. Failed checks and missing evidence block merge. No push, dotenv, Cloud or remote DB.
