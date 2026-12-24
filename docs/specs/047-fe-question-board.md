---
area: fe
depends_on: [044, 046]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 047: Question board (frontend)

## Goal
Someone whose question found no answer in its room puts it on the board, and any signed-in learner can answer it (insight S7). An anonymous question stays anonymous, also for a person who looks at the asker's screen.

## The anonymity rule
1. **The board and the page of a question look the same to the asker as to anyone else** while no menu is open: no "your question", no extra button, no other order. What only the asker can do is in menus that everybody has.
2. The one place that lists my questions is `/board/mine`. It opens only by my click, and the links to it are the same for everyone, whether they have questions or not.
3. No toast, page title, URL, storage or console line holds the text of a question or says whose it is. The page title is the same for every question.
4. The rules hold for named questions too, so a difference never says something.
5. Never say or guess which room or group a question comes from, who asked, or that something is missing. Codes and flags decide, never `message`.

## Acceptance criteria

### Where it is
- [ ] The Sidebar entry "People" (046) becomes "Community", still leading to `/people`; it is current on `/people*` and `/board*`. The Sidebar keeps nine entries. The link on Profile is renamed too.
- [ ] `/people`, `/board` and `/board/mine` have a row of links on top, "People" and "Board" (`nav`, name "Community", `aria-current`). The tabs of 046 stay below it. A person's page and a question's page do not have it.
- [ ] Routes, all guarded: `/board`, `/board/mine`, `/board/:id`. F5 and Back keep the place.

### Board
- [ ] Newest first, "Load more". Each question: its text (folded after 4 lines), topic, name and picture or "Anonymous" with the one fixed icon of 027, time, "No answers yet" / "1 answer" / "3 answers", and "Accepted answer" if there is one. The text leads to `/board/:id`, a name to the person's page; "Deleted user" is no link.
- [ ] Filters in the URL: topic (`topicId`, from `GET /api/topics`) and "Without an answer" (`unanswered=true`). An unknown topic is dropped. Changing a filter starts at the first page.
- [ ] A button "My questions" leads to `/board/mine`.
- [ ] Empty: "No questions here yet. When a question finds no answer in its room, the person who asked can put it here." With a filter: "No question fits these filters." and "Clear filters".

### One question
- [ ] The question as above with its whole text, then the accepted answer with "Accepted answer", then the others newest first with "Load more". The accepted one shows once.
- [ ] An answer shows name, picture, time and text. Line breaks are kept.
- [ ] Every question and answer has a menu. Its entries, from the flags:

| On | Who | Entries |
|---|---|---|
| question | `isMine` | the line "You asked this. Only you see this." and "Withdraw question" |
| question | else | "Report" |
| answer | I wrote it | "Delete my answer"; also "Accept answer" if I asked |
| answer | I asked, someone else wrote it | "Accept answer", "Remove answer", "Report" |
| answer | else | "Report" |

- [ ] "Accept answer" is not there on the accepted one. Accepting another replaces it.
- [ ] **Answer field:** up to 4000 characters, with "Everyone signed in can read your answer, with your name." Under every anonymous question, for everyone, also: "This holds for the person who asked, too."
- [ ] If an answer of mine is loaded, the field is replaced by "You answered this. To change it, delete your answer and write a new one." After deleting my own, its text is back in the field.
- [ ] The text stays until the server says yes. `ALREADY_ANSWERED`: "You cannot add another answer to this question.", nothing more. `RATE_LIMITED`: "You wrote many answers. Wait 10 minutes and try again."
- [ ] Questions asked first, in the confirm dialog: "Delete my answer": "Your answer is erased for everyone." "Remove answer": "<name>'s answer is gone for everyone, and they can't answer this question again. They are not told." "Withdraw question": "This erases the question and its 3 answers for everyone. The question in the room stays. You can put it on the board again." (`answerCount`; without the part about answers at 0). After withdrawing: `/board`, replacing the page in the history.
- [ ] `QUESTION_NOT_FOUND` or a malformed id: "We could not find this question." with "Back to board". `ANSWER_NOT_FOUND`: "This answer is no longer there.", and the page loads again.

### Cover and report
- [ ] `isCovered`: the cover of 046, "Reported by several people." with "Show anyway", in lists, on the page and on the accepted answer. The text is not in the HTML before the click. A covered question in the list leads to its page with "Open question".
- [ ] "Report" opens the dialog of 029 with this text: "The admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves. When several people report a text, it is covered, and readers see it only after a click." It is the same for an anonymous question.
- [ ] The admin list of reports (056) names the kinds "Board question" and "Board answer". Hiding a question there says "Its answers are hidden with it.", hiding an answer "If you restore it later, it is not the accepted one any more."; the text about votes is only for questions in a room. For an anonymous board question nobody is named and nothing offers to suspend anyone.

### My questions (`/board/mine`)
- [ ] On top: "Only you see this page." Two sections, each with its own loading, error and empty state.
- [ ] **"Not on the board"** (`publishable`): text, "Asked on <date>", "in <room>" as a link if `room` is set, else nothing, "Asked anonymously" or "Asked with your name", and "Put on the board". Empty: "Nothing to put on the board. A question shows up here when its session has ended and no answer was accepted."
- [ ] **"On the board"** (`mine=true`): as on the board, with "Load more". Anonymous ones say "Others see: Anonymous". Empty: "None of your questions is on the board."
- [ ] The session summary has, for everyone who opens one and without asking the server: "A question found no answer? After the session, the person who asked can put it on the board." with the link "My questions". The tab "My notes" has the same link in one line.

### Put on the board
- [ ] A dialog with the text to edit (1 to 1000 characters, with a counter) and the topic (the suggestion preselected if there is one; it is a choice also if `GET /api/topics` does not have it; without one nothing is chosen, and one is needed).
- [ ] Always visible in it:
  - "Take out names of people, rooms and groups. Everyone signed in to Nexus can read this."
  - "People from the room may recognise it." and, if anonymous, "and guess that it was you."
  - "It stays if you delete your account, without your name. Withdraw it first if you want it gone."
- [ ] The button says how: "Publish anonymously" or "Publish as <my name>". There is no switch: "You asked it this way in the room, so it stays this way."
- [ ] Closing the dialog keeps the edited text and topic while I stay on the page.
- [ ] Afterwards the row moves to "On the board", with the status "It is on the board." If the answer has another text than I sent, it was there before: "It was on the board already, with this text. To change it, withdraw it and publish again."
- [ ] `INVALID_STATE`: "This can't go on the board now: its session is still running, or an answer was accepted." `QUESTION_NOT_FOUND`: "This question is no longer there." Both load the list again. `RATE_LIMITED`: "You put 5 questions on the board in 24 hours. Try again later."

### Notification (035, 044)
- [ ] `board_question_answered`: "<name> answered your question on the board.", leads to `/board/:id`. Like `question_answered` it makes **no toast**, also no "Something new for you.". Its switch in Settings: "Someone answers my question on the board".

### Delete account (030)
- [ ] The dialog also says, for everyone: "Questions and answers on the board stay too, without your name. Withdraw or delete them first if you want them gone."

### Quality
- [ ] Changes show after the server's answer; two clicks send one request. Lists and pages load again when the window gets the focus; a text in the answer field survives that. An `id` already shown is not shown twice.
- [ ] Each part has its loading state without invented content, and "Could not load this. Try again." on failure.
- [ ] All text is plain text: `<b>` and `**` show as typed, links are not made clickable.
- [ ] 1000 and 4000 characters without spaces, a 60-character name and 45 answers: nothing overflows at 375, 768 and 1440 px.
- [ ] Controls are at least 44 px high and work by keyboard; menus and dialogs give focus back; when an item goes, focus moves to the next one or the heading, and a polite status says what happened; menu buttons are named by what they belong to ("Options for the answer by <name>", "Options for this question"); axe is clean in every state; reduced motion is respected. `architecture.test.ts`, `style-rules.test.ts` and lint pass unchanged.

## Design
```
features/board/   BoardList, BoardFilters, QuestionItem, QuestionView, AnswerItem, AnswerForm, MyQuestions, PublishDialog,
                  rules.ts (questionMenu, answerMenu, withdrawText, topicChoices), index.ts
pages/{Board,BoardQuestion,MyQuestions}.tsx, services/boardService.ts, components/layout/CommunityNav.tsx
```
- Keys start with `['board']`: `'list'` + filters, `'mine'`, `'publishable'`, `['question', id]`. Every command invalidates `['board']`. Cursors are passed on, never read. Nothing of `publishable` is merged into a board question, and nothing here goes into the room state (`askedIds`).
- `rules.ts` is the only place that reads `isMine` of a question. `QuestionItem` and `AnswerForm` do not get it.
- Reuse: `ReportDialog` (`features/chat`), `cover`, `confirm-dialog`, `select`, the relative time of 040, the `['topics','all']` query of 028.
- Commit in this order: navigation, board, question page, my questions and publishing, links and notification.

## Decisions (Opus's call, override if wrong)
- **047 is the board only; posts are 048.** Together they are too much for one worker.
- **"Community" with a row of links, not more tabs.** People, Board and later Posts are pages of their own, `/people` keeps its four tabs and links, and the Sidebar does not grow.
- **Publishing starts on "My questions", and the summary and the notes page lead there.** The API does not say which session a question is from, a session usually still runs when its summary opens, and a list or button only for people with an open question would show who asked.
- **Everything of the asker sits in menus, for named questions too.** One path, and nobody has to think about who sees the screen.
- **The filter "mine" is not on the board,** for the same reason.
- **The warning about the own name stands under every anonymous question.** Only for the asker it would give them away.
- **No search, sorting, votes or sharing button.** Nobody asked.

## Scope
- May edit: `frontend/src/features/board/**` (new), `frontend/src/pages/{Board,BoardQuestion,MyQuestions}.tsx` (new), `frontend/src/pages/{People,Profile,Notes}.tsx` (navigation, link), `frontend/src/services/boardService.ts` (new), `frontend/src/app/**`, `frontend/src/components/layout/{Sidebar,CommunityNav}.tsx`, `frontend/src/components/ui/**` (missing variants only), `frontend/src/features/{session-summary,notes}/**` (the link), `frontend/src/features/notifications/**` (the type), `frontend/src/features/settings/**` (the sentence), `frontend/src/features/admin/**` (the two kinds), `frontend/src/features/chat/ReportDialog.tsx` and `index.ts` (text and target as props, if they are not yet), `frontend/src/lib/errors.ts`, `frontend/src/types/ui.ts`, `artifacts/screenshots/047/**`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, other features and pages

## Tests (written test-first by the area worker)
Worker commits `test(047)` red first; tests are read-only after that commit, except the baselines below. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/board/rules.test.ts`: every row of the menu table, accepted or not; withdraw text at 0, 1 and 3; topic choices with a suggestion in the list, outside it, and none.
- `frontend/tests/board/board.test.tsx` (`<App/>`): filters, URL, F5, unknown topic; paging with a repeated `id`; both empty texts; covers; failed first and second page; `/people` and `/board` from the Sidebar.
- `frontend/tests/board/question.test.tsx`: answer, each refusal with the text kept, delete and text back, accept, change, remove, withdraw, report; the accepted one once; covered question and accepted answer; not found; refetch on focus while typing; double clicks.
- `frontend/tests/board/my-questions.test.tsx`: both sections filled, empty and failing alone; publish as anonymous and named; edited text; each warning; no topic; on the board already; each refusal; closing and opening keeps the text.
- `frontend/tests/board/board-anonymity.test.tsx`:
  1. `/board` and `/board/:id` with `isMine` true and false, otherwise equal, anonymous and named: the HTML is identical with menus closed.
  2. The summary and "My notes" are identical with and without publishable questions, and `publishable` is requested only on `/board/mine`.
  3. After publishing, answering an own question, accepting and withdrawing: `document.title`, URL, both storages and the console hold neither the text nor the word "your question".
  4. A live `board_question_answered` makes no toast or status text; only the number goes up.
- `frontend/tests/admin/board-reports.test.tsx`: both kinds with their words and actions; an anonymous question by two askers gives identical HTML.
- `frontend/e2e/board.spec.ts`: publish, answer, accept, remove, withdraw, by keyboard at 1440 px and at 375 px; axe and overflow at 375, 768 and 1440 on all pages, menus and dialogs, with the long data.

**Allowed edits to existing tests, all in `test(047)`**
- Helpers and fixtures: board endpoints, empty by default; the seventh notification type. New data goes into `tests/helpers/board.ts` and `e2e/helpers/board.ts`.
- "People" in the Sidebar and on Profile is "Community"; the row of links on `/people`; one more line in the summary, "My notes" and the delete dialog; seven notification switches.
- `e2e/shots.spec.ts`: `board`, `board-question`, `board-mine`, each also empty and long, `board-publish`, `board-covered`.
- Baselines that may be regenerated in the `feat(047)` commit: `03` to `10` in `flows.spec.ts-snapshots/` and all in `ui-look.spec.ts-snapshots/`, for the renamed entry only. Attach before and after.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; open the shots and fill in the checklist; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`, any further place that shows a question is mine
- Never: show, store or log who asked an anonymous question; publish without a click on the button that says how; invent questions or answers; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Should the asker see "your question" openly on a named question? Default: no, only in the menu, as for anonymous ones.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/board`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Shots: `cd frontend && SHOTS_DIR=../artifacts/screenshots/047 npx playwright test e2e/shots.spec.ts` (do not commit `html/`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 045, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL`, and `npm run db:seed -w backend` for topics (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/board.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/047/`. Browsers A, B, C, each its own session.
1. A new user opens Community -> Board and "My questions" -> honest empty texts. Save `empty-*.png`.
2. In a private room B asks one question anonymously and one by name; nobody answers. While the session runs "My questions" has neither; after everyone left and the session ended, both. Save `mine.png`.
3. B publishes the anonymous one with an edited text. Save `publish.png`. C, who was never in the room, sees the new text and "Anonymous". Search the board answers C receives for B's id and username, and the room's id and title -> none.
4. Compare `/board/:id` in B and C with menus closed -> the same. Save `question-b.png`, `question-c.png`.
5. C answers -> B's bell goes up without a toast; the list leads to the question. B accepts from the menu -> C sees "Accepted answer". Save `accepted.png`.
6. A answers, B removes it -> gone for all; A tries again -> "You cannot add another answer to this question."
7. B answers their own question -> the name shows on the answer, the question stays "Anonymous".
8. B withdraws -> C's page says "We could not find this question." after a focus change; B can publish it again.
9. Three accounts made 8 days old with SQL report C's answer -> covered for all, text after a click. Save `covered.png`. An admin finds the three reports and hides the answer -> gone for all.
10. Flows 2, 3 and 5 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- `grep -rn "isMine" frontend/src/features/board`, with one line per hit saying why nobody looking at the screen learns who asked
- The diff of existing test files, showing only the allowed edits
- Shot paths at the three sizes, the checklist per screen, and the honest weak points; before and after of regenerated baselines
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
