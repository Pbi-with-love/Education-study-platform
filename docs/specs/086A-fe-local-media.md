---
area: fe
depends_on: []
parallel_with: ["084", "085"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/experience.md, docs/specs/086-fe-media-client.md]
---

# Spec 086A — Local media and hidden-tab policy

## Goal
Prepare the device and visibility logic of 086 in isolation. Keep the current room untouched until 087. Use fake browser devices, time and subscription callbacks. No backend, SDK or rendering dependency.

## Acceptance criteria
- [ ] Start inert. Joining or returning never requests permission or restores devices. Watch cannot capture. Only an explicit seated caller gesture may request the named device. Mic requests audio alone, camera requests video alone.
- [ ] Camera preview stays local until Share camera explicitly hands the current track to the caller. Cancel or disable stops capture. Denied and busy devices leave that source off and retryable without disrupting the other source. No implicit retries.
- [ ] Stop owned tracks on leave, lost authority, reconnect or disposal. Cancel pending operations logically. A late capture stops immediately and never replaces a newer track. Exercise independent overlapping sources, cancelled then retried capture, track end and idempotent cleanup.
- [ ] Only after more than 60 continuous hidden seconds suppress remote camera and screen video, including new publications. Audio, seat and local capture stay untouched. On return restore only currently eligible visible video. Exercise 59, 60 and 61 seconds, rapid toggles, duplicate notifications, removal while hidden and timer/listener cleanup.

## Decisions and scope
Use small provider-independent TypeScript helpers. No import side effects or live registration. 086 will wire these into the adapter with permission, grant, screen picker, publication and transport handling. The helper does not authorize publication. No public contract change.
- May edit only new files frontend/src/features/room/media/localDevices.ts, frontend/src/features/room/media/videoVisibility.ts and frontend/tests/unit/086A.test.ts.
- No changes to mesh hooks, room state, UI, 087A, backend, dependencies, memory, preview or 3D. No real devices or stores. No open product decisions.

## Plan and verification
1. Neon writes deterministic unit cases above with fake tracks and fake timers. Confirm meaningful red and commit test(086A) alone. Freeze it.
2. Neon documents call states and cleanup responsibilities. Hydrogen implements the two helpers against frozen cases. No extra SDK wrapper.
3. Neon reruns focused checks, FE units, typecheck and lint serially. No rendered change or browser flow in this spec. Report the intended 086 adapter interface and limitations for independent Astra review.

## Commands
Run each command from the worktree root.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/086A.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
```

## Evidence and failure semantics
Report base, red and candidate SHAs, frozen diff, files, role evidence, commands and counts, cleanup and remaining integration checks. No merge on failed checks or missing evidence. No push, installs, dotenv files, Cloud, remote DB or external design workspace.
