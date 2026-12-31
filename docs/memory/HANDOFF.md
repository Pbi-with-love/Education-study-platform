# Lead handoff
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. HEAD before this docs commit was `d9fb34f3`. Check current HEAD with `git rev-parse --short HEAD`.
- **Workflow since 2026-12-31:** Opus leads, designs and reviews, Sonnet builds BE, Haiku verifies, Hydrogen builds FE. No Codex. See `CLAUDE.md`.
- 091 is unfinished. Runtime code saved unverified as `b9da8902` (wip) in `../091-be-chair-admission`, after fixture supplement `00c50bb7` (reason `4e527372`). Last run, 66 passes and 3 failures, predates the supplement. User approved continuing with Sonnet on 2026-12-31. Next action: dispatch it in that worktree.
- Worker worktrees come from the main repo, where `r1-foundation` is old. Use `--base-branch r3-step2-reviewed` after fast-forwarding it.
- **User decisions, 2026-12-31:** 092 starts only after 091 is merged. 088D design and then 088D1 run in parallel with 091 on mocked 089 schemas; 088D1 merges only after a live check with 092. FE flow: Opus xhigh designs, Hydrogen medium builds, Opus medium reviews, fixes go back to Hydrogen.
- Halls (user, 2026-12-31): 4 in total, designed in `~/Documents/Anh_Tai/nexus-r3-halls/` by an Opus xhigh worker; app work on them needs approval of the samples. A room nobody studied in for 7 days gives its table back (goes into 092, with the read of placed rooms; settle there how a second hall fits the placement table).
- 088D direction: the 2D view keeps every current Explore function, never the reduced 088C list. 3D is woven into existing Nexus functions for UX, not bolted on. Approved preview guides the look; pixel equality is not required. Existing Explore tests stay unedited. Switching views keeps search, filters, selected table and Quick study.

## Next in order
1. Finish `docs/specs/091-be-chair-admission.md` on the existing worker branch. Check 090 regressions, migration 0033, single-seat races, Watch exclusion, cancellation and 30 s grace.
2. Require Haiku verification and an independent `reviewer` (Opus) PASS on the exact candidate. Return fixes to Sonnet and repeat verification before merging.
3. Merge only 091 on integration, fast-forward the reviewed branch and verify the merged result locally.
4. Update HANDOFF and STATUS and report. Then 092.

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
- ERD covers migrations through 0031.
- 088A standalone Three.js reading hall.
- 088B standalone avatar editor.
- 088C standalone hall controls and table preview.
- 089 shared hall schemas.
- 090 migration 0032, avatar preferences, visibility and authenticated hall sync.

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
