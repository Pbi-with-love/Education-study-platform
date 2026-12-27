# Handover: what is left, in order
Writer: the lead of the moment (Claude Opus or Astra). A new lead starts here. How to work: `docs/agents/astra-lead.md` (Codex flow) or `CLAUDE.md`.

## State — R2 Wave 3, one of three merged
Wave 3 base 2fc5b55, run_0c8bf66d9b39. Three Neon dispatches, no further specs until reviewed, merged and verified together. Heavy browser runs serialized. Close owned browsers after use. Discuss lobby after Wave 3.
- 073 private plan in People and focus return — ctx_ea9cddda6e46 task_ef7d93444216 port 3173. Red 471c192. Approved msg_30adede819b6 only two opener lookups before modal opens (26112c3). Approved msg_700d01fc0b74 separate E2E correction for two Dashboard opens and unchanged GET count on room entry (70d1469 and 57597be, combined diff verified). Neon msg_b506f9d21716 candidate fa63df3, only three scoped source files after 57597be. 1681/1681 units, 8/8 focused E2E, lint and typecheck passed. Cleanup confirmed. Independent Astra PASS msg_a4e9dea09295, 4/4 focused units and 8/8 mocked Chromium checks. Merged 6c96ed4. Live integration pending. Hook still flags existing 048 optional consent postId.
- 074 join as a member with both devices off for one visit — ctx_6e8e472ca99d task_88b7ff1eac57 port 3174. Red a9f6e75. Approved msg_07b7055fc7fe exact inviteCode query in preview stub only (0135b1f). Neon msg_ad78c62c5391 candidate 9cbbcc6, 1687/1687 units, 3/3 E2E, lint and typecheck passed. Cleanup confirmed. Astra FAIL msg_89ed30d2a2eb. Switching off the last selected device during delayed quiet entry removes pending status. Neon fix task_743807eebae4 ctx_6d5e64e39a56 dispatched. Require independent fix review including mobile Chat opened explicitly after joining.
- 075 session-only question bookmarks — ctx_194fa7ef8dad task_6fbb053d9d94 port 3175. Red 1afd063. Approved msg_0c7e3a4c38e6 only one Back to rooms click after Leave in E2E, preserve zero bookmarks on rejoin (a9b3a1a). Legacy Vote queries match bookmark labels too. Approved msg_d860d4171ea9 scoped 075 matcher correction with question context in accessible description. Rerun legacy and full checks.

Wave 2 merged through d3cd35d. Live 7/7 on d431977. Only Dashboard header layout changed since live. Affected checks passed individually, no single clean full FE run. Next independent R2 slices are private plan in People, quiet member entry, and session question bookmarks. After Wave 3 discuss the lobby with the user before scope changes.

## Wave 2 results
- Wave 2 FE msg_19eb150e44c5 at d431977. Typecheck, lint and build passed. Unit timeouts passed 28/28 on affected rerun. E2E 185 passed, 100 skipped, 2 failed. Group challenge rerun 4/4 passed. Dashboard 375 first section y244 exceeds 200 twice. FE browsers and server closed. Neon msg_3742f4e5091b fixed layout in 88c96be on 0a09cd6 with frozen tests. First section y196 at 375, y192 at 1024 and 1440. 7/7 E2E and 12/12 targeted units, typecheck, lint and build passed. Browser cleanup confirmed. Independent PASS msg_bc33b6eac03d at 88c96be. Merged d3cd35d. Follow up in 073 on Escape returning focus to body instead of the plan opener.
Sol PASS msg_e3070baf0a04 at 53581bd. Full backend 1400/1400 and contracts 134/134, typechecks and lints clean, local migration 0029 and cascading owner FK verified. Redis 6475 closed. Backend and contracts unchanged through d431977. Live integration msg_87e0d59245cd PASS 7/7 at d431977, 32/32 focused FE tests, 134/134 contracts, zero page errors. Browsers and services closed. 071 mobile follow-up PASS msg_b50c596062a0. Verified Greek search match and filtering at 375×812 with zero overflow or page errors. Lead inspected ../r2-wave2-live-check/artifacts/screenshots/integrate-r2-wave2/071-question-search-375.png. Cleanup confirmed. Extra FE full run interrupted by host pause, 13 timeouts. BE test runner rejected live DB name, rely on separate Sol suite.
Run run_0c8bf66d9b39, base a858a1d. At most three specs per wave. Handle worker_done before memory updates. Independent Astra review, merge, combined suites and live checks. Close owned browsers after every run. On quota exhaustion wait for Neon.
- 068 private plan BE independent PASS at 1d6a4d8, merged e7d0570. Migration 0029 local only. Verified live with 069.
- 069 private plan Dashboard — previous dispatch ctx_4eaa54486573 stopped at stale quota dialog. Same task task_9fb58c3ad4e7 retried with Neon ctx_2c1fad0f7435 on original worktree. Candidate 7386fd7. Astra FAIL msg_f3eba9581157. Neon fix task_7a88160f5afd ctx_45541973ef33 completed msg_750951fcbafe. Red a32db49, fix 9811858, frozen tests unchanged. Astra task_a035579eb70c FAIL msg_0c0f3a373e54 on stale conflict recovery. User notified after second FAIL. Neon ctx_c44662fe6373 task_bcce926982d7 completed msg_8e772c008ceb on 9811858. Red 408c8b8, fix d3ca78f. Independent Astra PASS task_7402b39c0013 msg_f9626fa689eb. Merged d431977. Hook still flags pre-existing 048 optional consent postId.
- 070 collapse people panel — Neon ctx_28528440549a resumed. Approved only four selector corrections after 10f6f6a in separate test commit (msg_07f15a7cc227). Corrected baseline 0b547c6, candidate 2829690. Independent Astra PASS task_7499b7d85179, merged 53581bd.
- 071 room question search — Neon ctx_a3d7a6bf952b resumed. Original red 6170724, Astra FAIL fa94027 msg_7ae13e24d67a. Regression 40ee640, fix 2c59a90. Fix-only Astra PASS task_4a5804143e90, merged 8eecd23.
- 072 exam timers — red e82366a, feature 3c74371. Neon verified legacy count failure and extended coverage to all five choices in 4bc8641. Astra PASS task_200d13032435. Merged 4ccf843. Original report msg_736bee838b4e includes design and screenshots.

## Wave 1 results
062–067 merged. FE 1645 units, build, typecheck and lint passed. 3e33df4 independent PASS merged 77102b1. Full E2E 176 passed, 100 skipped, 2 timeouts. Targeted verification msg_77f8447d2204 passed 15/15 at original limits with retries off. No single clean full run. Browser cleanup confirmed.
- BE full checks b11e518 — PASS msg_25d07fead2d3, backend 1393/1393, contracts 131/131, typechecks and lints clean. Dedicated Redis 6470 stopped.
- Real local integration b11e518 — PASS msg_d12aeea63918 including modern and legacy clears and solo recovery. Eight screenshots in ../r2-wave1-live-check/artifacts/screenshots/integrate-r2-wave1/. Extra all-complete live scenario timed out locating a second-room checkbox. Playwright CLI empty, ports 3171/4171/6471 closed.
User authorised continuing R2 automatically after successful integration, up to three independent specs per wave after Wave 2. Resolve failures before the next wave.
- 067 BE rejoin — Base 50492b7, red 7c6b99f, production fix 2d42685, observer synchronization correction 37d9bef verified by Terra. Astra PASS task_e45c3ce0fc66, merged b11e518. Decision B msg_7a9e86e352d4. Another ready same-member tab wins, even after legacy clear. Keep solo reconnect. Verify both 063 and 067 together live.
- 062 BE presence — Sol ctx_7c54dbbe9665, red 464990f, candidate 5938455 verified by Terra. Independent Astra PASS task_b181342d063a. Merged at 7f2cc04. Verified live with 063 and 067.
- 063 FE presence — Neon ctx_a6b535a725f0, red 821b49d, approved legacy label correction 0bdf8df, candidate 7fc096c. Astra FAIL task_bd6f6428ca8b. Neon added rejoin tests 50b11cc and typed emit fix 60c3aa1. Astra fix-only PASS task_cad97354cb40. Merged de3d2dd. Live precedence verified.
- 064 FE plan order — Neon ctx_28da558e8204, red 5f6fb5a, candidate 0a02c94. Independent Astra PASS task_3576b0fee971. Merged at 9025298. Primary live flow passed.
- 065 FE help filters — original red 2f6f305, FAIL 6d146f4 lost unsent answers. Neon ctx_6d315520a487 added regression f571a7a5 and fix a76e7b7. Astra fix-only PASS task_b8f2e58b3b54. Merged ce2f3d9.
- 066 FE session recap — Neon ctx_ae7f1e44b84e, initial red eed8b01, corrected baseline 72555a6 (approved clipboard setup move only), candidate 26fa81a. Independent Astra PASS task_57ad9ec2cb51. Merged at d097b43. Primary live flow passed.

- 2026-12-26 — [Codex workflow](../agents/astra-lead.md) updated for future work. Astra high on specs, Neon and Hydrogen on FE, Sol and Terra on BE, independent Astra review. Five parallel specs applied to Waves 1 and 2 only.
- [R2 study space](R2-STUDY-SPACE.md) approved for implementation. Wave 1 run `run_0c7bdecce106` for 062–066. Base includes origin/main 5d71ff7. Handle every worker_done before memory updates. Independent of R1 insights.
- **27 of 34 insights are complete, merged and seen live. The previous stop was lifted for R2 only.** The Claude round is complete.
- Before the R2 memory update, `Pbi-with-love/r1-foundation` and `origin/main` both pointed to 5d71ff7 (includes 061). Production deployment remains unverified. All specs up to 060 are merged (048 f5668a4, 053 828dc09, 054 e995382 and 94e76e4, 060 de58de0).
- Last results: typecheck, lint and build pass; contracts 126 of 126; frontend units 1620 of 1620; backend 1373 of 1373 (at 381ae48, unchanged since). Last whole e2e run: 162 passed, 100 skipped, 3 failed; repaired, see task 1 for the newest run.
- Live check of 048, 053, 054 and 060: no fault. Set by SQL there and so not seen live: focus time from a real timer, the end of a 7-day challenge, the surprise draw.
- The insight E7 counts without audience voting and AI judging, which are not built.
- The user's demo: ports 3100 and 4100, database `education_online_demo`. Never use another agent's browser, server or test database.
- `node_modules` of the merged worktrees up to 057 were removed to free the disk (`npm ci` brings them back).

## Tasks (none may start without the user's yes)
1. Done 2026-12-25: spec 061, folders inside the backend modules (merge 8c01700). Backend 1383 of 1384 (`group-week.test.ts` timed out under load, passes alone 7 of 7), whole e2e 165 passed, 100 skipped, 0 failed. **Stopped again: nothing starts without the user.** Later: import from `entry.ts`, `view.ts` and `reports.ts` directly and drop the re-exports in `rooms/services/service.ts`.
2. Consent for a quote carries `postVersion` but no post id: a note that moves to another post with the same version while the dialog is open gets an "Agree" for a post nobody read. An optional `postId` closes it (contract: requested).
3. Long files: frontend only: `features/room/state/{RoomProvider.tsx,roomReducer.ts,roomConnection.ts}`, `ActiveRoomView.tsx`.
4. The other small points: `STATUS.md` and `OVERNIGHT.md`, "Later".
5. Not possible now, they need material, keys or decisions: E4, E10, E13, E14, E15, E16, E18.

## Waiting for the user (do not start)
- Verify deployment and the status of migrations 0003 to 0028 on Supabase (`backend/migrations/README.md`, backup first); the new database password; the README rewrite (it does not name `npm run admin:grant -w backend -- <email>`).
- Defaults in use until the user says otherwise: silent viewers see video; old messages stay without a name after an account is deleted; deleting a group deletes its open reports; 041's text "nobody else sees it" is not true for a note shared with the group.

## Numbers
Next free migration 0030, next free spec 076.
