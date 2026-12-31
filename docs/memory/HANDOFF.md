# Lead handoff
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. HEAD before this docs commit was `62165131`. Check current HEAD with `git rev-parse --short HEAD`.
- **Workflow since 2026-12-31:** Opus leads, designs and reviews, Sonnet builds BE, Haiku verifies, Hydrogen builds FE. No Codex. See `CLAUDE.md`.
- 091 is merged (`bb9db4f6`, reviewed `67401c15`). The full backend suite is RED after the merge: 54 tests in 33 files still fail on rerun. Fix before 092.
- Worker worktrees come from the main repo, where `r1-foundation` is old. Use `--base-branch r3-step2-reviewed` after fast-forwarding it.
- **User decisions, 2026-12-31:** 092 starts only after 091 is merged. 088D design and then 088D1 run in parallel with 091 on mocked 089 schemas; 088D1 merges only after a live check with 092. FE flow: Opus medium designs, Hydrogen medium builds, Opus medium reviews. Antigravity is out of quota: until the user says otherwise `claude-sonnet-5-6` builds FE and takes the fixes. Only the Blender designer runs at xhigh.
- Halls (user, 2026-12-31): 4 in total, designed in `~/Documents/Anh_Tai/nexus-r3-halls/` by an Opus xhigh worker; the 3 new halls and the wider library are design only, for the user to approve; nothing of them enters the app until the first hall runs in the app, its performance is measured and the user says go. A room nobody studied in for 7 days gives its table back (goes into 092, with the read of placed rooms; settle there how a second hall fits the placement table).
- 088D direction: the 2D view keeps every current Explore function, never the reduced 088C list. 3D is woven into existing Nexus functions for UX, not bolted on. Approved preview guides the look; pixel equality is not required. Existing Explore tests stay unedited. Switching views keeps search, filters, selected table and Quick study.

## Next in order
1. 092: public placements and Friends locations, under the user decisions in HANDOFF.
2. 088D1 assembly (mounts the merged 088D1A/B/C parts) is next; it merges only after a live check with 092.

## Operating rules
- Follow `CLAUDE.md`. Serialize heavy commands with `HEAVY_ALONE=1 bash scripts/heavy.sh`. Use isolated local stores only.
- No push, Cloud, remote DB, .env, preview edits or new dependencies. Restore locked dependencies only where needed.
- FE: see `docs/agents/fe.md`. No Neon.

## Merged
- R2 through Wave 5 completed. Remaining R2 work is paused.
- R3 step 0 approved preview includes skins, hair, colours and Shift movement.
- 082 local LiveKit proof established separate call and screen rooms and rotation on revocation.
- 083 Watch admission, preview permissions and host-only viewer names.
- 084A LiveKit provider adapter.
- 084B media grants, revocation and seated recovery when Watch locks.
- 085A camera and screen slot rules.
- 085B server-controlled publication and source reconciliation.
- 085C signed webhooks and shutdown cleanup.
- 086A local device controls and hidden-tab video suspension.
- 086 LiveKit room client.
- 087A standalone call views.
- 087B authoritative call count.
- 087 LiveKit replaced mesh in the 2D room.
- 088A standalone Three.js reading hall.
- 088B standalone avatar editor.
- 088C standalone hall controls and table preview.
- 089 shared hall schemas.
- 090 migration 0032, avatar preferences, visibility and authenticated hall sync.
- 091 migration 0033, one live seat per account.
- 088D1A/B/C hall stage, data and look in the frontend; the hall is not yet reachable in the app.

## Later
- Cap the replay buffer `missed` in `sessions/routes/socket.ts` and fail the join when exceeded. Clean up old `room_entry_attempts`.
- Add the delete-and-reaction slow-join case to `091.test.ts`, and a test that runs the event consumers after cutover (daily minutes, group week). ERD still lacks 0032 and 0033.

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
