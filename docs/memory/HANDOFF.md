# Handover: what is left, in order
Writer: the lead of the moment (Claude Opus or Astra). A new lead starts here. How to work: `docs/agents/astra-lead.md` (Codex flow) or `CLAUDE.md`.

## State — R2 Wave 2 waiting on Neon quota
User requires waiting for Neon to resume before continuing. No substitute FE agent or new work while blocked.
Keep all five current specs (068–072) running through completion. From Wave 3 onward, run at most three specs concurrently per wave.
Run run_0c8bf66d9b39, base a858a1d. Handle every worker_done before memory updates. Independent Astra review, merge, combined suites and live checks. Close owned browsers after every run.
- 068 private plan BE independent PASS at 1d6a4d8, merged e7d0570. Migration 0029 local only. Live integration awaits 069.
- 069 Neon ctx_4eaa54486573 paused on Antigravity quota msg_rest_ba60cfcd9570e1b52ca44245. Reset 2026-12-26 21:10:10 UTC. One-time automation Automation_3f28d7d53b748191aa776a165d02eed6 for 23:12 Helsinki to resume 069 only if still blocked. Reuse ../069-fe-private-plan with uncommitted Dashboard, study-plan/ and studyPlanService.ts. Do not reset. Neon amended 37c3a06 to ff61960 despite separate-commit instruction. Original retained locally in refs/orca/audit/069-original-red. Audit mock changes vs original, confirm frozen tests, run outstanding checks and require independent review.
- 070 collapse people panel Neon ctx_28528440549a quota paused after red 10f6f6a. Preserve uncommitted changes in ../070-fe-fold-people. No CLI browsers or listener on 3170. Reset 21:26:52 UTC. Automation_bc7016e366a481919ca24594eca695f9 at 23:29 Helsinki for 070, 071 and 072 if still blocked.
- 071 room question search Neon ctx_dfc741692c87, red 6170724, candidate fa94027. Astra FAIL msg_7ae13e24d67a. Fix dispatch ctx_a3d7a6bf952b quota paused. Greek ΚΟΣ must match ΚΟΣΜΟΣ in both fields and focus reveal. Review only the fix after Neon resumes.
- 072 exam sprint timers Neon ctx_9a58eddceab0 quota paused after red e82366a. Preserve uncommitted RoomHeader.tsx and constants.ts. Both 071 and 072 reset 21:26:51 UTC.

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
Next free migration 0030, next free spec 073.
