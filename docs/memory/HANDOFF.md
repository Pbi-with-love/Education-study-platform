# Lead handoff
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. HEAD before this docs commit was `3bcb2517`. Check current HEAD with `git rev-parse --short HEAD`.
- **Workflow since 2027-01-01:** Opus leads, designs, writes specs and reviews; Codex Sol (medium) builds BE and FE and ships, Codex Terra (medium) verifies, all through Orca. Sonnet only finishes 092 and 088D1. Antigravity is out of quota. See `CLAUDE.md`. R3 is on GitHub: branch `r3-integration`, merged into `main` by the user (PR #1); push again only when the user asks.
- 091 is merged (`bb9db4f6`, reviewed `67401c15`). 091 is completely merged; the backend suite is green except the flaky 082 live test (suite fixes `f255036a`: 1625/1626).
- Worker worktrees come from the main repo, where `r1-foundation` is old. Use `--base-branch r3-step2-reviewed` after fast-forwarding it.
- **User decisions, 2026-12-31:** 092 starts only after 091 is merged. 088D design and then 088D1 run in parallel with 091 on mocked 089 schemas; 088D1 merges only after a live check with 092. FE flow: Opus medium designs, Hydrogen medium builds, Opus medium reviews. Antigravity is out of quota: Codex Sol builds FE and takes the fixes. Only the Blender designer runs at xhigh.
- Halls (user, 2026-12-31): 4 in total, designed in `~/Documents/Anh_Tai/nexus-r3-halls/` by an Opus xhigh worker; the 3 new halls and the wider library are design only, for the user to approve; nothing of them enters the app until the first hall works in the app and the user says go. No performance measuring (user, 2027-01-01): there is no device to measure on; the interface has to work. A room nobody studied in for 7 days gives its table back (goes into 092, with the read of placed rooms; settle there how a second hall fits the placement table).
- 088D direction: the 2D view keeps every current Explore function, never the reduced 088C list. 3D is woven into existing Nexus functions for UX, not bolted on. Approved preview guides the look; pixel equality is not required. Existing Explore tests stay unedited. Switching views keeps search, filters, selected table and Quick study.

## Next in order
1. 092: public placements and Friends locations, under the user decisions in HANDOFF. It is next and may start.
2. 088D1 assembly (mounts the merged 088D1A/B/C parts) is being built by Sonnet in worktree `088d1d-fe-hall-in-explore`; it merges only after a live check with 092.
3. 088D3A may start as soon as a builder is free (it waited only for performance numbers, which the user dropped).
4. CI on `main` is red (run 53067740512): 43 of 1626 backend tests fail only because the runner has no `livekit-server`; frontend and secrets pass. Small Sol task: install a pinned, checksum-checked LiveKit server in `.github/workflows/ci.yml`, the version the media tests expect. It runs on GitHub only after the user asks for a push.

Halls preview (design only): clicks, 7 doors, interrupts and cameras retested by the lead on 2027-01-01 and working; `node preview/serve.mjs`, port 4190. Waits for the user: layout and style, smoother hair and leaves, which hall first. Known: after cafe to library a guest may stand in front of the camera; the library has no arch to the cafe.

## Operating rules
- Follow `CLAUDE.md`. Serialize heavy commands with `HEAVY_ALONE=1 bash scripts/heavy.sh`. Use isolated local stores only.
- No push, Cloud, remote DB, .env, preview edits or new dependencies. Restore locked dependencies only where needed.
- FE: see `docs/agents/fe.md`. No Neon.

## Merged
- R2 through Wave 5 completed. Remaining R2 work is paused.
- R3 step 0 approved preview includes skins, hair, colours and Shift movement.
- 082–087 LiveKit: separate call and screen rooms, Watch admission, grants and revocation, camera and screen publication, webhooks, client, call views and count; it replaced mesh in the 2D room.
- 088A–C standalone reading hall, avatar editor, hall controls and table preview. 089 shared hall schemas.
- 090 migration 0032, avatar preferences, visibility and authenticated hall sync.
- 091 migration 0033, one live seat per account.
- 088D1A/B/C hall stage, data and look in the frontend; the hall is not yet reachable in the app.

## Later
- Cap the replay buffer `missed` in `sessions/routes/socket.ts` and fail the join when exceeded. Clean up old `room_entry_attempts`.
- Add the delete-and-reaction slow-join case to `091.test.ts`, and a test that runs the event consumers after cutover (daily minutes, group week). ERD still lacks 0032 and 0033.
- Media: retired rooms need tombstones beyond the token lifetime, deleted again when they reappear (two kicked people could meet in an emptied room, never with members; older than 091).
- 082 watch-proof should print its evidence and tell "telemetry incomplete" from "received screen".
- `GET /api/rooms` still lists rooms the viewer is banned from.

## Awaiting user approval
- 088D2 and 088D3 builds, 092 and R2 work: start only as the user decisions above allow; otherwise ask.
- Real-device measurements are deferred. Deployment, remote migrations and paid services need separate approval.
## Accepted exceptions
- 085B partial source withdrawal can lag. The 2 s test limit is not a runtime guarantee. Kick, ban and call leave still require zero bytes.
- 087 after an outage over 30 s, early Retry can return MEDIA_UNAVAILABLE or lack the screen room. Retry manually after cleanup on the same tab. Automatic retries still stop at 30 s.
- Later backend fix: finish old room cleanup and verify both replacement rooms before admission.
## Before release
- Verify LiveKit Cloud revoke_token_ts and signed webhook delivery. Configure webhook.urls for /api/media/webhook and match webhook.api_key to LIVEKIT_API_KEY. Keep 1 s reconciliation and room.auto_create=false.
- Complete remaining live recovery and revocation checks, load testing and end-to-end hall verification. Regenerate the ERD after schema changes.
- Measure 24 avatars on mid-range Android and an integrated-GPU laptop. Target p95 frame time ≤33 ms, initial transfer ≤4 MB and Sit to matching snapshot p95 ≤2 s.
- Confirm deployed migration state and backup before any authorized rollout.
