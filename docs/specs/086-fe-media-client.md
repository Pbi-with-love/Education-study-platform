---
area: fe
depends_on: ["085", "086A"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md]
---

# Spec 086 — fe-media-client

## Goal
Build an isolated LiveKit client for the existing 2D room without activating a second call path.

## Acceptance criteria
- [ ] Only the room media adapter imports the SDK. No runtime registration until 087 replaces mesh. Connect only after Join video with current private ack. Both devices off even with remembered settings. Watch receive-only. Disable auto-subscribe, subscribe to allowed audio and visible video, resume blocked audio by gesture. At hidden duration >60 seconds unsubscribe all video including screen, keep audio and seat. Restore eligible visible tracks on return. Test 59, 60 and 61 s, new publications while hidden, teardown and rapid visibility changes.
- [ ] Test mic-only permission, local-only camera preview then Share camera, cancel, busy or denied device, late permission success after leave, and Stop sharing from browser. Invoke display picker directly on gesture without system audio. Publish on enabled pending ack, stop on source-status expiry, render active only on confirmation. Stop capture immediately on disable or lost authority. Cancel pending sources, handle SOURCE_FULL and ignore stale acks.
- [ ] Allow the SFU to connect with subscriptions initially denied. Wait for backend permission before subscribing. If 082 requires rotation, handle private media:rejoin only for an existing authorized call, with fresh grant and devices off. Test stale epochs and leave racing rotation.
- [ ] On reconnect stop and unpublish, never auto-recapture. Stop all retries after 30 s including SDK attempts, immediately on removal or socket loss. Require valid fresh context and user retry, drop late results. Dispose tracks, listeners, timers and both connections when applicable. Test service failure without room leave. No SDK token persistence or logging.

## Decisions (Astra proposal)
Reuse 086A local device and visibility helpers. Test their adapter integration here. Keep transport inert until cutover. Test with deterministic adapter fakes here, real SFU in 087.

## Scope
- May edit: frontend/src/features/room/media/ and frontend/tests/unit/ only.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Shared workspace exceptions require lead coordination below.

## Tests (written test-first by the area worker)
Commit `test(086)` red first in `frontend/tests/unit/086.test.ts`. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Consume CONTRACTS 084–085. Resolve mic and camera by identity and screen only by screenIdentity in the separate room. Clear stale mappings on replacement, revoke and epoch changes. Never infer screen access from AV identity.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Approved installations are Homebrew livekit, backend livekit-server-sdk and frontend livekit-client. Astra coordinates both workspace manifests and root lockfile. Ask before any other install or scope change.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
Apply the approved 082 local proof in CONTRACTS.md. Escalate revocation design only if both approaches fail. Cloud checks gate release only.

## Commands
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/086.test.ts --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend`
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4184 npx vite --host 127.0.0.1 --port 3184 --strictPort`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Neon evidence and screenshots for visible changes, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
