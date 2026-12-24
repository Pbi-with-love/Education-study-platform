---
area: fe
depends_on: [022b, 024]
parallel_with: [024b, 025, 026, 026b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 027: Goals, questions and the session summary (frontend)

## Goal
In the room, everyone sets 1 to 3 goals and ticks them off where the others see it (FR-13), and asks, votes on and answers questions, anonymously if they want (FR-20, FR-21). After leaving they see what they really did (FR-22).

Written against the code after 022b. The leftovers of 022b come first, as their own two commits (`test(022b): leftovers`, `fix(022b): leftovers`, described in the task text); this spec starts from their result.

## The anonymity rule
Nothing on anyone else's screen may show or suggest who asked an anonymous question. In the UI this means:
- Every anonymous question looks the same to everybody but its asker: the name "Anonymous" and one fixed icon. No initials, colour, avatar or number taken from a user or a socket.
- No "asked by" toast, status text, badge on a participant or line in the chat when a question arrives, is voted on or is accepted. An accept never says who did it.
- **No mark on an answer that its sender is the asker,** for named questions too: if only named ones had it, its absence would say something.
- What only the asker sees ("Asked by you", no vote button) comes from `askedIds` alone and is worded as private.
- `askedIds`, `votedIds` and the drafts are never written to `localStorage`, the URL or the console.

## Acceptance criteria

**State (`features/room/state/`, pure)**
- [ ] `roomReducer` also holds goals (by `userId`), questions (by `id`), `askedIds` and `votedIds`. Every snapshot replaces them all; nothing is merged as messages are. `goal:updated` replaces that user's list, `question:updated` adds or replaces by `id`, `question:mine` replaces both lists. With `session:ended` they are four new members of `QueuedRoomEvent`: queued while the stay is not live, applied after the snapshot, safe to apply twice, ignored for another room, as in 022.
- [ ] `session:ended` clears goals, questions and both lists. When it comes out of the queue and its `sessionId` is not the snapshot's, it is skipped, and so are the goal and question events queued before it: they belong to the older session.
- [ ] Outbox entries carry `questionId: string | null`, as `ChatMessage` does since 024. Both places that match by body today (`consumeMatchingPendingOutbox`, `reconcileOutboxOnSnapshot`) match by body **and** `questionId`. Retry keeps the `questionId`. `chat:send` has the key `questionId` only for an answer.

**Goals**
- [ ] A participant without goals in this session sees a small strip, the first item in the middle column (inside the scrolling section "Room video and insights"), "What do you want to get done in this session?", with "Set goals" and "Not now". It blocks nothing. "Not now" hides it until the session changes. "Set goals" opens the form (on mobile it also changes the view to People) and puts focus in the first field.
- [ ] Form in my own card: up to 3 text fields, up to 200 characters each, empty ones are dropped, at least one is needed. Editing keeps the `id` of each goal, so ticks stay. Cancel changes nothing.
- [ ] Each of my goals has a checkbox. It sends the wanted value, is busy until the ack, and shows the server's value. A double click sends one command.
- [ ] Everyone sees each participant's goals in that person's card, with "1 of 3 done". Done is a check mark and text for screen readers, not colour only. Goals of people who are no longer in the room are listed below under "Left earlier" with "Someone who left" as the name, unless this client still knows their name from having seen them in this stay.
- [ ] `GOAL_NOT_FOUND` (changed in another tab): the form stays open with my text, and says "Your goals changed in another tab. Check them and save again." The next save sends goals that no longer exist without an `id`. `INVALID_STATE`: "This session has ended, so its goals can no longer change."
- [ ] A viewer sees goals but no form, strip or checkbox.

**Questions**
- [ ] From 1024 px the right column has two tabs (`ui/tabs`), "Chat" and "Questions", the second with the number of questions without an accepted answer. Below 1024 px the view bar (`MobileNav`) gets a fourth entry, "Questions", and the tab list is hidden. Drafts and the chat's scroll position survive switching.
- [ ] Ask form: text up to 1000 characters and a choice of "With my name" or "Anonymously". The button says which: "Ask as <my name>" or "Ask anonymously". The first choice is "With my name"; after that the last choice stays until the end of the stay, which also clears the drafts. The text stays until the ack is ok.
- [ ] With "Anonymously" chosen, this text is visible before sending: "Nobody in the room can see your name, not even the host. In a small room, people may still guess it was you. If you answer your own question, that answer shows your name."
- [ ] Order: questions without an accepted answer first, then more votes, then older. Keyboard focus stays on the same button when the list changes order.
- [ ] Vote: a button with `aria-pressed`, the count, and a name that includes the question. It sends the wanted value; a double click sends one command. On my own question there is the count and no button. Everybody else sees the button on every question.
- [ ] Each question shows its `answerCount` and opens to its answers: the chat messages with its `questionId`. If fewer are loaded than `answerCount`, it says "Showing 2 of 5 answers. Older ones are no longer loaded."
- [ ] Answering sends a chat message with `questionId` through the outbox, with "Sending...", "Not sent", Retry and Delete as in 022b. While chat is locked the field is replaced by the reason. If I asked this question anonymously, the field shows: "This answer shows your name."
- [ ] In the chat, an answer has a line "Answer to: <start of the question>" that opens the question. A pending or failed answer shows in both places, so it stays reachable when its question is gone. If the question is unknown, it is a normal message.
- [ ] "Accept answer" is on each answer, for the asker and for whoever controls the room now. The accepted answer (from `acceptedAnswer`, so also when its message is not loaded) is on top of its question, not again in the list, and counts as shown, with the text "Accepted answer" and the name of the person who answered. Accepting another one replaces it. To others nothing shows that someone could accept.
- [ ] `author: null` on a named question reads "Deleted user".
- [ ] A viewer can read questions and answers and has no form or buttons.
- [ ] Refusals have clear texts in `messages.ts`: `RATE_LIMITED` ("You are asking a lot at once. Wait a minute and try again."), `QUESTION_NOT_FOUND`, `OWN_QUESTION`, `NOT_ASKER`, `MESSAGE_NOT_FOUND`; other codes show the server's text. Goal and question commands are sent with `{ silent: true }`: the refusal shows once, in the form it came from (`role="alert"`), or as a toast for a tick, a vote or an accept. While not live, `send` already shows its offline toast; nothing is added to it.

**Summary**
- [ ] Route `/sessions/:sessionId/summary`, guarded like the other pages, with F5 and Back working. While in another room the room survives, as on any page.
- [ ] It opens after "Leave", and after the host closes the room while I am on a `/rooms` path (with the host's message on top). It replaces the room in the history, and that message is then not also a toast. Viewers, and people who were kicked, banned or refused, go to the lobby as before. One pure function decides this.
- [ ] After "Leave" the stay ends and the screen opens at once: today `leaveCurrentRoom` waits for the leave request first. Summary and lobby are fetched once each, after the leave request has finished, also if that failed. A join started meanwhile waits for it too. If the session is still running, it says "This session is still running, so these numbers can change."
- [ ] It shows: room title and date; my study and focus minutes; my goals with their ticks; room totals for goals and for answered questions; the participants with their focus minutes, in the order received. No ranking, praise, score or percentage.
- [ ] Honest empty states: "No focus timer ran while you were here.", "You set no goals in this session.", "No questions were asked."
- [ ] Buttons in every state, also while loading and after an error: "Back to rooms", and "Go to profile".
- [ ] `SESSION_NOT_FOUND`: "There is no summary for this session. You get one after spending a little time in a room." `BANNED`: "You can no longer see this session." Any other failure: the message and "Try again".
- [ ] In the activity feed, a `session_studied` row with an `entity_id` has a "View summary" button, named with the row's text. Other rows have none.

**Quality**
- [ ] At 375 px everything is reachable and nothing overflows; all new controls are at least 44 px high and work by keyboard; axe is clean; reduced motion is respected. A new question or tick is not announced by screen reader; refusals are.
- [ ] `tests/unit/architecture.test.ts` and lint pass unchanged. `npm run typecheck` covers `tests/` and `e2e/` (leftover of 022b), so the new tests have real types.

## Design
```
features/room/state/goals.ts        goalRows(goals, participants, meId), toGoalPayload(form)
features/room/state/questions.ts    sortQuestions, answersOf, canVote, canAccept, openCount
features/room/state/afterStay.ts    (cause, isLurking) -> 'summary' | 'lobby'; causes: 'left' and those of RoomEndReason
features/room/components/goals/      GoalStrip, GoalForm, GoalList
features/room/components/questions/  QuestionsPanel, AskForm, QuestionCard, AnswerList
features/session-summary/            SummaryView, index.ts
pages/SessionSummary.tsx, services/sessionService.ts, key ['sessions', id, 'summary']
```
- Components get data and callbacks only (rule h of 022b: a `.tsx` outside `state/` imports no service, `lib/http` or TanStack Query). `pages/SessionSummary.tsx` has the query. Commands go through `send` of `roomConnection`, with ack and timeout as in 022.
- **End of a stay:** `RoomProvider` gets `onStayEnded({ sessionId, cause, isLurking, message })` next to `onSessionLost`, and a context value `isLeaving`, true until the leave request has settled. `useLobby`'s `active` and the summary query's `enabled` wait for it. Invalidate `['rooms']`, `['me']` and `['sessions']` before it turns false, so each is fetched once. `app/layout.tsx` navigates; its effect that sends an ended room to `/rooms` must not overwrite that. The host's message goes along in the navigation state.
- **`'summary'` is a new `ScreenId`** (`types/ui.ts`) with sidebar, topbar and the page title "Session Summary". `getScreenFromPath` returns `'landing'` for paths it does not know, which shows no chrome.
- **Right column:** a `<div>` with the tabs and two panels that stay mounted (`forceMount`, the inactive one hidden). `ChatPanel` stays its own `<aside>` with the title "Live Chat", and the questions are a `<section>` after it, not inside: existing tests look for one scroll list and the live region in that `<aside>`, and `reconnect.spec.ts` reads the last `<aside>`. Do not add a second `role="status"` to the room: `reconnect.spec.ts` and `chat-pending.spec.ts` expect exactly one.
- **State of the forms** (drafts, last choice, "Not now") lives below `ActiveRoomView`, which stays mounted for exactly one stay. `StudyRoom` stays mounted for the whole login, so state there must be cleared by hand.
- **Limits that existing e2e tests set** (`redesign-room*.spec.ts`): head at most 136 px at 1440, video pane at least 420 px high at 375 with a timer, 44 px targets, at most 6 font sizes and 3 radii on one screen. So the strip is not above the columns, and the view bar stays one row; four entries have about 80 px each at 375 px, too little for icon and "Questions" side by side.
- Pages do not import the router (020): the feed gets `onOpenSummary(sessionId)`, the wrapper in `app/` navigates.
- Goals go into the people column because that is where each person already is. No new column.

## Decisions (Opus's call, override if wrong)
- **A strip, not a dialog, asks for goals.** A dialog would stand between a late joiner and the room.
- **Ticks and votes wait for the server,** like the status in 022: one source, right in every tab.
- **"With my name" is preselected,** and the button repeats the choice, so nobody is anonymous or named by accident. Keeping the last choice protects someone who asked anonymously once.
- **No "unread" mark for questions,** only the number without an accepted answer. It needs no memory of what was seen.
- **An answer written by the asker of an anonymous question is not blocked,** only warned about. The server treats it like any other (024).
- **The summary replaces the lobby after "Leave".** 022b removed the quiz for this.
- **`session:ended` checks its `sessionId` only when it comes from the queue.** Live events arrive in order, and a viewer's stored `sessionId` can be an old one.
- **Names of people who left** come from participants seen in this stay, kept in the reducer. Nothing is asked from the server for it.
- **Reloading older answers is left out.** See Contract needs and open questions.

## Scope
- May edit: `frontend/src/features/room/**`, `frontend/src/features/session-summary/**` (new), `frontend/src/features/profile/{ActivityFeedSection.tsx,constants.ts,index.ts}`, `frontend/src/pages/{SessionSummary,Profile,StudyRoom}.tsx`, `frontend/src/services/{sessionService,queries}.ts`, `frontend/src/app/**`, `frontend/src/types/ui.ts`, `frontend/src/components/ui/tabs.tsx` (only if a variant is missing), the tests and baselines below
- Only in the two commits for the leftovers of 022b: the `typecheck` script in `frontend/package.json`, one new tsconfig for tests, and fixtures
- Must not touch: any other line of a `package.json`, any lockfile, `packages/**`, `backend/**`, `docs/**`, other pages and features; Focus Mode, phases and preview (028); deleting or reporting questions (029)

## Tests (written test-first by the area worker)
Worker commits `test(027)` red first; tests are read-only after that commit, except the baselines below.

**New**
- `frontend/tests/room/goals-questions-state.test.ts`, table-driven: every new event live, twice, queued, for another room; `session:ended` live, and queued for the snapshot's session and for an older one; new session in a snapshot; Retry keeps `questionId`; order of questions; who may vote and accept (asker, controller, both, neither, viewer); goal payload with kept, new, removed and vanished ids; outbox match with equal bodies and different `questionId`; `afterStay` for every cause.
- `frontend/tests/room/goals.test.tsx`, `questions.test.tsx`: the criteria above through the UI with the fake socket, including emitted payloads, double clicks and each refusal text.
- `frontend/tests/room/question-anonymity.test.tsx`: render the room as another member, once with an anonymous question by person A and once by person B, otherwise equal: the HTML is identical. Repeat after a vote, after an answer by the asker, and after an accept. As the asker, "Asked by you" shows and storage, URL and console stay free of it. The note about guessing is visible before sending.
- `frontend/tests/app/session-summary.test.tsx` (`<App/>`): Leave opens it while the leave request still runs, the fetch comes after it, also after a failed one; "Back to rooms" during it fetches the lobby once; running, ended, empty; both error codes; close by the host, with the message once and no toast; viewer goes to the lobby; the feed button; F5.
- `frontend/e2e/goals-questions.spec.ts`: set, tick, ask anonymously, vote, answer, accept, leave, summary, by keyboard only at 1440 px and by touch at 375 px; axe and overflow on each state; the summary under reduced motion.

**Allowed edits to existing tests, all in `test(027)`**
- `tests/helpers/fixtures.ts`, `e2e/helpers/{mock-api,fake-socket-io}.ts`: goal and question commands and events, the summary endpoint. The snapshot fields are there after the leftovers. `fixtureSnapshot` keeps empty goals and questions. The `session_studied` row is a fixture of its own, not part of `fixtureUserFeed`, so the profile baselines do not change.
- After "Leave" in `<App/>` comes the summary, then "Back to rooms": `tests/app/room-routing.test.tsx` ("after Leave, pressing Back ..."), `tests/room/chat-pending.test.tsx` (the outbox test that leaves and rejoins, and "Leave goes straight to the lobby with no dialog ...", which becomes "opens the summary with no dialog"), `tests/room/achievement-event.test.tsx` (leave and join again), and in `e2e/`: `flows`, `a11y`, `review-fixes`, `redesign-room` (two toasts). `10-study-after-leave` is taken after "Back to rooms" and stays the same. The lobby stays mounted but hidden behind the summary, and jsdom finds its texts there too, so check the path as well.
- Tests that render `StudyRoom` through `tests/helpers/room.tsx` have no router and still see the lobby after "Leave"; they do not change (`lobby-refresh`: still one fetch).
- `tests/removal/no-ai-no-questions.test.tsx`: the one assertion that no button is called "Questions" goes. The removed events `question:new` and `question:upvoted` must still do nothing.
- Baselines that may be regenerated in the `feat(027)` commit: `07-study-room`, `08-study-chat`, `09-study-pomodoro` in `flows.spec.ts-snapshots/`, `pomodoro-menu` and `achievement-toast` in `ui-look.spec.ts-snapshots/`. Attach before and after.
- Runner setup: none beyond the leftovers.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none known. If the name of someone who left is wanted next to their goals, `RoomSnapshot.goals` would need `displayName`. Repeat it in `worker_done`.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs (`05-profile`, `10-study-after-leave` and `edit-profile` must not), a type from 023 or 024 missing in `@nexus/contracts`
- Never: show, store or log who asked an anonymous question; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Answers older than the last 50 messages are not loaded after a reconnect, although `GET /api/rooms/:roomId/messages` (018b) could fetch them. Default: say how many are missing; 027b loads them, for chat and answers.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/room tests/app/session-summary.test.tsx`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 024, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/goals-questions.spec.ts`, screenshots in `artifacts/screenshots/027/`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`. Browsers A (host), B and C, each its own session, in one public room, phase DISCUSSION.
1. Each sets two goals; B ticks one -> A and C see "1 of 2 done" on B. F5 in B and join again -> the goals and the tick are still there. Save `goals.png`.
2. B asks anonymously (read the note first), A asks with their name -> A and C see "Anonymous" and nothing else about B. Save `ask-anonymous.png` (B) and `questions-other.png` (C).
3. In C, search the page's HTML and every received WebSocket frame that holds the question for B's user id, username and display name -> none in connection with it.
4. C votes for B's question -> it moves up in all browsers. B has no vote button on it, C and A do.
5. C answers it -> it is in the chat and under the question. B accepts it -> "Accepted answer" with C's name everywhere, and no word about who accepted. Save `accepted.png`.
6. A runs a focus timer for one minute, then B leaves -> B's summary with measured minutes, 1 of 2 goals, "still running". Save `summary-live.png`.
7. A closes the room -> A and C see the summary with the host's message. Save `summary-ended.png`.
8. B opens Profile -> the row for this session (if it lasted a minute) -> "View summary" -> the same numbers as in the row.
9. A new user D opens B's summary URL -> "There is no summary for this session."
10. Flows 1, 2 and 6 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Before and after of regenerated baselines, screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
