# Project status
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. Check current HEAD with `git rev-parse --short HEAD`.

## Next in order
1. 088D2 entry, followed by 088D3 seated 3D.

## Integration status
- The 2D call is integrated. Explore opens the 3D hall with public placements and Friends locations from 092.
- The First Room toast assertion is intermittent. Track separately from the accepted media exceptions.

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
- 092 (merge `275d87ad`) ships migration 0034, public hall rooms and seating, Friends locations, and table and Friends invalidations. Full backend suite: 1654/1657. The posts HTTP 500 came from the SQL_ASCII test database counting 120 accented characters as 240 bytes. The 092 hidden-seats case and 082 Watch proof passed both isolated reruns.
- 088D1 (merge `9642f9de`) connects the 088D1A/B/C hall stage, data and look to Explore. The live check with 092 passed.
- 088D3A (merge `6136618f`) adds the standalone seated table scene. 088D3 will mount it in the live room.
- CI (merge `38ca1997`) installs the pinned, checksum-verified LiveKit server for backend media tests. The install step awaits verification on GitHub after an authorized push.

## Awaiting user approval
- 088D2–3, new specs, R2 work, deployment, remote migrations and paid services need approval. Real-device measurements are deferred.

## Accepted exceptions
- 085B partial source withdrawal can lag. The 2 s test limit is not a runtime guarantee. Kick, ban and call leave still require zero bytes.
- 087 after an outage over 30 s, early Retry can return MEDIA_UNAVAILABLE or lack the screen room. Retry manually after cleanup on the same tab. Automatic retries still stop at 30 s.

## Later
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
