---
area: fe
depends_on: []
parallel_with: ["085", "086", "087", "088A", "088B"]
reads: [docs/specs/088-fe-threejs-hall.md, docs/design/r3/README.md, docs/design/r3/experience.md, docs/design/r3/preview/README.md, frontend/docs/style-guide.md, docs/memory/CONVENTIONS.md]
---

# Spec 088C — Hall controls, discovery and table preview

## Goal
Deliver the independently usable hall controls, discovery and table preview at /tests/fixtures/088C/ alongside 088A. User approved parallel implementation and deferred device benchmarks.

## Acceptance criteria
- [ ] Match web_hall, web_hall_phone, web_list, web_list_phone and web_preview_panel under docs/design/r3/preview/screens/. Use an injected scene slot and a local fixture backdrop. Rebuild all controls with app components. No captured UI as implementation. Include Nexus navigation, search, Friends, avatar entry, selected table and view controls. Keep the centre clear for movement.
- [ ] Preserve selection and filters across List and hall. Separate table and friend search. Include empty, pending, retry and stale out-of-order results. Only show an authorized public table for a visible friend. Immediately remove stale names and locations when a permission disappears. Never put friend queries into URLs. No real names or backend requests.
- [ ] Desktop side panel and phone bottom sheet show table details, availability, timer, privacy information and mic/camera off. Sit down and Watch silently depend on explicit independent permissions. Preserve current Watch defaults. Only the host sees viewer names. Handle preview unavailable, in-progress, room full, last-seat loss, denied and closed states. Never silently change role or claim a seat. Keep Leave before switching tables.
- [ ] Test keyboard search, Escape, dialog focus return, reduced motion, long names, soft keyboard and touch targets. At 375×812 the first list title appears before scrolling. Avoid duplicate controls over a scene. Exercise Edit avatar through a callback only. No avatar editor or renderer in C.

## Integration boundary approved for 088A–C
Each module runs in its own fixture. Only 088D will mount them together. No sibling imports or shared implementation files. React owns dialogs, focus and selected IDs. Three.js owns its canvas and frame loop. Opening a panel suspends movement. Closing it restores focus to the trigger. All action callbacks express intent. Authoritative responses determine displayed permissions, occupancy and saved appearance.

- 088A owns the hall scene, navigation and frontend/public/hall/. Use stable layout keys for geometry and opaque room IDs for app state. The adapter in 088D maps these explicitly.
- 088B exports AvatarEditor and AvatarAppearance at its public index. Inputs are value, onSave(next) returning a Promise of the confirmed appearance, and onCancel(). Follow the approved appearance format below. Keep temporary changes local.
- 088C exports HallOverlay at its public index. It accepts a React scene slot, selection by room ID, filtered tables, friends with optional permitted table references, preview and action state. Emit onSelect(roomId), onPreview(roomId), onSit(roomId), onWatch(roomId), onEditAvatar(), onViewChange(view) and onPanelChange(open). Use an explicit hall or list view. All fixture data is synthetic. No network contracts change.

## Scope and decisions
May edit only frontend/src/features/hall-overlay/, frontend/tests/fixtures/088C/, frontend/tests/unit/088C.test.tsx, frontend/tests/unit/088C-review.test.tsx (regressions requested by the lead, frozen at cdce39c) and artifacts/screenshots/088C/. Use the existing Study lamp components and tokens. No production wiring, edits or imports of preview, external design workspace, new dependencies, backend, media, app routes, other tests, memory or contracts. No Cloud, dotenv, remote DB, installs, merge or push.

## Tests and verification
1. Neon xhigh writes meaningful failing tests first. Commit test(088C) and freeze. Use fe-design, ui-ux-pro-max, design-taste-frontend and relevant CloudAI-X Three.js skills. Hydrogen high implements via swarm. Compare baseline and final typecheck for known unrelated legacy media issues. No new errors.
2. Run the following from the worktree root. Use a free loopback port and serialize all heavy work across worktrees.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088C.test.tsx tests/unit/088C-review.test.tsx --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=1
npm run dev -w frontend -- --host 127.0.0.1 --port 3190 --strictPort
```
3. Playwright checks each acceptance flow, keyboard and touch at 320, 375, 1024 and 1440 px. Capture screenshots under artifacts/screenshots/088C/. Compare side by side to approved screens, correct visual discrepancies, close owned servers and browser sessions.

## Evidence and failure semantics
Report base, red and candidate SHAs, frozen diff, worker outputs, commands and counts, launch instructions, screenshots, limitations and cleanup. Any unverified required behavior, new failure or changed frozen test blocks acceptance. Independent Astra PASS before merge.
