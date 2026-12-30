---
area: fe
depends_on: []
parallel_with: ["085", "086", "087", "088A", "088C"]
reads: [docs/specs/088-fe-threejs-hall.md, docs/design/r3/README.md, docs/design/r3/experience.md, docs/design/r3/preview/README.md, frontend/docs/style-guide.md, docs/memory/CONVENTIONS.md]
---

# Spec 088B — Avatar editor and independent preview

## Goal
Deliver the independently usable avatar editor and independent preview at /tests/fixtures/088B/ alongside 088A. User approved parallel implementation and deferred device benchmarks.

## Acceptance criteria
- [ ] Match web_avatar_editor.webp and web_avatar_editor_phone.webp, hair_sheet, hair_colours and skins_seated in docs/design/r3/preview/screens/. Build a working stand-alone React editor with Skins, Clothes, Hair and Body. Show the real animated model standing and seated with an optional walk preview. Offer a usable static preview when WebGL is unavailable.
- [ ] Match eight approved skins and three colourways, academy skirt/trousers, twelve hairstyles, twelve colours and tip dye, base clothes, face, skin tone and body options. Preserve base clothes when switching a set off. Follow approved compatibility rules for hats, hood and hair. Use authored skeleton, animations and fit. Record known visual defects separately.
- [ ] AvatarAppearance fields for 088D mapping are skin (number), face (A/B/C), hair, top, topColor, bottom and bottomColor (strings), acc (string array), optional body (Slim/Regular/Broad), hairColor, tips, shoes, packColor, hatColor and set (strings), cut and way (numbers). Use the existing approved palette and wardrobe keys. Separate skin tone from outfit set.
- [ ] Test dirty draft, Cancel, Escape, retry on failed Save, double Save, stale async load and unmount. Communicate who can see the saved look. Preserve last confirmed appearance on failure. Keep controls keyboard accessible with focus visible above sticky actions.
- [ ] Load optional models on demand and dispose resources. Use /hall/ as the runtime asset base. Lead provides a private untracked copy for the fixture. Never commit those shared assets from B. Avoid duplicating the hall renderer. No persistence outside fixture state.

## Integration boundary approved for 088A–C
Each module runs in its own fixture. Only 088D will mount them together. No sibling imports or shared implementation files. React owns dialogs, focus and selected IDs. Three.js owns its canvas and frame loop. Opening a panel suspends movement. Closing it restores focus to the trigger. All action callbacks express intent. Authoritative responses determine displayed permissions, occupancy and saved appearance.

- 088A owns the hall scene, navigation and frontend/public/hall/. Use stable layout keys for geometry and opaque room IDs for app state. The adapter in 088D maps these explicitly.
- 088B exports AvatarEditor and AvatarAppearance at its public index. Inputs are value, onSave(next) returning a Promise of the confirmed appearance, and onCancel(). Follow the approved appearance format below. Keep temporary changes local.
- 088C exports HallOverlay at its public index. It accepts a React scene slot, selection by room ID, filtered tables, friends with optional permitted table references, preview and action state. Emit onSelect(roomId), onPreview(roomId), onSit(roomId), onWatch(roomId), onEditAvatar(), onViewChange(view) and onPanelChange(open). Use an explicit hall or list view. All fixture data is synthetic. No network contracts change.

## Scope and decisions
May edit only frontend/src/features/hall-avatar/, frontend/tests/fixtures/088B/, frontend/tests/unit/088B.test.tsx, frontend/tests/unit/088B-review.test.tsx (regressions requested by the lead, frozen at 94ffc63) and artifacts/screenshots/088B/. Use the existing Study lamp components and tokens. No production wiring, edits or imports of preview, external design workspace, new dependencies, backend, media, app routes, other tests, memory or contracts. No Cloud, dotenv, remote DB, installs, merge or push.

## Tests and verification
1. Neon xhigh writes meaningful failing tests first. Commit test(088B) and freeze. Use fe-design, ui-ux-pro-max, design-taste-frontend and relevant CloudAI-X Three.js skills. Hydrogen high implements via swarm. Compare baseline and final typecheck for known unrelated legacy media issues. No new errors.
2. Run the following from the worktree root. Use a free loopback port and serialize all heavy work across worktrees.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088B.test.tsx tests/unit/088B-review.test.tsx --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=1
npm run dev -w frontend -- --host 127.0.0.1 --port 3189 --strictPort
```
3. Playwright checks each acceptance flow, keyboard and touch at 320, 375, 1024 and 1440 px. Capture screenshots under artifacts/screenshots/088B/. Compare side by side to approved screens, correct visual discrepancies, close owned servers and browser sessions.

## Evidence and failure semantics
Report base, red and candidate SHAs, frozen diff, worker outputs, commands and counts, launch instructions, screenshots, limitations and cleanup. Any unverified required behavior, new failure or changed frozen test blocks acceptance. Independent Astra PASS before merge.
