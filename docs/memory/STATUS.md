# Project status
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. Check current HEAD with `git rev-parse --short HEAD`.

## Next in order
1. One finishing round by Sol: focus after a dropped connection or context loss in 3D; unread mark after a delete; a place given later in the stay; an entry under More for goals and timer in 3D; AvatarEditor spacing; old e2e specs after the 087 redesign.
2. Then the full suites once.
- Open question for the user: on the first seat, Public preselected (as the contract says) or Private?

## Integration status
- The 2D call is integrated. Explore opens the 3D hall with public placements and Friends locations from 092. The First Room toast assertion is intermittent. Track separately from the accepted media exceptions.
- Full runs on `8ad6c56c` (before 088D2; logs `/tmp/orca-088d1-verify.Rx2FvW`): backend 1656/1657 (082-replay Watch case flaky, passes alone); frontend unit 1968/1969 (style-rules: `AvatarEditor.tsx:367` and `:400` spacing, from 088D1); build ok, three.js outside the entry chunk; e2e 159 passed, 77 failed, 100 skipped. 60 of the 77 look for a button `Leave` that spec 087 named `Leave room` before the hall; the other 17 are not explained one by one. A repair round of the old specs is planned with Sol.

## Merged
- R2 through Wave 5 completed. Remaining R2 work is paused.
- R3 step 0 approved preview includes skins, hair, colours and Shift movement.
- 082 local LiveKit proof established separate call and screen rooms and rotation on revocation.
- 083 Watch admission, preview permissions and host-only viewer names.
- 084A LiveKit provider adapter. 084B media grants, revocation and seated recovery when Watch locks.
- 085A camera and screen slot rules. 085B server-controlled publication and source reconciliation. 085C signed webhooks and shutdown cleanup.
- 086A local device controls and hidden-tab video suspension. 086 LiveKit room client.
- 087A standalone call views. 087B authoritative call count.
- 087 LiveKit replaced mesh in the 2D room.
- 088A standalone Three.js reading hall. 088B standalone avatar editor.
- 088C standalone hall controls and table preview.
- 089 shared hall schemas.
- 090 migration 0032, avatar preferences, visibility and authenticated hall sync.
- 091 migration 0033, one live seat per account.
- 092 (merge `275d87ad`) ships migration 0034, public hall rooms and seating, Friends locations, and table and Friends invalidations. Full backend suite: 1654/1657. The posts HTTP 500 came from the SQL_ASCII test database counting 120 accented characters as 240 bytes. The 092 hidden-seats case and 082 Watch proof passed both isolated reruns.
- 088D1 (merge `9642f9de`) connects the 088D1A/B/C hall stage, data and look to Explore. The live check with 092 passed.
- 088D3A (merge `6136618f`) adds the standalone seated table scene. 088D3 will mount it in the live room.
- 088D2 (merge `e3fd9ab1`): join, recover and leave from any view. The live race and recovery check passed; 088D2 unit files 10/10 after the merge.
- 088D3 (merge `9ccc9579`) puts the seated 3D stage in the live room. Live call, share and toggle checked with two seated and one watcher. Hall 1 is complete in the app.
- CI (merge `38ca1997`) installs the pinned, checksum-verified LiveKit server for backend media tests. The install step awaits verification on GitHub after an authorized push.
## Awaiting user approval
- New specs, R2 work, deployment, remote migrations and paid services need approval. Real-device measurements are deferred.

## Accepted exceptions
- 085B partial source withdrawal can lag. The 2 s test limit is not a runtime guarantee. Kick, ban and call leave still require zero bytes.
- 087 after an outage over 30 s, early Retry can return MEDIA_UNAVAILABLE or lack the screen room. Retry manually after cleanup on the same tab. Automatic retries still stop at 30 s.

## Later
- 088D3: header and action bar are not laid over the scene and the camera sits farther than `web_table.webp`; the 3D scene is only 269 px high at 1024x768. Real-device measurements deferred by the user. The three new halls stay design only until the user approves.
- 088D2: suspension while an entry is pending ends only by account change or the 25 s timeout; check the legacy-server guess at `RoomProvider.tsx:568`; the reconnecting state can show for up to 10 s during Leave; at 320x568 Sit down on the first seat needs a scroll.
- The 088D1 hall-load unit test failed once in a shared run.
- Add `aria-expanded` to the hall searchbox. At 200% text on phones, learners must scroll to reach Rejoin. Compare the seven browser specs outside 088D1 that failed in a stray GPU run with their results before 088D1.
- Create PostgreSQL test databases with `createdb -T template0 -E UTF8 --locale=C`.
- Finish old room cleanup and verify both replacement rooms before admission.
- Leaving a seat just before a preview lock can miss a Friends invalidation for up to 30 s.
- A viewer banned from a room still gets a Friends invalidation when a Public friend sits there.
- A ready tab that rejoins with a new hold sends no invalidation.
- `studyTimes` reads the full stay history every 10 s once more than eight public rooms exist.

## Before release
- Verify LiveKit Cloud revoke_token_ts and signed webhook delivery. Configure webhook.urls for /api/media/webhook and match webhook.api_key to LIVEKIT_API_KEY. Keep 1 s reconciliation and room.auto_create=false.
- Complete remaining live recovery and revocation checks, load testing and end-to-end hall verification. Regenerate the ERD, which still lacks migrations 0032–0034.
- Measure 24 avatars on mid-range Android and an integrated-GPU laptop. Target p95 frame time ≤33 ms, initial transfer ≤4 MB and Sit to matching snapshot p95 ≤2 s.
- Confirm deployed migration state and backup before any authorized rollout.
