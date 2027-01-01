# Lead handoff
**Update in place.** Replace outdated lines. Never prepend updates or logs. Keep this file within 60 lines and each merged item on one line.
## START HERE
- Integration branch `Pbi-with-love/r1-foundation` in `../r3-lead-integration`. Check current HEAD with `git rev-parse --short HEAD`.
- Sol writes code and ships. Opus designs, writes specs and reviews. Terra verifies. At 45% weekly Claude usage, commit work in progress, update HANDOFF and stop all work.
- Worker worktrees come from the main repo, where `r1-foundation` is old. Use `--base-branch r3-step2-reviewed` after fast-forwarding it.
- 088D direction: the 2D view keeps every current Explore function, never the reduced 088C list. 3D is woven into existing Nexus functions for UX, not bolted on. Approved preview guides the look; pixel equality is not required. Existing Explore tests stay unedited. Switching views keeps search, filters, selected table and Quick study.
- On phones, video shows only on the Video tab. The repository stays public and Public stays preselected on the first seat. Clicking a table walks there before opening Preview in the app and design previews.
## Active work at 2027-01-01 15:20
- PR #3 (`r3-integration` to `main`, the user said yes if CI is green) is OPEN and red at `6c9327df`, run 53142980372; three new points, first thing to do next. (1) Check before calling it timing: backend `082-replay.test.ts:29`, after a ban the retired caller is disconnected but counted 695 bytes after retirement, expected 0; packets in flight at the sample or a real late stop? (2) `onboarding.test.tsx:145` and (3) `social/sharing.test.tsx:78` read content with getBy before it is loaded. 094 and 097 points are green. CI fails one or two other tests per run: look through all tests for getBy right after a first findBy, repeat under load. After a green run: `~/orca/nexus-test-stores/merge-when-green.sh <pr> <sha>`.
- 095 (`47aef48a`) and 096 (`3603fe94`) are merged (`cc226e77`, not yet on `main`). Full run: typecheck, lint, build and contracts pass, backend 1668/1668, frontend 2056/2058 (`architecture.test.ts:221`, `style-rules.test.ts:153` from `hall/effects.ts:220`), 088*/096* GPU e2e 39 passed, 2 failed (`088G.spec.ts:94`, `:118`).
- Then, without asking for the design again: fix the four red tests above, stop the old server, run migration 0035, start the new server, update the demo. Putting it into `main` needs a separate yes. The original library stays in `~/Documents/Anh_Tai/nexus-r3-design` and in git (`frontend/public/hall` before 096).
- Spec A, in work as 099, decided by the user 2027-01-01: the room's type alone decides. At a public table every seated learner's name shows in the hall and friends see the table; private and group rooms stay out of the hall. Remove the Public/Private choice from the table panel and from Friends, and the unset-means-private rule on the server (CONTRACTS `HallVisibility`, `PUT /api/users/hall-visibility`). Earlier stored Private choices stop counting. Keep one plain sentence before Sit down that the name will be visible; keep bans, blocks and the silent-watcher rule. Permission change: deep review.
- Spec B, in work as 100, bug reported by the user: after Preview and Sit down the app opens the room at once; nobody pulls the chair out and sits. Cause: `HallView.enter` calls `onEnter` directly and the `SitDown` clip is set up in `avatarLoader.ts:401` but never played. Reference: preview `scene.js` (`chairIn`, same curve as `anim.chair_pull`). Play it after the server accepts the seat, then show the seated view; no animation with reduced motion; a refused seat plays nothing. Build on 096.
- Spec C, in work as 099, bug reported by the user, with A (same data, same rule): in the walking view everybody has one and the same avatar; seated at a table each has their own. Cause: the hall's seat data carries names only, no `look`, so 096 `sceneRuntime.ts:860,876` draws everyone with `DEFAULT_LOCAL_AVATAR`; the room's seating (`contracts/src/hall.ts:154`) does carry `look`. Send `look` with each visible seat in the hall, use it for near avatars and for crowd figures (`crowdLoader.ts` already takes skin, hair and colours), and refresh when somebody saves a new look. Up to 100 people: watch payload size and the triangle budget with mixed outfits.
- The designer's task is finished. Glasshouse, observatory and café stay design only.
- Codex is out until 2027-01-01 19:18 EET. Claude is at 44% weekly; all work stops at 45% by the user's rule. No worker is running.
## Integration status
- GitHub `main` is `17ab7bbe` (PR #2, head `d985ef29`), where CI was red. 094 and 097 repair it; see PR #3 above.
- Full run on `59a29e40`: root typecheck, lint and build passed, with three.js outside the entry chunk. Backend 1665/1665, frontend 2027/2028 with the editor flake covered by 094, GPU e2e 257 passed and 102 skipped, and LiveKit `webrtc-late` 2/2.
## Operating rules
- Everything in `/tmp` was lost at the 14:14 restart. The isolated stores and demo now live in `~/orca/nexus-test-stores`. After a restart, go there and source `env.sh`. Start `postgres -D pg -h 127.0.0.1 -p 55491 -k ''`, `redis-server --port 56391`, `demo/run.sh` and `node demo/bots.cjs` there.
- Follow `CLAUDE.md`. Serialize heavy commands with `HEAVY_ALONE=1 bash scripts/heavy.sh`. Use isolated local stores only.
- No push, Cloud, remote DB, .env, preview edits or new dependencies. Restore locked dependencies only where needed. See `docs/agents/fe.md` for frontend rules. No Neon. R2 work, deployment, remote migrations and paid services require approval.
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
- 093 (merge `142cdd47`) closes the six hall leftovers of 091/092: ban filtering of Friends signals, seat departure under a preview lock, replaced hold, coalesced table signals, bounded attendance reads, and the 082 Watch flake (its first receiver sample could be incomplete).
- 088H (merge `d7f8f7cb`) stabilizes frontend tests and retries the seated 3D import after a failure. 088I (merge `59a29e40`) ships smoother hair and plants in hall 1 (nine GLBs, no code).
- 094 (merge `3d5da5f8`) clears a published draft when publish completes as the reopened post form appears and fixes the three CI failures.
- 097 (merge `c0c3e247`) steadies timing in frontend tests and one backend media test: frontend 2030/2030 twice, the backend file 10/10, typecheck and lint passed on `6adfa9ee`.
## Later
- 096: pool avatars instead of creating and disposing them as the camera turns; measure frame rate on a real phone and a weak laptop (the one-off shadow refresh is above the triangle budget); remove unused `pickDrawnSeats` and `nearestTableAnchor`; fix "1 more people" screen-reader wording; check seat 10 at window tables on phones.
- Add a regression test where the learner types new text before the late answer arrives. Backend imports `playwright` without declaring it in `backend/package.json`.
- `webrtc-late` is opt-in (`LIVEKIT_E2E=1`); set a loopback `rtc.stun_servers` there.
- 088D3: header and action bar are not laid over the scene and the camera sits farther than `web_table.webp`; the 3D scene is only 269 px high at 1024x768. Real-device measurements deferred by the user.
- 088D2: suspension while an entry is pending ends only by account change or the 25 s timeout; check the legacy-server guess at `RoomProvider.tsx:568`; the reconnecting state can show for up to 10 s during Leave; at 320x568 Sit down on the first seat needs a scroll.
- Add `aria-expanded` to the hall searchbox. At 200% text on phones, learners must scroll to reach Rejoin.
- Create PostgreSQL test databases with `createdb -T template0 -E UTF8 --locale=C`.
- Cap the replay buffer `missed` in `sessions/routes/socket.ts` and fail the join when exceeded. Clean up old `room_entry_attempts`. Add the delete-and-reaction slow-join case to `091.test.ts`, and a test that runs the event consumers after cutover (daily minutes, group week). ERD still lacks 0032, 0033 and 0034.
- Media: retired rooms need tombstones beyond the token lifetime, deleted again when they reappear (two kicked people could meet in an emptied room, never with members; older than 091).
## Accepted exceptions
- 085B partial source withdrawal can lag. The 2 s test limit is not a runtime guarantee. Kick, ban and call leave still require zero bytes.
- 087 after an outage over 30 s, early Retry can return MEDIA_UNAVAILABLE or lack the screen room. Retry manually after cleanup on the same tab. Automatic retries still stop at 30 s.
- Later backend fix: finish old room cleanup and verify both replacement rooms before admission.
## Before release
- Verify LiveKit Cloud revoke_token_ts and signed webhook delivery. Configure webhook.urls for /api/media/webhook and match webhook.api_key to LIVEKIT_API_KEY. Keep 1 s reconciliation and room.auto_create=false.
- Complete remaining live recovery and revocation checks, load testing and end-to-end hall verification. Regenerate the ERD after schema changes.
- Measure 24 avatars on mid-range Android and an integrated-GPU laptop. Target p95 frame time ≤33 ms, initial transfer ≤4 MB and Sit to matching snapshot p95 ≤2 s.
- Confirm deployed migration state and backup before any authorized rollout.
