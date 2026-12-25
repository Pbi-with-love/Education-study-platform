# Handover: what is left, in order
Writer: the lead of the moment (Claude Opus or Astra). A new lead starts here. How to work: `docs/agents/astra-lead.md` (Codex flow) or `CLAUDE.md`.

## State (2026-12-25, 12:50)
- Orchestrator branch `Pbi-with-love/r1-foundation`. `main` is older (8d0dc67); push only when the user asks.
- 16 of 34 insights are complete. All backend specs of the plan are reviewed.
- Merged at 12:30: 045 posts (backend), 046 following, 047 question board, 057 new login and register pages. The full suites run now; the live check follows. Done by Claude; this line changes when it is finished.
- The user stopped new specs after 047 and then gave the rest to Astra. Codex is out of quota until 2026-12-28 02:59.

## Tasks
1. **058 small faults from the live check and reviews (fe).** No spec file yet; write a short one.
   - `features/groups/GroupReportsDialog.tsx:91`: "Delete" is still offered after the message is gone, and a click does nothing visible.
   - `features/groups` `GroupChat.tsx:233`, `pages/Group.tsx:337`: at 1440x900 the message field is about 23 px below the fold; from 768 to 1023 px an empty 64 px strip at the bottom.
   - `features/notes/NoteCard.tsx:7`: dates follow the browser language in an English page. One shared helper (`formatDateLabel` in `features/social/rules.ts`).
   - Admin: `pages/StudyRoom.tsx:114-122`: Back during the entry request still enters the room; "Look into this room" can be clicked again while joining, and each entry writes a log line. `app/AdminPages.tsx:19-22`: "Admin" stays if `/me` fails after giving up the role. A group message's report shows no place.
   - Tests from the reviews of 039 and 056: listed in `STATUS.md` under "Later".
2. **048 posts (fe):** `docs/specs/048-fe-posts.md`. Insight S15. Needs 045 and 047 (merged). An entry in "About me" with a post needs `postVersion` and its own text.
3. **053 weekly goal, challenge, ranking (fe):** `docs/specs/053-fe-challenge-and-ranking.md`. Insights E7, S8. After 048.
4. **054 study profile, desk, share links (fe):** `docs/specs/054-fe-study-profile.md`. Insights S5, S9, E8, E20. After 053. The text "This is your page" (046) must name the desk.
5. **059 small backend round.** No spec file yet; write a short one.
   - `discussion/notes.ts`: someone who leaves a group and comes back shares the note again without being asked: clear the share flag on leaving.
   - `social`: a suspended person I removed is missing from `GET /removed` until reinstated, so the suspension can be guessed.
   - Account deleted while others are in the room: they see the old name until a reload (live event, then a small frontend change).
6. **Live check** of 048, 053 and 054, then `STATUS.md`. Expected: 20 after 046 and 047, 21 after 048, 23 after 053, 27 after 054. 27 is the ceiling: E4, E10, E13, E14, E15, E16 and E18 need material, keys or decisions that do not exist.

The specs 048, 053 and 054 were written before 046, 047, 051 and 052 were built: check their facts against the code before the build.

## Waiting for the user (do not start)
- Backend folders into `routes/ services/ repositories/ policies/ cache/` per module: the user must approve the tree first.
- Push to `main`; migrations 0003 to 0028 on Supabase (`backend/migrations/README.md`, backup first); the new database password; the README rewrite (it does not name `npm run admin:grant -w backend -- <email>`).
- Defaults in use until the user says otherwise: silent viewers see video; old messages stay without a name after an account is deleted; deleting a group deletes its open reports; 041's text "nobody else sees it" is not true for a note shared with the group.

## Numbers
Next free migration 0029, next free spec 060 (058 and 059 are taken above).
