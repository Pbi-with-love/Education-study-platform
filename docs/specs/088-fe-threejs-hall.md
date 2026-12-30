---
area: fe
depends_on: ["087", "088A", "088B", "088C"]
parallel_with: []
reads: [docs/design/r3/README.md, docs/design/r3/experience.md, docs/design/r3/preview/README.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, frontend/docs/style-guide.md]
---

# Spec 088 — Three.js hall and seated study in React

**Integration draft.** User authorized isolated 088A implementation now and deferred step 1 measurement. The following gates apply to full integration only. The user approved preparation alongside LiveKit. Runtime work requires step 1 and step 2 acceptance, resolved contract dependencies below and explicit step 3 approval. Plan v2 governs. Step 0 includes the approved avatar update.

## Goal
Find a real table in the library, preview it, sit down and keep studying across 3D and List view. Walking is local in step 3. Other people appear only from authorized seated data. Networked walking belongs to step 4.

088D is the planned integration of 088A, 088B and 088C. Use the public component boundaries in the B and C specs. Their separate fixtures may proceed in parallel.

## Entry gates
- Record the approved scene revision, device models, OS, browser, viewport, cold transfer and frame-time distribution on a mid-range Android phone and an integrated-graphics laptop with 24 simulated avatars. Each must meet p95 frame time ≤33 ms and initial transfer ≤4 MB. Measure both devices again after integration. If either misses, reduce detail and remeasure before proceeding. No desktop emulation substitute.
- Confirm 087 cutover, the app asset source and dependency approval before installation. See 088A for the approved isolated implementation.

## Acceptance criteria
- [ ] Open the hall from Explore. Keep search, filters, selected table and Quick study in the existing React flow. Warn before opening Preview if navigation ends Quick study. Load the scene on demand. A saved List preference loads no renderer or GLBs. A failed load, unsupported WebGL or context loss leaves a usable List with focus on the selected result or search. Never force a return to 3D.
- [ ] Match the approved hall composition, warm baked light, green carpet, arched doorway, reading lamps and trailing camera. Keep the avatar in the lower third. Prevent clipping through shelves, tables and walls. Support focused WASD/arrows, Shift (1.6 to 2.8 m/s), click-to-walk, drag, Recenter, E to preview and slash to search. On touch use tap-to-walk, joystick, full-deflection fast movement, swipe and View buttons. Stop movement on blur, hidden tab or modal. Typing never walks. Restore focus after Save, Cancel and Escape.
- [ ] Share the existing filtered room query between views, deduplicate IDs across pages and fetch preview only for the current selection. Ignore late responses. Never render history as public occupancy or infer names from counts. No fake people, per-table polling or coordinate persistence. Show neutral occupancy only where authorized. Hide Watch presence and private/group activity from the hall.
- [ ] Preview uses current server permissions. A null preview clears stale details. Sit and Watch use the existing room flow. Handle a full table, conflicting tab, denial, closure and lost connection without a phantom seat. Do not animate a confirmed seat until the matching room snapshot. Measure from Sit activation to the corresponding accepted snapshot, report sample count, p95 ≤2 s and failures separately. Watch takes no seat and retains the current default. Keep host-only viewer names and counts for others.
- [ ] Switch views while seated or watching without remounting RoomProvider, sending a new join, changing authority or interrupting chat drafts, timer, seat, call or sharing. Use 087 controls. No capture on entering the hall or switching views. Restore 2D in place on rendering failure. Leave remains reachable with a soft keyboard.
- [ ] Match Edit avatar on desktop and phone. Preserve Skins, Clothes, Hair and Body, eight approved skins and their variants, twelve hairstyles and twelve colours including tips. Load variants on demand. Show standing, seated and static 2D previews. Save only confirmed choices, retain the draft on failure, discard on Cancel and expose only permitted appearance data. Keep My desk's six owned-object slots separate from seats.
- [ ] Use Study lamp components and tokens for all controls. DOM controls support keyboard, visible focus, screen readers and reduced motion. Provide List access without canvas interaction. Prefer List for reduced motion and offer a fixed camera with instant transitions. Use 2 px focus rings, text contrast ≥4.5:1 and control contrast ≥3:1. Announce phase, error and reconnect events once. Targets ≥44×44 px with 8 px separation. No horizontal overflow. At 375×812 the first list title is visible without scrolling.

- [ ] Keep Tables and Friends search separate. Never send a friend query to public room search or store it in a URL. Show a seated name only when both the person and table allow public discovery. On lost visibility, clear labels and friend locations across views and tabs. A missing permission never implies consent.
- [ ] When the last seat goes, keep Preview open, announce “That seat was taken”, refresh once and offer other tables or Watch if permitted. Never switch roles automatically. Require Leave before changing tables. Keep private invite access distinct from Watch media.
- [ ] Use the full stage in 3D while keeping app navigation reachable through Nexus. Keep existing navigation in List. Use the app Dialog and Sheet for focus containment and return. Hide movement controls behind open panels and keep focused fields above sticky Save and Cancel controls. Provide non-drag alternatives for turning and resetting the camera.

## Decisions and implementation sequence
1. Keep AppShell and StudyRoom as owners of room lifetime. Cross feature boundaries only through public index.ts exports. Share Explore selection and room state with a lazy React scene boundary. Maintain one canvas and one frame loop. Keep animation, camera and movement out of React render state. Use elapsed time and reset the clock after suspension.
2. Load approved production GLBs and compressed textures through a versioned asset manifest. Ignore stale loads after unmount. Size the renderer from its container with ResizeObserver. Pause rendering when hidden. Release animation frames, observers, input handlers, mixers, textures, materials, geometries and renderer on exit. Verify mount, unmount and remount without duplicate resources.
3. Rebuild overlays with the app components and semantic tokens. Keep preview CSS and scripts out of the bundle. Match approved references under docs/design/r3/preview/screens/ including web_hall, web_list, web_avatar_editor and web_table with phone pairs, web_preview_panel, skins_seated, hair_sheet and hair_colours. Record deviations separately from the known hair and jacket issues in preview/README.md.
4. Keep 2D fully usable throughout. Run the same discovery, seat and recovery cases with WebGL unavailable.

## Scope
- Proposed edits after approval under frontend/src/app/layout.tsx (stage layout only), frontend/src/features/hall/, frontend/src/features/explore/, frontend/src/pages/Explore.tsx, frontend/src/pages/StudyRoom.tsx, frontend/src/features/room/components/, frontend/public/hall/ and the tests below. Coordinate dependency manifests and lockfile separately with Astra.
- No direct imports from or edits to preview, external design workspace, prototype cast, media transport, backend, migrations, Colyseus, new cache, gateway or ticket queue.

## Contract changes and open questions
No API changes in this draft. Recheck CONTRACTS after 087. GET /api/rooms supplies discovery and counts. GET /api/rooms/:slugOrId/preview supplies join and silent permissions and limited details. Neither establishes public chair assignments. Use room:snapshot only within the authorized room.
- Before implementation confirm the server source for stable public table placement, privacy-filtered seated appearance, seat assignment and updates. Never fan out private snapshots into Explore. If missing, spec the backend contract separately before wiring these features.
- Verify the authorized friend-location source, visibility invalidation across tabs and single-seat enforcement before enabling those flows. Keep existing defaults until a policy change is approved.
- Confirm how outfit choices persist across devices and which catalog maps approved GLBs to saved choices. Do not overload the profile image field. Confirm production asset delivery outside the reference folder and the approved Three.js dependency.

## Tests and commands after approval
Neon commits failing tests first in frontend/tests/unit/088.test.ts and frontend/e2e/088-hall.spec.ts. Include frontend/playwright.088.config.ts in the red commit, extending the existing configuration with isolated baseURL, webServer command and URL on 127.0.0.1 port 3188 and API on port 4188. Check both ports first. Freeze the tests and configuration. Exercise stale loads, input focus, visibility, cleanup, permission changes and snapshot matching with deterministic fixtures. Apply fe-design, ui-ux-pro-max, design-taste-frontend and CloudAI-X Three.js skills before Hydrogen implementation. Verify live locally after the dependency gates.

```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run build -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.088.config.ts e2e/088-hall.spec.ts --workers=1
```

## Playwright and evidence
Use isolated loopback services and verified free ports. Never read dotenv files, use remote stores or touch demo ports. Close owned browser sessions per _shared.
1. /explore → search → Preview → Sit → /rooms/:roomId → List → 3D → Leave. Confirm a single join, snapshot timing, uninterrupted timer and call.
2. Repeat with Watch, a last-seat race, restricted preview and a room becoming private. Inspect DOM and scene labels for stale names.
3. Edit avatar → Cancel, failed Save, successful Save → walk and sit. Test keyboard and touch, long names and reduced motion.
4. Fail a GLB load, lose the graphics context mid-call and repeat navigation. Verify recovery, resource cleanup and a complete 2D session.
5. Change visibility in a second tab while the first has Friends open. Check that the selected location disappears from search, scene and accessibility tree. Verify the friend query never appears in navigation history.

Report exact base, red and candidate SHAs, frozen diff, worker results, commands and counts, device traces, cold network totals and screenshots at 320, 375, 768, 1024 and 1440 px in artifacts/screenshots/088/. Failed checks, privacy or session loss, missing evidence or changed frozen tests block acceptance. Require fresh Astra PASS before merge.
