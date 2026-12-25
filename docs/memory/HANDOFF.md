# Handover: what is left, in order
Writer: the lead of the moment (Claude Opus or Astra). A new lead starts here. How to work: `docs/agents/astra-lead.md` (Codex flow) or `CLAUDE.md`.

## State (2026-12-25, 17:xx Helsinki) — 058 complete, 060 review passed, stop
- Resume on the orchestrator branch with docs/agents/astra-lead.md for BE only and docs/agents/fe.md for FE. Never read a .env file. The user wants automatic continuation with at most three concurrent specs. Refresh this shared handoff and STATUS.md at 5% remaining quota or sooner. Record pending questions, worktrees, SHAs and next steps before yielding to the next Codex lead.
- Orca local run `run_40eabee71d91`, original coordinator terminal `term_5309d41e-d597-4d0f-a845-3e66b80c230b`. When taking over, inspect `orca orchestration task-list --environment local --run run_40eabee71d91 --brief --json` and worker-list once, then use inbox for prior replies. Reuse existing tasks. Never start a duplicate worker or poll. Check git status and log first. The untracked screenshot directories 031 and integrate-1 through integrate-4 predate this work.
- Latest merged code includes 058 at c9e2cb8. The 058 follow-up race fix is d7a7ad4, independently reviewed PASS. Spec 060 built at 9cd069c and independently reviewed PASS, but is not merged. User explicitly said complete 058, record memory, then stop. Never read .env.
- **Claude has stopped and holds nothing open. Astra is the lead from now on** (user, 14:3x: "codex will handle the rest"). Claude commits and merges nothing until the user calls it back.
- Orchestrator branch `Pbi-with-love/r1-foundation`. `main` is older (8d0dc67); push only when the user asks.
- 20 of 34 insights are complete. All specs up to 052, and 055, 055b, 056 and 057, are merged, except the three frontend specs below. The live check of 046, 047 and 057 passed.
- Last full run (batch of 045, 046, 047, 057): typecheck, lint, build and contracts pass. Backend 1365 of 1366 (`group-week.test.ts` timed out, passed alone). e2e 134 passed, 2 timeouts in `groups.spec.ts` (passed alone), 89 skipped. Frontend after the last merge: 1454 of 1455 (`tests/notifications/bell.test.tsx` failed once, passed alone). Probably load; watch these three.
- Who builds: the user's start command for Astra decides. It said backend by Codex, frontend by Neon and Hydrogen (`docs/agents/fe.md`); without that, Sol builds both.
- The user's demo runs on ports 3100 and 4100 with the database `education_online_demo`; it serves this worktree. One browser, server or test database per agent: never use another agent's.

## Tasks
User requested finish 058, update memory and stop this turn. Do not start 048 or any other spec here.
058 is complete. 060 review passed and awaits future user direction for merge. 048 remains next in the roadmap, but do not start it during this stopped turn. Keep Neon and Hydrogen for all UI changes.
1. **058 small faults from the live check and reviews (fe).** COMPLETE. Merged at HEAD after independent PASS. Race fix d7a7ad4 and regression test. Follow-up focused tests 26/26, full units 1482/1482, e2e 139 passed / 89 skipped, lint, typecheck and build passed. User asked to stop after recording this. Spec `docs/specs/058-fe-live-fixes.md` at `d43c5f7`. Neon and Hydrogen assigned in Orca run `run_40eabee71d91`, task `task_7c75ff2edaa4`. Build complete at 8071165 from base 751bfb4. Independent Neon review task_329a31c8b8e5 pending. Send fixes to ctx_ea1a591d7a58 on FAIL. After PASS merge and dispatch 048 on port 3148. The 19 untracked screenshots are in the worker worktree.
   - Approved session.tsx for role loss and configurable e2e origins before test freeze. Use E2E_ORIGIN=http://127.0.0.1:3158 with the temporary config when verifying 058.
   - Red commit 9882fca. Approved only the optional roomId override in the existing fixturePreview helper outside the red commit. Verify the second room ID and unchanged red test paths at review.
   - Additional approval outside the red paths for one separate legacy test change. frontend/tests/admin/rules.test.ts:61 now expects Post for post. Verify the toString fallback still expects Text.
   - `features/groups/GroupReportsDialog.tsx:91`: "Delete" is still offered after the message is gone, and a click does nothing visible.
   - `features/groups` `GroupChat.tsx:233`, `pages/Group.tsx:337`: at 1440x900 the message field is about 23 px below the fold; from 768 to 1023 px an empty 64 px strip at the bottom.
   - `features/notes/NoteCard.tsx:7`: dates follow the browser language in an English page. One shared helper (`formatDateLabel` in `features/social/rules.ts`).
   - Admin: `pages/StudyRoom.tsx:114-122`: Back during the entry request still enters the room; "Look into this room" can be clicked again while joining, and each entry writes a log line. `app/AdminPages.tsx:19-22`: "Admin" stays if `/me` fails after giving up the role. A group message's report shows no place.
   - From the last live check: the admin list calls a post report "Text" (`features/admin/rules.ts:64,82`); `SummaryView.tsx:39` has the same date fault as `NoteCard.tsx`; a board question with only an accepted answer shows the heading "Other answers" with nothing under it.
   - Tests from the reviews of 039 and 056: listed in `STATUS.md` under "Later".
2. **048 posts (fe):** `docs/specs/048-fe-posts.md`. Insight S15. Needs 045 and 047 (merged). An entry in "About me" with a post needs `postVersion` and its own text.
3. **053 weekly goal, challenge, ranking (fe):** `docs/specs/053-fe-challenge-and-ranking.md`. Insights E7, S8. After 048.
4. **054 study profile, desk, share links (fe):** `docs/specs/054-fe-study-profile.md`. Insights S5, S9, E8, E20. After 053. The text "This is your page" (046) must name the desk.
5. **059 backend merged** at 381ae48. Independent Astra PASS on 2cd1b6e (71 tests and live two-client check). Sol post-merge backend and contracts task task_08413bcc6f05 uses education_online_test_059 and dedicated Redis 6459/9. Passed at 381ae48. Backend 1373/1373, contracts 126/126, lint and typechecks clean. Both dedicated stores retained. No rerun needed.
   - **060 frontend** docs/specs/060-fe-room-authors.md (da7ebea) consumes room:authors-cleared. Build at 9cd069c with red 920ba119. Independent review PASS at task_5214d4af5ec0. All 1461 unit tests, lint, typecheck and build passed; full e2e review 139 passed, 89 skipped, 0 failed. 12 screenshots under artifacts/screenshots/060. Not merged. No action until user asks to resume.
6. **Live check** of 048, 053 and 054, then `STATUS.md`. Now 20; expected 21 after 048, 23 after 053, 27 after 054. 27 is the ceiling: E4, E10, E13, E14, E15, E16 and E18 need material, keys or decisions that do not exist.

The specs 048, 053 and 054 were written before 046, 047, 051 and 052 were built: check their facts against the code before the build.

## Waiting for the user (do not start)
- Backend folders into `routes/ services/ repositories/ policies/ cache/` per module: the user must approve the tree first.
- Push to `main`; migrations 0003 to 0028 on Supabase (`backend/migrations/README.md`, backup first); the new database password; the README rewrite (it does not name `npm run admin:grant -w backend -- <email>`).
- Defaults in use until the user says otherwise: silent viewers see video; old messages stay without a name after an account is deleted; deleting a group deletes its open reports; 041's text "nobody else sees it" is not true for a note shared with the group.

## Numbers
Next free migration 0029, next free spec 061.
