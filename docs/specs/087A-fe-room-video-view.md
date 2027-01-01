---
area: fe
depends_on: []
parallel_with: ["083"]
reads: [docs/agents/fe.md, docs/memory/CONVENTIONS.md, docs/specs/087-fe-room-video.md, docs/design/r3/experience.md]
---

# Spec 087A — Presentational video controls for the 2D room

## Goal
Build the approved desktop and phone call UI against controlled props. Keep it unmounted in production until 087 integrates 086. The fixture supplies sample people, timer and callbacks. No backend required.

## Acceptance criteria
- [ ] Compare against docs/design/r3/preview/screens/web_table.webp and web_table_phone.webp. Preserve the existing 2D study area. Use app components, avatar fallbacks, tokens and typography. Desktop has a dark right column, call count, named tiles with mute indicators, Join video or Leave call and distinct bottom controls.
- [ ] Phone has a timer, clearly separate room and call exits, two tiles when available, More people for overflow, Deep focus, mic, camera, plan, chat and overflow. A supplied screen takes priority for seated users. Avoid duplicate focusable controls. No overlap, clipping or horizontal scroll at 320px with long names.
- [ ] Join video emits one intent. Initially mic and camera are off. Buttons reflect confirmed props only. Show connecting with Cancel, Play audio, private Preview camera before Share camera, Share screen and reachable Stop sharing, full camera with Keep listening, retryable error and unavailable states. Leave call never invokes Leave room. Disabled controls emit nothing.
- [ ] Keep Watch count separate from participants. Only host can see viewer names and preview lock. Remove names on role change. Watch has receive-only controls, no screen content, recap or publish actions. Verify with rerenders and inspect the DOM for hidden private data.
- [ ] Keyboard operation, visible focus, meaningful state labels, live errors, reduced motion and adequate contrast. No access to devices, sockets, media SDK, stores, APIs or room provider. No sample data in application source.

## Decisions and scope
Neon designs against the two static references and existing app style guide. Apply fe-design, ui-ux-pro-max, design-taste-frontend and CloudAI-X/threejs-skills (threejs-fundamentals for composition only). Hydrogen implements through Neon. Reuse existing primitives without changing their APIs.

- May edit only new files under frontend/src/features/room/components/call/, frontend/tests/room/087A.test.tsx and frontend/tests/fixtures/087A/ (isolated HTML and TSX visual harness).
- No preview imports or edits, production routes, global styles, existing room files, mesh changes, 3D runtime, dependencies or config changes. No change to contracts. Original 087 retains all integration, behavior and live checks and will reuse these views after 086 and 087A pass.

## Tests and implementation plan
1. Establish baseline. Commit test(087A) first with failing prop, privacy, callback and accessibility tests plus the standalone fixture. Freeze all tests and fixture after red.
2. Design and implement controlled components, then run focused tests, typecheck and lint. Keep state simulations in the fixture.
3. Use Playwright to inspect the fixture at 1440, 1024, 375 and 320px. Compare side by side with both references. Exercise join, camera preview, role changes, screen, overflow, error, keyboard and both exits. Check full FE suite and frozen diff.

## Boundaries and commands
Use CodeGraph first if indexed and Ponytail. Serialize every heavy command via HEAVY_ALONE=1 bash scripts/heavy.sh. Local loopback only, no .env, installs, DB, push, merge or external design workspace. No open product decisions.

- Test with `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/room/087A.test.tsx --maxWorkers=1`. Repeat without the file filter and run npm run typecheck and npm run lint with -w frontend under the same lock.
- Serve with `npm run dev -w frontend -- --host 127.0.0.1 --port 4287 --strictPort` after checking port availability. Visit /tests/fixtures/087A/index.html on that port. Stop the fixture server after evidence capture.

## Evidence and failure semantics
Report SHAs, paths, command results, each skill contribution, Hydrogen and tester evidence, screenshots under artifacts/screenshots/087A/, reference deviations and unresolved issues. Failed gates, changed frozen files or missing visual evidence prevent PASS.
