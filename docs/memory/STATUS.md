# Project status
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. Check current HEAD with `git rev-parse --short HEAD`.

## Next in order
1. Push to `r3-integration` (user approved it after the full run; not pushed yet).
- User decisions (2027-01-01): stop at 45% weekly Claude use, write HANDOFF and stop all work. On phones, video shows only on the Video tab. The repository stays public and Public stays preselected on the first seat. Clicking a table walks there before opening Preview in the app and the design previews.

## Open, waiting for the user
- (a) The app's library has 8 tables with 6 chairs, so a room of ten shows 6 people in 3D. The user wanted 10 tables and up to 10 visible people; only a floor plan exists (`plan_library2` in `~/Documents/Anh_Tai/nexus-r3-halls`).
- (b) The hall is over the triangle limits. Worst view: laptop 335,934 of 200,000, phone 284,468 of 100,000, phone seated 166,452 (before the new hair: 298,622 / 251,446 / 150,150). Preview detail rule: `scene.js` `who`/`whoSeated`.
- (c) The three new halls are designs, not in the app.
- (d) `GET /api/rooms` still lists public rooms the viewer is banned from: needs a contract line and a filter in `rooms/repositories/rooms.ts` `publicRooms`.

## Integration status
- The 2D call is integrated. Explore opens the 3D hall with public placements and Friends locations from 092. The First Room toast assertion is intermittent.
- Full run on `59a29e40` (093, 088H, 088I merged; logs `/tmp/orca-batch5.WpKT66`): root typecheck and lint ok; backend 1665/1665 (238 files); frontend unit 2027/2028 (`tests/posts/editor.test.tsx:171` fails in the full run, file passes 19/19 alone); build ok, three.js outside the entry chunk; GPU e2e 257 passed, 0 failed, 102 skipped; LiveKit `webrtc-late` 2/2.

## Merged
- R2 through Wave 5 completed. Remaining R2 work is paused. The approved R3 step 0 preview includes skins, hair, colours and Shift movement.
- 082 local LiveKit proof established separate call and screen rooms and rotation on revocation.
- 083 Watch admission, preview permissions and host-only viewer names.
- 084–087 LiveKit provider, grants, revocation, source reconciliation, webhooks, local controls, client, call views and authoritative count. LiveKit replaced mesh in the 2D room.
- 088A–C standalone reading hall, avatar editor, hall controls and table preview. 089 shared hall schemas.
- 090 migration 0032, avatar preferences, visibility and authenticated hall sync.
- 091 migration 0033, one live seat per account.
- 092 (merge `275d87ad`) ships migration 0034, public hall rooms and seating, Friends locations, and table and Friends invalidations. Full backend suite: 1654/1657. The posts HTTP 500 came from the SQL_ASCII test database counting 120 accented characters as 240 bytes. The 092 hidden-seats case and 082 Watch proof passed both isolated reruns.
- 088D1 (merge `9642f9de`) connects the 088D1A/B/C hall stage, data and look to Explore. The live check with 092 passed.
- 088D3A (merge `6136618f`) adds the standalone seated table scene. 088D3 mounts it in the live room.
- 088D2 (merge `e3fd9ab1`): join, recover and leave from any view. The live race and recovery check passed; 088D2 unit files 10/10 after the merge.
- 088D3 (merge `9ccc9579`) puts the seated 3D stage in the live room. Live call, share and toggle checked with two seated and one watcher. Hall 1 is complete in the app.
- 088F with 088E (merge `c49ecf22`) finishes seated room controls, recovery and chat, fixes avatar editor spacing and repairs browser specs.
- 088G (merge `152ce11f`) walks to clicked tables and opens Preview on arrival. Batch 4 frontend typecheck, lint and build passed, with 48 unit tests passing in five files.
- CI (merge `38ca1997`) installs the pinned, checksum-verified LiveKit server for backend media tests. The install step awaits verification on GitHub after an authorized push.
- 093 (merge `142cdd47`) closes the six hall leftovers of 091/092: ban filtering of Friends signals, seat departure under a preview lock, replaced hold, coalesced table signals, bounded attendance reads, and the 082 Watch flake (its first receiver sample could be incomplete).
- 088H (merge `d7f8f7cb`) stabilizes frontend tests and retries the seated 3D import after a failure.
- 088I (merge `59a29e40`) ships smoother hair and plants in hall 1 (nine GLBs, no code).

## Awaiting user approval
- New specs, R2 work, deployment, remote migrations and paid services need approval. Real-device measurements are deferred.

## Accepted exceptions
- 085B partial source withdrawal can lag. The 2 s test limit is not a runtime guarantee. Kick, ban and call leave still require zero bytes.
- 087 after an outage over 30 s, early Retry can return MEDIA_UNAVAILABLE or lack the screen room. Retry manually after cleanup on the same tab. Automatic retries still stop at 30 s.

## Later
- `webrtc-late` is opt-in (`LIVEKIT_E2E=1`); set a loopback `rtc.stun_servers` there. `tests/posts/editor.test.tsx:171` is intermittent in the full unit run.
- 088D3: header and action bar are not laid over the scene and the camera sits farther than `web_table.webp`; the 3D scene is only 269 px high at 1024x768. Real-device measurements deferred by the user.
- 088D2: suspension while an entry is pending ends only by account change or the 25 s timeout; check the legacy-server guess at `RoomProvider.tsx:568`; the reconnecting state can show for up to 10 s during Leave; at 320x568 Sit down on the first seat needs a scroll.
- Add `aria-expanded` to the hall searchbox. At 200% text on phones, learners must scroll to reach Rejoin.
- Create PostgreSQL test databases with `createdb -T template0 -E UTF8 --locale=C`.
- Finish old room cleanup and verify both replacement rooms before admission.

## Before release
- Verify LiveKit Cloud revoke_token_ts and signed webhook delivery. Configure webhook.urls for /api/media/webhook and match webhook.api_key to LIVEKIT_API_KEY. Keep 1 s reconciliation and room.auto_create=false.
- Complete remaining live recovery and revocation checks, load testing and end-to-end hall verification. Regenerate the ERD, which still lacks migrations 0032–0034.
- Measure 24 avatars on mid-range Android and an integrated-GPU laptop. Target p95 frame time ≤33 ms, initial transfer ≤4 MB and Sit to matching snapshot p95 ≤2 s.
- Confirm deployed migration state and backup before any authorized rollout.
