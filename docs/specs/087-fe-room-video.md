---
area: fe
depends_on: ["086"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md]
---

# Spec 087 — fe-room-video

## Goal
Replace the mesh UI and call lifecycle in the current 2D room using the approved table references.

## Acceptance criteria
- [ ] Remove useWebRtc, peer rebuilding, signaling, roomConnection mediaState and participant sends, legacy device auto-start and client slot authority. Wire 086 through RoomProvider, entry, focus and exit flows. No call on preview, seat, Watch or Rejoin until Join video. Explain viewer visibility, default off and Play audio. Distinguish Leave call from Leave room. Keep study state through Dashboard and media faults. Stop on Deep focus, leave, role loss or explicit tab handover. Browser visibility alone never transfers control. No automatic capture on return.
- [ ] Show confirmed mic and camera state, private Preview camera → Share camera, Share screen and always reachable Stop sharing. Handle disabled, connecting, cancel, denied, device busy, camera full with Keep listening, retry, revoked, pending disconnect and another tab. Preserve chat, plan, timer, recap and seat. Host alone sees Watch names and preview switch. Clear stale names. Others see count only. Watch gets no send controls, screen or recap. Handle lock during active call and reconnect.
- [ ] Match preview/screens/web_table.webp and web_table_phone.webp under docs/design/r3. Desktop dark right video column with call count, Join video or Leave call, named avatar tiles and mute labels, bottom controls with distinct Leave. Phone header with timer and Leave, two tiles, More people and Deep focus above reachable mic, camera, plan, chat and overflow. Prioritize shared screen. Keep existing 2D content and app components, tokens and style guide. No scene, 3D runtime, preview imports or new skins.
- [ ] Neon must apply ui-ux-pro-max, design-taste-frontend (taste-skill) and CloudAI-X/threejs-skills (threejs-fundamentals for reference composition and lifecycle only). Record each contribution. Astra and Neon target xhigh where supported, Hydrogen implements via Neon. Compare side by side, document deviations. Support keyboard, visible focus, accessible state labels, live errors, reduced motion, contrast and no overlap at 320px.

- [ ] Exercise the actual Deep focus control in a live call. Confirm capture stops immediately, media:leave reaches backend, other recipients lose the streams, seat and timer persist and exiting focus never recaptures automatically. Complete outstanding live lifecycle checks from HANDOFF.

## Decisions (Astra proposal)
Use static approved references only. Apps keep existing 2D surface and avatar fallback. Do not copy fake participants.

## Scope
- May edit: frontend/src/features/room/, relevant entry controls and persistent call controls in frontend/src/app/, frontend/tests/ and frontend/e2e/.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Shared workspace exceptions require lead coordination below.

## Tests (written test-first by the area worker)
Commit `test(087)` red first in `frontend/tests/room/087.test.tsx` and frontend/e2e/087.spec.ts. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Consume 082 contract and finish cutover.

After 087B passes, use only media:call-count for the in-call total. Accept the latest revision for the current room and session across epochs. Ignore stale deliveries. Clear the total and revision on disconnect or room/session change until replay, including explicit zero. Test silent callers, leave, reordered updates and reconnect. Keep Watch totals separate. Independent fixes can proceed before 087B, final acceptance depends on it.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Approved installations are Homebrew livekit, backend livekit-server-sdk and frontend livekit-client. Astra coordinates both workspace manifests and root lockfile. Ask before any other install or scope change.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
Apply the approved 082 local proof in CONTRACTS.md. Escalate revocation design only if both approaches fail. Cloud checks gate release only.

## Commands
- Browser test `HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- e2e/087.spec.ts --workers=1`. Build separately with `HEAVY_ALONE=1 bash scripts/heavy.sh npm run build -w frontend`.

## Playwright
Use playwright-cli session r3-087 on http://127.0.0.1:3184 with local BE and local dev SFU. Close all owned sessions and verify cleanup even on failure. Save untracked captures to artifacts/screenshots/087/ at 1440, 1024, 375 and 320 px.
1. Enter and rejoin with remembered devices. Verify no capture, Join video, preview, cancel, share, hide for 61 s, return, stop and leave call. Check keyboard and phone layout.
2. Host, member and Watch in separate contexts. Check names, count, audio and camera, shared screen exclusion, lock, kick and stale reconnect. Repeat 082 independent proof at final integration including ban and preview lock. Replay original and SFU-refreshed JWTs, assert 0 audio/video bytes, no publication and forced disconnect or refusal. Confirm continued call for authorized users after any rotation. Cloud revoke_token_ts remains a separate release gate.
3. Interrupt SFU during timer and chat. Verify seat and study state survive, retry with devices off, then Leave and verify recap rules.
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/room/087.test.tsx --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend`
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4184 npx vite --host 127.0.0.1 --port 3184 --strictPort`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Neon evidence and screenshots for visible changes, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
