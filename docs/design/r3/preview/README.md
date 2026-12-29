# Approved 3D preview (reference)

Snapshot of 2026-12-29: the hall, table, avatars and interface the user approved, plus Shift to walk faster (added afterwards, not yet approved). Skins and new hairstyles are still being designed and are not here.

This is a design prototype with fake data. Use it to compare looks and behaviour, and as the source for the 3D code in step 3 of the [plan](../README.md). Do not import it from the app, and do not edit it. The working copy is `~/Documents/Anh_Tai/nexus-r3-design/`, where the Blender scripts and NOTES.md also live.

| Path | What |
|---|---|
| `screens/` | What the page must look like, laptop and `_phone`; `_clean` is without interface |
| `preview/src/scene.js`, `world.js`, `nav.js` | Scene, walking, camera, collisions |
| `preview/src/avatar.js`, `outfit.js` | People, clips, clothes |
| `preview/src/ui.js`, `ui.css` | Interface: rebuild it with the app's React components |
| `preview/src/cast.json` | Fake tables and people, to be replaced by the API |
| `glb/` | Models, baked light, palette |

Run: `cd preview && npm ci && node serve.mjs 4180`, then http://127.0.0.1:4180/preview/ (port 4173 belongs to the design copy). Checks: `node tests/flow.mjs` (writes pictures to `tmp/`: delete it, do not commit it).

In the app: three.js runs inside one React component with its own frame loop. Positions of walking people go straight to the scene, not through React state. Free everything when leaving the page, and load the 3D part only when it is opened.
