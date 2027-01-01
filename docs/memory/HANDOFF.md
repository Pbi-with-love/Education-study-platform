# Lead handoff
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.

## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. Check current HEAD with `git rev-parse --short HEAD`.
- **Workflow since 2027-01-01:** Opus leads, designs, writes specs and reviews; Codex Sol (medium) builds BE and FE and ships, Codex Terra (medium) verifies, all through Orca. Antigravity is out of quota. See `CLAUDE.md`. R3 is on GitHub: branch `r3-integration`, merged into `main` by the user (PR #1).
- Worker worktrees come from the main repo, where `r1-foundation` is old. Use `--base-branch r3-step2-reviewed` after fast-forwarding it.
- **User decisions, 2026-12-31:** 092 starts only after 091 is merged. 088D design and then 088D1 run in parallel with 091 on mocked 089 schemas; 088D1 merges only after a live check with 092. FE flow: Opus medium designs, Hydrogen medium builds, Opus medium reviews. Antigravity is out of quota: Codex Sol builds FE and takes the fixes. Only the Blender designer runs at xhigh.
- Halls (user, 2026-12-31): 4 in total, designed in `~/Documents/Anh_Tai/nexus-r3-halls/` by an Opus xhigh worker; the 3 new halls and the wider library are design only, for the user to approve; nothing of them enters the app until the first hall works in the app and the user says go. No performance measuring (user, 2027-01-01): there is no device to measure on; the interface has to work. 092 implements seven-day table reclamation when an active room is waiting.
- 088D direction: the 2D view keeps every current Explore function, never the reduced 088C list. 3D is woven into existing Nexus functions for UX, not bolted on. Approved preview guides the look; pixel equality is not required. Existing Explore tests stay unedited. Switching views keeps search, filters, selected table and Quick study.

## Next in order
1. Push to `r3-integration` (user approved it after the full run; not pushed yet).
- User decisions (2027-01-01): stop at 45% weekly Claude use, write HANDOFF and stop all work. On phones, video shows only on the Video tab. The repository stays public and Public stays preselected on the first seat. Clicking a table walks there before opening Preview in the app and the design previews.

## Open, waiting for the user
- (a) The app's library has 8 tables with 6 chairs, so a room of ten shows 6 people in 3D. The user wanted 10 tables and up to 10 visible people; only a floor plan exists (`plan_library2` in `~/Documents/Anh_Tai/nexus-r3-halls`).
- (b) The hall is over the triangle limits. Worst view: laptop 335,934 of 200,000, phone 284,468 of 100,000, phone seated 166,452 (before the new hair: 298,622 / 251,446 / 150,150). Preview detail rule: `scene.js` `who`/`whoSeated`.
- (c) The three new halls are designs, not in the app. Halls preview (design only): clicks, 7 doors, interrupts and cameras retested by the lead on 2027-01-01 and working; `node preview/serve.mjs`, port 4190. Layout, style and which hall comes first still await the user. Known: after cafe to library a guest may stand in front of the camera; the library has no arch to the cafe.
- (d) `GET /api/rooms` still lists public rooms the viewer is banned from: needs a contract line and a filter in `rooms/repositories/rooms.ts` `publicRooms`.
- Full run on `59a29e40` (093, 088H, 088I merged; logs `/tmp/orca-batch5.WpKT66`): root typecheck and lint ok; backend 1665/1665 (238 files); frontend unit 2027/2028 (`tests/posts/editor.test.tsx:171` fails in the full run, file passes 19/19 alone); build ok, three.js outside the entry chunk; GPU e2e 257 passed, 0 failed, 102 skipped; LiveKit `webrtc-late` 2/2.
## Operating rules
- Follow `CLAUDE.md`. Serialize heavy commands with `HEAVY_ALONE=1 bash scripts/heavy.sh`. Use isolated local stores only.
- No push, Cloud, remote DB, .env, preview edits or new dependencies. Restore locked dependencies only where needed. FE: see `docs/agents/fe.md`. No Neon.
## Merged
- R2 through Wave 5 completed. Remaining R2 work is paused. The approved R3 step 0 preview includes skins, hair, colours and Shift movement.
- 082–087 LiveKit: separate call and screen rooms, Watch admission, grants and revocation, camera and screen publication, webhooks, client, call views and count; it replaced mesh in the 2D room.
- 088A–C standalone reading hall, avatar editor, hall controls and table preview. 089 shared hall schemas.
- 090 adds avatar preferences, visibility and authenticated hall sync (0032). 091 enforces one live seat per account (0033).
- 092 (merge `275d87ad`) ships migration 0034, public hall rooms and seating, Friends locations, and table and Friends invalidations. Full backend suite: 1654/1657. The posts HTTP 500 came from the SQL_ASCII test database counting 120 accented characters as 240 bytes. The 092 hidden-seats case and 082 Watch proof passed both isolated reruns.
- 088D1 (merge `9642f9de`) connects the 088D1A/B/C hall stage, data and look to Explore. The live check with 092 passed.
- 088D3A (merge `6136618f`) adds the standalone seated table scene. 088D3 mounts it in the live room.
- 088D2 (merge `e3fd9ab1`): join, recover and leave from any view. The live race and recovery check passed; 088D2 unit files 10/10 after the merge.
- 088D3 (merge `9ccc9579`) puts the seated 3D stage in the live room. Live call, share and toggle checked with two seated and one watcher. Hall 1 is complete in the app.
- 088F with 088E (merge `c49ecf22`) finishes seated room controls, recovery and chat, fixes avatar editor spacing and repairs browser specs.
- 088G (merge `152ce11f`) walks to clicked tables and opens Preview on arrival. Batch 4 frontend typecheck, lint and build passed, with 48 unit tests passing in five files.
- CI (merge `38ca1997`) installs the pinned, checksum-verified LiveKit server for backend media tests. The install step awaits verification on GitHub after an authorized push.
- 093 (merge `142cdd47`) closes the six hall leftovers of 091/092: ban filtering of Friends signals, seat departure under a preview lock, replaced hold, coalesced table signals, bounded attendance reads, and the 082 Watch flake (its first receiver sample could be incomplete).
- 088H (merge `d7f8f7cb`) stabilizes frontend tests and retries the seated 3D import after a failure. 088I (merge `59a29e40`) ships smoother hair and plants in hall 1 (nine GLBs, no code).

## Later
- `webrtc-late` is opt-in (`LIVEKIT_E2E=1`); set a loopback `rtc.stun_servers` there. `tests/posts/editor.test.tsx:171` is intermittent in the full unit run.
- 088D3: header and action bar are not laid over the scene and the camera sits farther than `web_table.webp`; the 3D scene is only 269 px high at 1024x768. Real-device measurements deferred by the user.
- 088D2: suspension while an entry is pending ends only by account change or the 25 s timeout; check the legacy-server guess at `RoomProvider.tsx:568`; the reconnecting state can show for up to 10 s during Leave; at 320x568 Sit down on the first seat needs a scroll.
- Add `aria-expanded` to the hall searchbox. At 200% text on phones, learners must scroll to reach Rejoin.
- Create PostgreSQL test databases with `createdb -T template0 -E UTF8 --locale=C`.
- Cap the replay buffer `missed` in `sessions/routes/socket.ts` and fail the join when exceeded. Clean up old `room_entry_attempts`. Add the delete-and-reaction slow-join case to `091.test.ts`, and a test that runs the event consumers after cutover (daily minutes, group week). ERD still lacks 0032, 0033 and 0034.
- Media: retired rooms need tombstones beyond the token lifetime, deleted again when they reappear (two kicked people could meet in an emptied room, never with members; older than 091).

## Awaiting user approval
- R2 work, deployment, remote migrations and paid services need approval.
## Accepted exceptions
- 085B partial source withdrawal can lag. The 2 s test limit is not a runtime guarantee. Kick, ban and call leave still require zero bytes.
- 087 after an outage over 30 s, early Retry can return MEDIA_UNAVAILABLE or lack the screen room. Retry manually after cleanup on the same tab. Automatic retries still stop at 30 s.
- Later backend fix: finish old room cleanup and verify both replacement rooms before admission.
## Before release
- Verify LiveKit Cloud revoke_token_ts and signed webhook delivery. Configure webhook.urls for /api/media/webhook and match webhook.api_key to LIVEKIT_API_KEY. Keep 1 s reconciliation and room.auto_create=false.
- Complete remaining live recovery and revocation checks, load testing and end-to-end hall verification. Regenerate the ERD after schema changes.
- Measure 24 avatars on mid-range Android and an integrated-GPU laptop. Target p95 frame time ≤33 ms, initial transfer ≤4 MB and Sit to matching snapshot p95 ≤2 s.
- Confirm deployed migration state and backup before any authorized rollout.
