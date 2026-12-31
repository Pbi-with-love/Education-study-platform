---
area: fe
depends_on: ["088D2"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md, docs/specs/088-fe-threejs-hall.md, frontend/docs/style-guide.md]
---

# Spec 088D3 — Seated 3D inside the live room

## Goal
Keep one study session alive while the learner changes the view of their table.

## Acceptance criteria
- [ ] Match web_table.webp and web_table_phone.webp, including baked lighting, seated pose, side video column and Join video, mic, camera and Leave controls. Reuse 087 controls and one persistent RoomProvider. Swap only the study stage through the header toggle. Preserve chat draft, timer, seat, sharing and call.
- [ ] Anchor approved avatars by seatId using the Sit clip and confirmed appearance. No private projection for Watch. Provide neutral geometry without invented people where seating is unavailable. Overflow and unknown geometry retain the complete 2D roster. No duplicate chair, renderer or input loop.
- [ ] On context loss return to 2D in place and preserve focus. Verify mobile keyboard clearance, reduced motion, tab hiding, disposal and no new capture, joins or socket subscriptions during repeated toggles.

## Decisions
Apply the reviewed R3 step 3 contract at 20644079 and plan v2. Use production assets and Study lamp components. Keep the 2D route usable throughout. Device measurements are deferred by the user, never inferred from emulation.

## Scope
- May edit: frontend/src/features/{room/components,hall,hall-integration,hall-avatar}/, frontend/src/pages/StudyRoom.tsx, frontend/tests/room/088D3.test.tsx, frontend/e2e/088D3.spec.ts.
- Keep unrelated modules, preview files, dependency manifests and lockfiles unchanged.

## Tests
Commit test(088D3) red first at the listed test paths. Exercise each criterion through public boundaries, including negative cases. Freeze tests, implement the smallest green change and rerun affected regressions. Verify focus, reduced motion and keyboard and touch flows.

## Contract changes
Read authorized RoomSeating and 087 state only. No transport changes. See docs/memory/CONTRACTS.md under R3 step 3 for exact shapes, errors and compatibility.

## Boundaries
Follow CONVENTIONS. Ask lead before changing schema outside scope, dependencies or frozen tests. Never push, merge, edit memory or specs, read .env or access Cloud or remote databases.

## Open questions
None blocking this slice.

## Commands
Run one at a time under `HEAVY_ALONE=1 bash scripts/heavy.sh` with explicit local configuration.
- `npm test -w frontend -- tests/room/088D3.test.tsx --maxWorkers=1`
- `npm run typecheck -w frontend` and `npm run lint -w frontend`
- `npm run test:e2e -w frontend -- e2e/088D3.spec.ts --workers=1`
- `npm run dev -w frontend -- --host 127.0.0.1 --port 3000`

## Playwright
1. At desktop, 375×812 and 320 px join from Explore, switch twice during a call and while sharing, then leave with the keyboard open. Compare approved screenshots and inspect media, timers and draft continuity.
2. Verify Watch and List-only paths, disconnect and context loss. Run local integrated 088 flows including real backend and loopback LiveKit after merge. Record device benchmark as deferred.

## Evidence and failure semantics
Report base, frozen test and candidate SHAs, commands, counts, cleanup, screenshots under artifacts/screenshots/088D3/ and browser traces and outstanding checks in worker_done. A failing check, changed frozen test or missing evidence blocks PASS.
