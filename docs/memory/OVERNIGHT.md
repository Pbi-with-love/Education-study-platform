# Overnight log, 2026-12-24
Owner: Opus. What the user needs to know in the morning: problems, choices made alone, things only they can do.

## Goal (user, 03:10)
Stretch target 25 of 34 insights by morning, run on the normal cycle without asking; log problems and keep building; summary in the morning. Order: foundation 012-022 → R1 (12) → R2 without AI: E6, S3, S14, E17 (16) → R3 on existing data: S1, S4, S2, S7, S15 (21) → E7, S8, E8, E20, S5, S9. An insight counts only when its specs passed review and are merged. No AI, email or other external service; no fake content.

## Only the user can do
- Change the Supabase database password. It is in plain text in the git history of a public repo (`CLAUDE_AlreadyImplement.md`). Deleting the file does not remove it from history.
- Apply the new migrations to the remote database after reading them (command in the spec 014 section of STATUS). The list now includes `0011_questions.sql` (spec 024) and `0012_rhythm.sql` (spec 025).
- After migrations 0008 and 0009 are on the remote database, run `npm run progress:rebuild` in `backend/` once (specs 019, 019b); older days show 0 until then.

## Choices made alone
- Work stays on `Pbi-with-love/r1-foundation`; `main` was not pushed, because nothing here needs it.

- Opening a room link or pressing F5 shows a "Join room" button; camera and mic never start without a click (spec 020).
- Added spec 014b: the backend becomes a modular monolith before new features, checked by a test in CI (user asked for modular code).
- Silent viewers keep receiving video, as today (spec 015).
- Login limit is per IP: 10 wrong passwords lock login for everyone on that network for up to 15 minutes (spec 015b).

- If the whole room or the server is gone for more than 30 s, the session ends and its timer is cancelled (spec 017/018).
- A focus cycle counts for the streak when the user was there for at least half of it (spec 019).
- Days are UTC days until onboarding stores the browser's time zone.

- Only the host and moderators can delete other people's messages or remove a question; a member who holds the controls while the host is away cannot (spec 026).
- Deleting an account removes the user row; their messages stay as "Deleted user" (spec 026b). Say so if you want the texts erased too.

- Study groups: only the owner invites; a week counts for the group streak when 2 or more members study together for at least 10 minutes (specs 032, 033).
- Notifications stay inside the app: there is no email or push provider (spec 035).

## Problems
- Existing bug, fixed by spec 019: if awarding an achievement hits an SQL error while joining a room, the server answers 200 but saves nothing.
- Do not release specs 016/016b without 017: until 017, a closed tab keeps its seat, so a room can look full.
- Default taken: a moderator may kick or ban another moderator, never the host (spec 016b).
- Spec 020 failed review twice (false zeros while loading; then a full-page spinner on each refetch, caused by the first fix). A fresh Claude Sonnet 5.6 worker fixed it; round 3 passed.
- Nobody reads a report about a room host without moderators, or about a group owner: the system has no admin role. The user must decide.
- 04:50: backend switched to the fallback flow (user agreed): Codex had 10% of its 5-hour window left, 74% of the week. From 016 on, separate Sonnet 5.6 workers write tests, implement and verify; Opus reviews. Back to Astra after the window resets at 08:11.
- Spec 015b failed review twice (stale cookie could log B in as A, correct logins could lock the IP, a silent Redis hung logins). A fresh Claude Sonnet 5.6 worker has the last fix.
- 05:20: spec 015b failed a third time (a silent Redis handshake is never dropped); the user approved one more fix round.
- The user saw the app and finds the UI weak: spec 031b is a full redesign by Neon with the ui-ux-pro-max design and ui-styling skills and the taste skill, after 031 and before 022.
- 05:44: spec 015b failed a fourth time (reconnects pile up sockets while Redis is silent and requests are rapid); the user approved this fix round.
- **05:45, user rule for the rest of the night: the orchestrator decides alone; what is not sound is parked and asked in the morning.** So: pick the redesign direction at the gate (highest score, tie: A). A spec that still fails after its fix rounds is parked unmerged, work that does not depend on it goes on. This does not cover `IDEAS.md`, pushing, `main`, the remote database or secrets.

## Ask the user in the morning
- Redesign: I chose direction A "Study lamp" (9/10, tie with C) and asked for more colour. Pictures of all three: `~/Downloads/nexus-ui-directions/`. Changing the hue later means changing the tokens in `frontend/src/index.css`.
- Follow and feed (042): following needs no approval, but only people who share something can be followed; there is no app-wide block, removing a follower keeps them out quietly; goals are shared as a count, not their text; follower lists are private, counts are public. OK?
- Study buddies (043): only people who also share something (042) take part; the usual part of the day counts public rooms only; 5 people per 7 days, dismissed people never come back. OK?
- Q&A board (044): nobody inside the app looks at board reports; 3 reports from accounts at least 7 days old put a text behind a click-to-show cover. The asker may remove answers under their question. Questions from private rooms may go on the board, by their asker only, without a hint of the room. A deleted account's questions stay without a name; withdrawing a question erases its answers. OK?
- Posts (045): editing a post asks the quoted people again and hides their words until they agree; "notable this week" needs 5 helpful marks from accounts at least 7 days old, so it is often empty at first; posts are public at once and are erased with the author's account. OK?
- People page (046): switching on sharing asks no second question (the explanation stands above the switches); names in the chat do not open the person's page, only the room's people menu does; no people search and no "invite to my group" button on a suggestion. OK?
- Board and posts pages (047, 048): questions are published from a "My questions" page only, because a button in the summary would reveal who asked; the board never marks "your question" openly; the report dialogs say plainly that nobody at Nexus reads these reports yet; unsaved post text survives a refresh but not closing the tab. OK?
- Weekly challenge (049): measured by completed group timers with at least 2 members present, at most 240 minutes a day; opponents are invited with a code shared outside the app; no viewer voting (cannot be honest without AI or opening private rooms). OK?
- **Friends ranking (050), the main question:** only public rooms count, so people who study only in their group's room have 0. Counting private rooms would let friends see that someone studies privately. Friends = follow each other and both opted in; only places 1 to 3 are shown. The week starts Monday 07:00 in Vietnam. OK?
- Virtual desk (051): a surprise item has a 1 in 3 chance once a day after a completed focus timer, no duplicates, misses are not announced (alternative: a sure item every third such day, less like gambling). Surprises are on at first, showing the desk to others is off. OK?
- Share links (052): never expire by themselves but can be revoked; the numbers are frozen on the day the link is made and include private-room minutes as one total. OK?
- Challenge and profile pages (053, 054): a challenge result never says "won" or "lost", only which group had more timer time; the challenge code is pasted, not a link; desk items are placed through a menu, no dragging; the share page has only a "What is Nexus?" link, no invitation to register. OK?
- When hosting the frontend: send `X-Robots-Tag: noindex` for `/share/*`.

## State at 06:12 (the orchestrator hit its Claude usage limit)
- Merged: 012, 013, 014, 014b, 015, 015b, 020, 021, 031 (9 specs). Insights complete: 0 of 34.
- Running: 031b by Neon (dispatch ctx_44195a2dbc69, direction A, gate answered); 016 red tests by a Sonnet 5.6 test-writer (ctx_e5d4a5ecaa75, database education_online_test_016, Redis /5), which may stop at the same limit.
- Specs 042, 043, 044 written. 045 was started and stopped: write it again (posts from discussions, migration 0021).
- Next: 016 implementer in the same worktree, then verifier, reviewer, shipper; Astra again from 08:11. Review 031b when it reports, then 031c, then 022.
- Run backend tests alone: one login test is slow under parallel load.
- 08:23: resumed after the limit reset. 045 is written. 016: red tests d1e5d2b by Sonnet, Astra implements (Codex quota is back). 031b: review round 1 failed on 11 small points, Neon fixes them.
- 09:30: merged 016, 016b, 031b, 031c (13 specs). 017 with Astra since 09:20. Neon waits: 022 needs 018. Leftovers of 031c are in spec 022.

## User answers, 2026-12-24 about 10:30
- Colours of the redesign stay. Missing pointer cursors and stiff hover: spec 031d (Neon, before 022).
- Friends ranking (050, 053): count all focus time, private and group rooms too.
- Reports: the user wants roles (RBAC) and a redesign of the ERD. Under discussion; nothing is specified or built until the user agrees to the design.
- Roles, decided by the user: system roles are only `user` and `admin`; an admin can see every room; a moderator belongs to one group or room, never to the whole app; more roles later. Permissions are fixed in code. Specs 055 (backend, after 026b) and 056 (frontend); 032 to 036, 044, 045 and 049 are amended.
- AI leftovers (three columns, a test helper, one frontend constant) were missed by spec 004: they go in 018b and 022.
- 10:35: Codex hit its 5-hour limit (back at 13:26, 42% of the week used). 018: red tests by Astra (0eb8a1f), a Sonnet 5.6 implementer finishes Astra's uncommitted code; backend stays on the fallback flow until 13:26.
- Specs 055 and 055b written (3c385e6), 056 and the frontend amendments follow. Backend order now: 018, 018b (with the AI clean-up, migration 0006; its chat migration is 0007), 019, 019b, 023 to 026, 026b, 055, 055b, 032 and on.
- The user decided: old AI chat messages are deleted for good (in 018b's migration).
- Ask before 055b: may a suspended person still download their data or delete the account (default no)? Who reads a report about the only admin (default: only the room's moderators)? May admins read whole group chats, or only reported messages (default: only reported)?

## Merges after 09:30
- 10:19: merged 017 (6feb5fd): real attendance, one tile per user, room snapshot.
- 10:55: merged 018 (3c91c5f): timer and phase in Postgres, one controller per room; migration 0005.
- 11:21: merged 031d (085be26): hover and press feedback.
- 11:44: merged 018b (8b6a81a): reliable chat, refresh grace, AI leftovers gone; migrations 0006 (deletes old AI messages) and 0007.
- 13:42: merged 019 (c493e71): domain events, measured minutes and streak; migration 0008.
- 14:12: merged 019b (7d4e29c): achievements, skill tree and feed from events; migration 0009. One `npm run progress:rebuild` after 0008 and 0009 is enough.
- 14:51: merged 022 (42e87c9): one room state and reconnect in `features/room`; frontend only, no migration; live flows still to do.
- 15:25: merged 023 (2b1d6aa): session goals and summary; migration 0010; backend only.
- 15:25: live run of 022 (integrate-4, HEAD 91625ca): PASS; faults only in the frontend, owned by 028, 030 and 040.
- 16:25: merged 022b (8c5c583): pending chat messages, achievement toast, quiz removed, frontend boundaries and lint; frontend only, no migration.
- About 16:30 to 18:00: all work stood still because of the Claude usage limit.
- 18:40: merged 024 (759b19d): questions, votes, accepted answer; migration 0011; backend only; three review rounds; Astra ran out of quota at 16:29 and a Sonnet worker finished.
- 19:32: merged 024b (1334a8c): password hashing in a worker thread, login limit also while Redis is down; backend only, no migration.
- 19:52: merged 025 (e3cc49f): rhythm, Explore filters, preview, silent entry; migration 0012.
- 20:18: merged 027 (6cccdc2): goals, questions and session summary in the frontend; two review rounds; no migration.
- 21:14: merged 026 (e9e2a4a): onboarding, time zone, deleting messages and questions, reports; backend only; migration 0013 joins the list to apply to the remote database. Work was paused from 20:41 to 21:14 because of the battery.
- Merged 027b (f67d589): chat that loses and doubles nothing, history pages; frontend only, no migration. Neon wrote it until its quota ended at about 21:19, a Sonnet worker finished it.
- Antigravity's quota is back on 26/12 at 23:10; until then FE specs run as "Opus designs, Sonnet builds".
- Complete insights: 4 of 34 (E2, E3, S6, S13), checked against the requirement table of `docs/refactor-plan.md`; the full live run follows after R1.
- Merged 026b (6fe533a): data export, account deletion, structured logs; backend only, no migration; review PASS in one round. Insights stay 4 of 34.
- 24/12 23:33: the user had r1-foundation (bb3d114) pushed to main; main was 70cd087 before; later merges reach main only when the user asks.
- Since 23:27: light process for build, review and ship (user rule).
- 25/12: merged 028 (0ccdb0f): Focus Mode, breaks, Explore filters, room preview, silent watching; frontend only, no migration. Designed by Opus, begun by Copilot, finished by Sonnet; review PASS in one round; live run with three people.
- Complete insights: 8 of 34 (E2, E3, S6, S13, E5, E9, E11, E12).
- Lesson: Copilot auto (GPT-6 Luna) is good for small separate pieces, not for media, state or pages with many old rules.
- 25/12 about 02:20: batch merged into r1-foundation: b6948d7 (055, 032, 033, 055b, conflicts already resolved), 052, 049; migrations 0014 to 0019, run once on an empty local database. Built by Claude Sonnet (032, 033, 049, 052) and Codex Astra (055, 055b); each reviewed PASS by the `reviewer` (Opus). 034 is not reviewed and not merged. Insights stay 8 of 34 until the frontend of this batch is merged.
- The demo backend on port 4100 still runs the code and database from before this merge; restarting it needs `npm run db:migrate` on the demo database.
- USER ACTION: migrations 0014 to 0019 also have to run on the remote database.

- 25/12: batch merged into r1-foundation: 034 with the corrections round batch1 (c21ae5d), 029, 037 and 030 joined (56afb41), 030 deletion fix (a3fc63c); migration 0020. 034 built by Codex Astra, finished by Claude Sonnet (Codex limit); 029 and 030 by Antigravity Neon, finished by Sonnet when Antigravity hit its limit. Each reviewed PASS by the `reviewer` (Opus); 030 failed once (a retried deletion could hit another account), fixed and passed.
- USER ACTION: migration 0020 also has to run on the remote database.
- Insights: 12 of 34 (S10, E1, S11, S12 are new).

## Later / open points
- The toast for the very first achievement is missed when the award is sent before the socket is connected (2 of 3 live runs; it is in the profile). 028 narrows this; notifications (035, 040) could close it.
- Tests in `session-summary.test.ts` time out at 12 s under heavy load because of password hashing (024b helps; spec 025 raised the test timeout to 30 s).
- A school behind one IP gets ten logins at a time; the rest are told "Too many failed logins" although none failed. They get in on a retry; the text should say something else (024b).
- IPv6: count login attempts per /64 before a public IPv6 deployment (024b).
- Behind a reverse proxy, `trust proxy` must be set at deployment, or all users share one IP and its ten places (024b).
- If a Redis reply is lost, a correct login can stay counted for up to 15 minutes (024b).
- A viewer of a public room (any logged-in user) may send `webrtc:*`, because viewers need it to receive video; the server does not check that viewers only receive (025).
- A person with a very long history who keeps switching time zones, or joining and leaving, can delay other people's events by tens of seconds: merge pending recomputes per user, or limit the rate (026).
- The report limit counts refused and repeated tries too (026).
- 029: a chat message deleted while a history page is under way can come back (027b).
- 029: `useChatScroll.ts:113-119` must hold the reading position also when messages above are removed (240 px jump) (027b).
- A socket whose handshake falls within milliseconds of the account deletion may stay connected; it could only watch public rooms (026b).
- No test for three guards in `identity/account.ts`: `remains`, the second `forgetUser`, the retry (026b).
- A join, report or room creation racing its own account deletion answers 500 instead of 401 (026b).
- The reporter's own export loses a "person" report about a user who was deleted (026b).
- Intermittent e2e failure after the 028 merge: `webrtc-late.spec.ts` "an older tab keeps the video through a drop of both tabs and 20 s of chat" failed 2 of 2 runs (the frame counter of the older tab fell from about 810 to about 10), then passed 4 of 4 (3 here, 1 in the worktree). Cause not found; it may be a real blank in the older tab (028).
- Repeated lines in the live region (028).
- A new 25-minute timer shows 25:01 for a moment (028).
- A chill room's header row holds only a badge (028).
- The topic is cut at 375 px when someone watches (028).
- `RoomPreview` is not in `components/preview/` (028).
- JS chunk over 500 kB; Explore LCP 2.34 s of the 2.5 s allowed (028).
- 24/12 23:43: the user asked to stop after the spec now running (028). Start and write no further spec (029, 030, 055 and later) until the user says so. The task text for 055 was prepared but never started.
- 25/12 about 00:55: the user lifted the stop of 23:43 and asked for several specs at once, merged into r1-foundation. Running: 029 and 030 (design), 055 (migration 0014), 032 (migration 0015). The order 055, 055b, 032 was only about shared files. The user's wish for a clearer backend folder layout waits until the parallel backend branches are merged, and for their word on the proposed tree.
- 25/12 about 01:20: Antigravity is back (user), so Neon builds 029 and 030; Copilot had finished pieces 1, 3 and 5 of 029. main was pushed to 8d0dc67 with the user's yes. New user rules: at least 5 independent specs at once; tests per spec, then one merge of the batch and one full run.
- Migration numbers of this batch: 0014 = 055, 0015 = 032, 0016 = 052, 0017 = 033, 0018 = 055b.
- Later (test only): `rebuild-all.test.ts` line 22 fails when it runs in about the last 42 minutes before 00:00 UTC (seen at 23:23 UTC), because its fixture then spans two UTC days. The code is right; the test needs a fixed time.
- 25/12: user rule: Codex or Antigravity out of quota -> Claude takes over at once; Claude out too -> pause (CLAUDE.md, Quota).
- 25/12 02:07: Codex hit its 5-hour limit (reset 06:03); Sonnet took over 034 from Astra's uncommitted code.
- To fix in the batch round: a room pass lives again if the admin role is taken away and given back within 2 hours (expire live passes on revoke, `admin/service.ts`) (055b).
- To fix in the batch round: a viewer who came into a private room by link gets `INVITE_REQUIRED` from `POST /api/reports` (`rooms/policy.ts` `canReport`); accept a report from a live viewer (029 contract need).
- To fix in the batch round: `rebuild-all.test.ts` and delete-account "erase all identifiers" need a fixed time (they fail around 00:00 UTC). Add lasting tests for "admin pass and group room" and "suspended group member".
- Groups (032): a deletion between two reads or a join during one's own deletion can answer 500; `lower(username)` has no index; an invitation written during a deletion vanishes without an event.
- Group rooms (033): two owners who are guests in each other's rooms and delete at once can deadlock (deletion retries); a removed member with a live room invite code can come back as a guest (the groups UI must say so); `announced` answers 500 if a step after the commit fails although the change is saved; `left_group` shows the "kicked" text until 038.
- Admin (055, 055b): the log query passes all report ids about the caller as an array; handshakes refused with `SUSPENDED` are not logged.
- Share links (052): accounts renamed before the fix keep the old stored name; `PUT /api/users/profile` can change `displayName` with `username`, and a stale tab can send an old name made from the email (frontend: send only changed fields); `/api/shares/x` answers Express's HTML 404; a deleted badge definition would make its links answer 500.
- Weekly challenge (049): an older challenge can show again after the partner group is deleted (seen in review, not blocking); `week()` answers 500 instead of 404 if the group is deleted between two reads; error texts and the owner check repeat `groups/service.ts`.
- Room (029): older messages deleted while away can stay visible if the first snapshot message is deleted during the return walk; `useWebRtc` 5 s wait: `webrtc-late` runs 3 and 5 had a slower frame rate without a dropped peer.
- 25/12 04:36: Antigravity hit its limit (reset 06:18); Sonnet finishes 030. Claude itself was out from about 02:20 to 04:20.
- Frontend `http()`: after a refresh it repeats the request also when the refresh answered with another user (second tab), so profile, onboarding, join and leave would act as that user. Next round: repeat only for the same user id, else end the session.
- Group chat (034): deleting a group deletes its open reports (product decision for the user); a deadlock with account deletion gives the sender an error, not a retry; `ChatMessage.mentions` becomes required once the frontend sets it (038/039).
- Live connection (037): 14 older test files give both sockets one fake (`createFakeSocketPool`).
- Explore (030): a skipped onboarding does not invalidate `['rooms']` (the 5 s refetch covers it). The anonymity UI test only proves the page adds nothing.
- e2e: a filter matching the worktree folder name runs the whole suite; pass `e2e/<name>.spec.ts`.
- 25/12: batch merged into r1-foundation: 035 notifications (7517c82) and 036 notes (c56af49), migrations 0021 and 0022. Both built by Claude Sonnet, each reviewed PASS by the `reviewer` (Opus); 035 failed once (no access recheck for `question_answered` and `answer_accepted`), fixed and passed. Insights stay 12 of 34 until the frontends 040 and 041 are merged.
- USER ACTION: migrations 0021 and 0022 also have to run on the remote database.
- Next BE round: a pinner who leaves a group and comes back shares the note again without being asked (`discussion/notes.ts`: clear the share flag on leaving) (036).
- Notes (036): the 20-a-day request limit is in process memory. Notifications (035): `notification:new` goes out before the commit, so a failed commit can give a double live notice; one name lookup per receiver (at most 11).
- Account deleted while others are in the room: they see the old name on its messages until a reload (needs a live event and a frontend update).
- 25/12 09:33: Codex reached its weekly limit (back 28/12 02:59). Sonnet takes over 044 and 050 and all later backend specs. Claude was out from 06:31 to 09:20.
