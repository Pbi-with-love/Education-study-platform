---
area: fe
depends_on: ["087", "088A", "088B", "088C"]
parallel_with: []
reads: [docs/design/r3/integration.md, docs/design/r3/README.md, docs/design/r3/experience.md, docs/design/r3/preview/README.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, frontend/docs/style-guide.md]
---

# Spec 088 — Three.js hall and seated study in React

**Integration plan.** The user approved step 3 after 087 and deferred physical benchmarks until after integration. These measurements remain outstanding. This decision supersedes the earlier timing in the step 3 contract. Opus leads and signs off visuals; the design is docs/design/r3/integration.md. Dispatch Antigravity Hydrogen directly with `--model gemini-4-hydrogen --effort medium`. No Neon or nested delegation. Use the approved production assets and plan v2.

## Goal
Find a real table in the library, preview it, sit down and keep studying across 3D and List view. Walking is local in step 3. Other people appear only from authorized seated data. Networked walking belongs to step 4.

088D is the planned integration of 088A, 088B and 088C. Use the public component boundaries in the B and C specs. Their separate fixtures may proceed in parallel.

## Verification gates
- Record the approved scene revision, device models, OS, browser, viewport, cold transfer and frame-time distribution on a mid-range Android phone and an integrated-graphics laptop with 24 simulated avatars. Each must meet p95 frame time ≤33 ms and initial transfer ≤4 MB. Measure both devices again after integration. If either misses, reduce detail and remeasure before claiming the benchmark passed. No desktop emulation substitute.
- Confirm 087 cutover, the app asset source and dependency approval before installation. See 088A for the approved isolated implementation.

## Acceptance criteria
- [ ] Open the hall from Explore. Keep search, filters, selected table and Quick study in the existing React flow. Preview says that entering a table ends a running Quick study. Load the scene on demand. 2D opens first and loads no renderer or GLBs. A failed load, unsupported WebGL or context loss leaves the full Explore page usable with focus on the selected result or search. Never force a return to 3D.
- [ ] Match the approved hall composition, warm baked light, green carpet, arched doorway, reading lamps and trailing camera. Keep the avatar in the lower third. Prevent clipping through shelves, tables and walls. Support focused WASD/arrows, Shift (1.6 to 2.8 m/s), click-to-walk, drag, Recenter, E to preview and slash to search. On touch use tap-to-walk, joystick, full-deflection fast movement, swipe and View buttons. Stop movement on blur, hidden tab or modal. Typing never walks. Restore focus after Save, Cancel and Escape.
- [ ] Share the existing filtered room query between views, deduplicate IDs across pages and fetch preview only for the current selection. Ignore late responses. Never render history as public occupancy or infer names from counts. No fake people, per-table polling or coordinate persistence. Show neutral occupancy only where authorized. Hide Watch presence and private/group activity from the hall.
- [ ] Preview uses current server permissions. A null preview clears stale details. Sit and Watch use the existing room flow. Handle a full table, conflicting tab, denial, closure and lost connection without a phantom seat. Do not animate a confirmed seat until the matching room snapshot. Measure from Sit activation to the corresponding accepted snapshot, report sample count, p95 ≤2 s and failures separately. Watch takes no seat and retains the current default. Keep host-only viewer names and counts for others.
- [ ] Switch views while seated or watching without remounting RoomProvider, sending a new join, changing authority or interrupting chat drafts, timer, seat, call or sharing. Use 087 controls. No capture on entering the hall or switching views. Restore 2D in place on rendering failure. Leave remains reachable with a soft keyboard.
- [ ] Match Edit avatar on desktop and phone. Preserve Skins, Clothes, Hair and Body, eight approved skins and their variants, twelve hairstyles and twelve colours including tips. Load variants on demand. Show standing, seated and static 2D previews. Save only confirmed choices, retain the draft on failure, discard on Cancel and expose only permitted appearance data. Keep My desk's six owned-object slots separate from seats.
- [ ] Use Study lamp components and tokens for all controls. DOM controls support keyboard, visible focus, screen readers and reduced motion. Provide List access without canvas interaction. Prefer List for reduced motion and offer a fixed camera with instant transitions. Use 2 px focus rings, text contrast ≥4.5:1 and control contrast ≥3:1. Announce phase, error and reconnect events once. Targets ≥44×44 px with 8 px separation. No horizontal overflow. At 375×812 the first room title on Explore is visible without scrolling (r2-079 unedited).

- [ ] Keep Tables and Friends search separate. Never send a friend query to public room search or store it in a URL. Show a seated name only when both the person and table allow public discovery. On lost visibility, clear labels and friend locations across views and tabs. A missing permission never implies consent.
- [ ] When the last seat goes, keep Preview open, announce “That seat was taken”, refresh once and offer other tables or Watch if permitted. Never switch roles automatically. Require Leave before changing tables. Keep private invite access distinct from Watch media.
- [ ] Use the full stage in 3D while keeping app navigation reachable through Nexus. The 2D view is the unchanged Explore page with its navigation. Panels dim the scene only below 1024 px. Use the app Dialog and Sheet for focus containment and return. Hide movement controls behind open panels and keep focused fields above sticky Save and Cancel controls. Provide non-drag alternatives for turning and resetting the camera.

## Decisions and implementation sequence
1. Keep AppShell and StudyRoom as owners of room lifetime. Cross feature boundaries only through public index.ts exports. Share Explore selection and room state with a lazy React scene boundary. Maintain one canvas and one frame loop. Keep animation, camera and movement out of React render state. Use elapsed time and reset the clock after suspension.
2. Load approved production GLBs and compressed textures through a versioned asset manifest. Ignore stale loads after unmount. Size the renderer from its container with ResizeObserver. Pause rendering when hidden. Release animation frames, observers, input handlers, mixers, textures, materials, geometries and renderer on exit. Verify mount, unmount and remount without duplicate resources.
3. Rebuild overlays with the app components and semantic tokens. Keep preview CSS and scripts out of the bundle. Match approved references under docs/design/r3/preview/screens/ including web_hall, web_avatar_editor and web_table with phone pairs, web_preview_panel, skins_seated, hair_sheet and hair_colours. web_list is not a target; the 2D view is Explore. Record deviations separately from the known hair and jacket issues in preview/README.md.
4. Keep 2D fully usable throughout. Run the same discovery, seat and recovery cases with WebGL unavailable.

## Scope
- Proposed edits after approval under frontend/src/app/layout.tsx (stage layout only), frontend/src/features/{hall,hall-overlay,hall-avatar,hall-integration,live}/, frontend/src/features/explore/, frontend/src/services/, frontend/src/lib/preferences.ts, frontend/src/components/layout/Sidebar.tsx, frontend/src/pages/Explore.tsx, frontend/src/pages/StudyRoom.tsx, frontend/src/features/room/components/, frontend/public/hall/ and the tests below. Coordinate dependency manifests and lockfile separately. Each slice spec lists its exact files.
- No direct imports from or edits to preview, external design workspace, prototype cast, media transport, backend, migrations, Colyseus, new cache, gateway or ticket queue.

## Integration sequence

Use the reviewed step 3 contract in docs/memory/CONTRACTS.md. Wire schemas (089), preference storage and stamps (090), transactional seats (091) and scoped projections (092) must pass before 088D1, 088D2 or 088D3 merges. Building and testing the slices on fakes does not wait for them.

Slices, files and order: section 8 of the design note. At most two FE builders at a time: 088D1A + 088D1B, then 088D1C, then 088D1 + 088D3A, then 088D2, then 088D3. 088D1A, 088D1B, 088D1C and 088D3A may merge after review.

- [088D1A](088D1A-fe-hall-stage.md): scene and overlay joined, driven by props.
- [088D1B](088D1B-fe-hall-data.md): seating, Friends, preferences and sync.
- [088D1C](088D1C-fe-hall-look.md): the saved look in the hall and the editor draft.
- [088D3A](088D3A-fe-seated-scene.md): one table with seated people, on fixtures.

1. [088D1](088D1-fe-hall-discovery.md) keeps one Explore page and one source of selection and filter state. A separate hall route would split navigation history and complicate Quick Study. Use the existing overlay for controls and the scene for movement and projection. The compact phone sheet replaces the desktop side panel. A failed scene keeps search, Friends and Preview working and offers Explore.
2. [088D2](088D2-fe-hall-entry.md) connects Preview to the existing room pipeline. Keep pending entry distinct from a confirmed seat. The first-seat disclosure offers Public and Private. Absent confirmation keeps names hidden. A lost race returns to the same Preview with current capacity.
3. [088D3](088D3-fe-seated-stage.md) keeps the study shell mounted. Replace only the central stage to prevent a second call or a lost draft. All chairs remain available through 2D even when only six have authored transforms.

Each slice owns its tests and commands below its linked spec. Use ui-ux-pro-max, design-taste-frontend and relevant CloudAI-X Three.js skills. Preserve the approved preview composition. Verify live locally after the dependency gates.

Run the frontend build after the three slices and verify the combined flows below.

## Playwright and evidence
Use isolated loopback services and verified free ports. Never read dotenv files, use remote stores or touch demo ports. Close owned browser sessions per _shared.
1. /explore → search → Preview → Sit → /rooms/:roomId → List → 3D → Leave. Confirm a single join, snapshot timing, uninterrupted timer and call.
2. Repeat with Watch, a last-seat race, restricted preview and a room becoming private. Inspect DOM and scene labels for stale names.
3. Edit avatar → Cancel, failed Save, successful Save → walk and sit. Test keyboard and touch, long names and reduced motion.
4. Fail a GLB load, lose the graphics context mid-call and repeat navigation. Verify recovery, resource cleanup and a complete 2D session.
5. Change visibility in a second tab while the first has Friends open. Check that the selected location disappears from search, scene and accessibility tree. Verify the friend query never appears in navigation history.

Report exact base, red and candidate SHAs, frozen diff, worker results, commands and counts, device traces, cold network totals and screenshots at 320, 375, 768, 1024 and 1440 px in artifacts/screenshots/088/. Failed checks, privacy or session loss, missing evidence or changed frozen tests block acceptance. Require reviewer PASS before merge.
