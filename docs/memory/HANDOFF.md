# Lead handoff
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. HEAD before this docs commit was `d9fb34f3`. Check current HEAD with `git rev-parse --short HEAD`.
- 091 is blocked on Codex Team A and B credits. Fixture supplement committed at `00c50bb7` per `4e527372`; runtime edits remain uncommitted in `../091-be-chair-admission`. Last reported 66 passes / 3 failures predates the supplement. Resume Sol there, rerun affected tests, lint and types, then Terra and Astra. Orca scheduled no retry.
- **Stop after 091.** This applies across account changes and overrides earlier instructions to continue automatically.

## Next in order
1. Finish `docs/specs/091-be-chair-admission.md` on the existing worker branch. Check 090 regressions, migration 0033, single-seat races, Watch exclusion, cancellation and 30 s grace.
2. Require Terra verification and independent Astra PASS on the exact candidate. Return fixes to Sol and repeat verification before merging.
3. Merge only 091 on integration, fast-forward the reviewed branch and verify the merged result locally.
4. Update HANDOFF and STATUS, report results and stop. If blocked, record the blocker and stop without advancing to 092.

## Operating rules
- Follow `docs/agents/astra-lead.md`. Serialize heavy commands with `HEAVY_ALONE=1 bash scripts/heavy.sh`. Use isolated local stores only.
- No push, Cloud, remote DB, .env, preview edits or new dependencies. Restore locked dependencies only where needed.
- If FE resumes, Astra 6.3 medium owns design, specs and visual review. Dispatch Hydrogen medium directly. No Neon.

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
- Do not start 092, 088D1–3, new specs or R2 work until explicitly resumed.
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
