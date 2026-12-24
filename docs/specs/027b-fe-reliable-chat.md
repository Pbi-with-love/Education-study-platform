---
area: fe
depends_on: [027, 018b]
parallel_with: [024b, 026, 026b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 027b: Chat that loses nothing and doubles nothing (frontend)

## Goal
Finish FR-18 in the frontend: a message whose answer got lost is sent again without doubling, and older or missed messages can be loaded (contract: "Reliable chat", `GET /api/rooms/:roomId/messages`).

## Words used here
- **Entry:** a message in the outbox of 022b, `sending` or `failed`, with the `questionId` of 027.
- **Return:** the snapshot after a drop has been applied and the stay is live again (022).
- **Held:** the messages the client had just before a return.

## Acceptance criteria

### Sending
- [ ] Every `chat:send`, answers to questions included, carries `clientMessageId`: a UUID made once, when the user presses Send. It replaces the outbox's `localId` (`outbox-1`, ...) and `newLocalId` of `OUTBOX_RETRY`.
- [ ] An entry is settled only by an ok ack, or by a `chat:new` from me with its `clientMessageId`, whichever comes first, also if it is already `failed`. Bodies are no longer compared to settle anything.
- [ ] The flag `unconfirmed` on an entry (022b, made a flag by its leftovers) is gone, also from `OUTBOX_ACK_FAIL`. It only decided which failed entry a body may match; an id matches exactly, so a refused and an unanswered entry are settled the same way. Their `reason` still tells them apart.
- [ ] The ack's `data` is the message. If its `id` is not in the list, it goes in by `createdAt`, after messages of the same time. If it is older than the first message in the list and older ones exist, it is not put in; it comes with its page.
- [ ] Retry sends the same body, `questionId` and `clientMessageId`. The entry keeps its place and becomes `sending`. A double click sends once, but a second Retry after another failure works: `retriedIdsRef` in `RoomProvider` blocks an id for good today, which only worked because Retry made a new one.
- [ ] **After each return the client sends every `sending` entry again by itself, once,** same id, oldest first, each after the answer to the one before. `failed` entries are never sent by themselves.
- [ ] No answer within 10 s: `failed`, "We could not confirm this message." (`UNCONFIRMED_MESSAGE`; today a timeout says "Request timed out. Please try again."). A refusal shows its reason, as in 022b. `MESSAGE_NOT_FOUND`: "This message has been deleted.", with "Delete" but no "Retry".
- [ ] The same text is not drawn twice while a repeat waits for its answer: if the snapshot brought a message of mine that I did not hold, with the same body and `questionId`, the entry is hidden while `sending`. Each such message hides at most one entry. This only hides; the ack still decides.

### Older messages
- [ ] While older messages exist, the top of the chat list has a button "Load older messages", at least 44 px high. Scrolling up to within 100 px of the top does the same. One request at a time, only while live. Automatic scrolling never starts one.
- [ ] A page goes in front of the list in the server's order. The client never sorts pages. A message `id` already in the list is skipped and keeps its live version.
- [ ] The first visible message stays where it was (2 px), also if a new message arrives in the same moment.
- [ ] The first snapshot has 50 messages: older ones may exist. Fewer: there are none, and no button. On this first join today's merge with the messages of the HTTP join stays. After that `hasMore` decides. When the user has loaded back to the start, the top says "This is the start of the chat."
- [ ] While loading, the button says "Loading..." and keeps focus. If it goes away while focused, focus moves to the start text.
- [ ] Any failure, or no answer in 10 s: "We could not load older messages." and the button "Try again". Scrolling does not retry.
- [ ] A new message scrolls the list down only if I was at the bottom (80 px) or sent it myself. Otherwise the list stays, and a button "Go to newest" shows until I am at the bottom. It replaces today's "New messages", which shows only after an arrival and uses 24 px. Opening the Chat tab again keeps this state.

### After a drop
- [ ] The list is always one unbroken stretch that ends at the newest message.
- [ ] If the snapshot has fewer than 50 messages, it is the whole chat and replaces the list. Else, if held messages are older than its first one, the client reads pages back from that first one until it reaches the oldest held message, the start, a failure or **5 pages**. Then everything before the snapshot is replaced by these pages in one step.
- [ ] Until that step: held messages stay visible if the snapshot contains at least one of them, else only the snapshot shows (022). New messages keep arriving normally.
- [ ] If the newest held message was not reached, the top says "You missed more messages. Load older messages to see them." above the button, until a loaded page reaches it. If a page failed, the failure text shows too.
- [ ] So nothing deleted while I was away comes back or stays: every message on screen after the step was confirmed by the server since the return.
- [ ] A page that belongs to another stay, or to a request that was replaced by a return, changes nothing.

### Questions (027)
- [ ] Older messages with a `questionId` appear under their question and with "Answer to: ..." in the chat, by the same rules as all others. An unknown question makes them normal messages.
- [ ] "Older ones are no longer loaded." is replaced: "Showing 2 of 5 answers." and, while older messages exist, the same "Load older messages" button. Without older messages only the count shows.

### Screen reader and quality
- [ ] The message list itself is not a live region. One polite live text in the chat, after the outbox's own region, says "50 older messages loaded." (the number added), the start text, the failure text, or the "You missed more messages" text. It has `aria-live="polite"` and no `role="status"`: the e2e tests expect the connection strip to be the only status. Each once per event, never message contents.
- [ ] At 375 px nothing overflows; axe is clean in every new state; everything works by keyboard. No baseline image changes. `architecture.test.ts` and lint pass unchanged.

## Design
```
features/room/state/history.ts   mergeOlder, insertSent, reaches(page, held), replaceBefore: pure
features/room/state/roomReducer.ts  outbox by clientMessageId; held ids instead of knownMessageIdsBeforeDrop; hasOlder; older: { status: 'idle'|'loading'|'failed', before }; missedSince
features/room/state/roomConnection.ts  repeat of entries and page walk after a return
features/room/hooks/useChatScroll.ts   position, at bottom, load at the top; takes over the scroll effects of ChatPanel
services/roomService.ts          getMessages(roomId, before, signal)
```
- A page result carries its `before` id. The reducer takes it only if `older` is `loading` with that same `before`.
- `missedSince` is the `createdAt` of the newest held message, set when the snapshot contains no held message. An older value already there wins. The text shows while the first message in the list is newer than it and older ones exist.
- `reaches` is true if the page contains the held message or starts before its `createdAt`, because the held one may have been deleted.
- Set `overflow-anchor: none` on the list and correct the position in a layout effect by a visible message, not by the total height. Scroll the list itself, without smooth scrolling (`scrollIntoView` can move the page, and its events would load pages).
- Pages live in the reducer, not in TanStack Query: the live room has one source (CONVENTIONS).
- Request timeout: an `AbortController` with `setTimeout`, passed as `signal` in the options of `http()`, as `doRefreshFetch` in `lib/http.ts` does. Fake timers do not move `AbortSignal.timeout`.
- `createRoomConnection` gets what it needs for pages and repeats as **optional** options, so the existing tests that build one do not change.
- `RoomProvider` tells a drop and a timeout apart by comparing `res.message` with our own texts. Let `send` say it in a field instead (`local: 'offline' | 'dropped' | 'timeout'`); 029 greps for such comparisons.
- Keep in `ChatPanel`: the `<aside>` with "Live Chat", its single `.overflow-y-auto` list and `#room-chat-input`; e2e tests find the chat by them.

## Decisions (Opus's call, override if wrong)
- **Automatic repeat, once per return.** The user already pressed Send, and the server now recognises a repeat, so it cannot double. Snapshot and pages do not carry `clientMessageId`, so only a repeat can tell whether the message was saved. Once, because a second silent failure should be visible. This replaces 022b's "no automatic resend".
- **No repeat after a timeout while still connected:** the user decides with Retry.
- **One stretch, no gap in the middle.** With a gap marker between old and new messages every rule about order, answers and deletion would need two cases. The gap is always at the top, where the button is.
- **Read back to the oldest held message, not only over the gap.** One walk fills the gap and also removes messages deleted meanwhile. It costs nothing for people who hold no more than the snapshot.
- **5 pages (250 messages).** Known cost: someone who had loaded more than that must load the rest again after a drop. Mark it `shortcut: fixed limit, and no virtual list; add one when long chats get slow`.
- **"Go to newest" is needed** because someone who reads old messages has a long way down. It has no counter.
- **028 waits for this spec:** both change `features/room/**`. **025 must not run at the same time,** because it also edits that folder; either order works.

## Scope
- May edit: `frontend/src/features/room/**`, `frontend/src/services/roomService.ts`, the tests below
- Must not touch: any `package.json` or lockfile, any baseline image, `frontend/src/components/ui/**`, `frontend/src/lib/**`, other features and pages, `packages/**`, `backend/**`, `docs/**`; `message:deleted` and `question:deleted` events, invite codes (029)

## Tests (written test-first by the area worker)
Worker commits `test(027b)` red first; tests are read-only after that commit. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/room/history.test.ts`, table-driven on pure functions and reducer: page in front; overlap; messages with one identical `createdAt`; empty page; last page; result for another `before`; snapshot with 49, 50 with and without overlap; replacement after 1 and 5 pages, after a failure on page 1 and 3; a held message missing from the pages is gone, also the newest and oldest held; `missedSince` set, kept over a second drop, cleared; live messages during the walk; `insertSent` known, newest, in the middle, same time, older than the list.
- `frontend/tests/room/outbox-id.test.ts`, table-driven: ack before and after `chat:new`; two entries with the same body answered in reverse; the same id from another person; `chat:new` after `failed`; Retry keeps id and place; hidden entry, one message and two equal entries; end of stay.
- `frontend/tests/room/chat-return.test.ts` (fake socket): repeat order, one at a time, once per return, not for failed ones; second drop during the repeat; `CHAT_LOCKED`, `RATE_LIMITED`, `MESSAGE_NOT_FOUND`; the page walk stops at each of its four ends; leave during the walk.
- `frontend/tests/room/chat-history.test.tsx`: button, scroll, one request for many scroll events, no request while offline, failure and retry, focus, start text, status texts, an older answer under its question, "Go to newest".
- `frontend/e2e/long-drop.spec.ts`, one test with the fake server and mock API: 20 messages; send one whose ack is lost, and drop at once; 400 more arrive; restore. Then: at most 5 page requests, 300 messages, the "You missed more messages" text, the same `clientMessageId` twice on the wire. Load the rest by keyboard, then by scrolling: every message exactly once, in order, the first visible one within 2 px, the start text. At 375 px: axe, overflow, screenshots `missed.png` and `start.png` in `artifacts/screenshots/027b/`.

**Allowed edits to existing tests, all in `test(027b)`**
- `tests/room/outbox.test.ts` (every case builds or reads `localId`) and 027's outbox cases in `goals-questions-state.test.ts`: matching by body, `localId`, the `unconfirmed` flag, Retry at the end of the list, and "failed after a drop" become the rules above. A case that only tests matching by body goes, if `outbox-id.test.ts` has its replacement.
- `tests/room/chat-pending.test.tsx`: "Retry ... places it at the end" (it keeps its place); a `chat:new` or ack of my own message carries the id that was sent.
- `e2e/chat-pending.spec.ts`: test 2, the message that was not saved is sent again by itself and shows once, with no "Not sent"; test 3, the text of the timeout, and the late `chat:new` carries the `clientMessageId`. Its screenshots in `artifacts/screenshots/022b/` are restored after the run.
- `tests/room/roomReducer.test.ts`, "message merge on reconnect": the two cases "overlap" and "no overlap with fewer than 50" lose the messages older than the snapshot. "No overlap with 50" and "same id" stay.
- `tests/characterization/study-room.test.tsx`: its exact `chat:send` payload gains `clientMessageId`. 027's text about answers that are not loaded.
- `tests/helpers/fixtures.ts`, `tests/helpers/fake-socket.ts`, `e2e/helpers/{fake-socket-io,mock-api}.ts`: `clientMessageId`, ack data, a repeat answered with the first message, a lost ack, `say` with a `clientMessageId`, a snapshot of at most the newest 50, and `GET .../messages` from the same message store, 50 per page. `redesign-room*.spec.ts` have fake servers of their own, whose HTTP join has 100 messages and whose snapshot has one; they do not change.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, a baseline that differs, a type from 018b missing in `@nexus/contracts`
- Never: send a message with a new id because an answer was lost, edit or delete tests after the red commit, update snapshots, write docs/memory or docs/specs, touch lockfiles, commit secrets, push or merge

## Open questions
- For 029: a page already under way can bring back a message deleted in that moment. Default: 029 keeps the ids from `message:deleted` for the stay and leaves them out of pages, and a page sets no `questionId` of a deleted question.
- After a very long drop, should a waiting message still be sent by itself? Default: yes; it showed "Sending..." all the time, and it goes to the room's current session.
- Before 025, the server refuses pages to a viewer (`NOT_A_MEMBER`); they see the failure text. Default: accept, 028 needs 025 anyway.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/room`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Baselines unchanged, prints nothing: `git diff --stat <base>..HEAD -- 'frontend/e2e/*-snapshots'`
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 024, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL` (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/long-drop.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/027b/`. Browsers A (host), B and, for flow 6, C, each its own session, in one public room, phase DISCUSSION. "Drop" means `context.setOffline(true)`. Insert many messages with SQL into the local test database (one `INSERT ... SELECT generate_series`, bodies `m1`, `m2`, ..., one millisecond apart, never in the future).
1. **Lost answer:** B sends "hello" and drops at once; restore after 10 s -> without a click "hello" is there once in A and in B, no "Sending..." left. Do it five times. Save `lost-ack.png`.
2. **History:** insert 120 messages before B joins -> B sees the newest 50; scroll up twice -> all 120 once, in order, the view does not jump, start text. Save `history.png`.
3. **Drop with 70 missed:** drop B, insert 70, restore -> all 70 in B without a click, no "You missed more messages".
4. **Drop with 400 missed:** the same with 400 -> the text shows; load the rest -> it goes away, nothing twice. Save `missed.png`.
5. **Deleted while away** (only if 026 is merged): B holds 80 messages; drop B; A deletes one of the oldest 20 with `message:delete` over the socket; restore -> it is gone in B.
6. **Answer in an old page:** C's answer to a question, then 60 messages; B joins -> "Showing 0 of 1 answers." -> "Load older messages" -> the answer is under its question.
7. A sends while B reads old messages -> B's view stays, "Go to newest" works.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- The empty baseline diff, screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
