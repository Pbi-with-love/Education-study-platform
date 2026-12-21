---
area: fe
depends_on: [002]
parallel_with: [004]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/specs/002-fe-typescript-refactor.md]
---

# Spec 005: Remove AI and anonymous questions from the frontend

## Goal
Runs on the TypeScript frontend from spec 002 after it is merged (paths below use the 002 layout). Remove every AI feature and the anonymous questions feature from the FE, and neutralise the marketing copy that advertises AI. The user will redesign these later. Plain room chat (`chat:send`/`chat:new`), reactions, presence, pomodoro, phases, media, the post-session quiz and every other screen behave exactly as before. Old history messages with `messageType: 'ai'` show in Live Chat as ordinary messages.

## Acceptance criteria
- [ ] Commit `test(005)` adds `frontend/tests/removal/no-ai-no-questions.test.tsx` (see Tests). At that commit `npm test -- tests/removal` fails; `worker_done` includes the run output and lists which checks were already green (guards).
- [ ] StudyRoom, in-room:
  - The center tab bar (Video / Questions / Room AI / My AI) is gone, together with `centerTab`; the video area (local video, participant tiles, "Room insight") always shows in the center column, as the Video tab did.
  - No Questions panel, no Room AI panel, no My AI panel, no question or AI inputs, no "NexusAI" label. The mobile nav loses its `AI` button and keeps People / Video / Chat.
  - The socket code neither emits nor listens to `ai:room:ask`, `ai:private:ask`, `ai:room:new`, `ai:private:new`, `question:ask`, `question:upvote`, `question:new`, `question:upvoted`. `room:joined.questions` is not read (a payload that still carries it is ignored).
  - History from `POST /api/rooms/:roomId/join` is no longer split by `messageType`: every message, including `'ai'` ones, goes to Live Chat and renders through the same message markup and reaction bar as a `'text'` message. A message with `senderUserId`, `senderName` and `senderAvatarUrl` all `null` renders its body without throwing.
  - Kept unchanged: chat, chat context tags (including "❓ Question"), the 👍/🤯/❓ reaction bar, "❓ I don't understand the last message", phases, pomodoro, media, lurk, close room, achievement toast, and the post-session quiz modal (static, client-only `QUIZ_QUESTIONS`, answers never sent: it is not AI-driven, so it stays).
- [ ] Hooks, components and types: `features/study-room/hooks/useQuestions.ts` and `useRoomAi.ts` (or whatever 002 named them) and the questions and AI panel components are deleted. `src/types/socket.ts` no longer declares the 8 events above, and its `room:joined` payload has no `questions`. `src/types/api.ts` no longer exports `AiRoomMessage`. The history message type keeps `messageType: string` (or a union that includes `'ai'`); the knowledge-feed type stays as in CONTRACTS.md (`'ai'|'text'`).
- [ ] Explore knowledge feed: every item renders like a `'text'` item (the `MessageSquare` icon box, no `BrainCircuit` box, no `AI` pill). Body, `senderName`, room title and reaction count render as before.
- [ ] Copy edits (text only, same elements, classes and layout):
  - `Landing` hero: "Real-time collaboration, AI-augmented insights, and collective growth." → "Real-time collaboration, shared insights, and collective growth."
  - `Landing` purple card: title "AI-powered co-pilot" → "Focus together"; body → "Shared Pomodoro timers, room phases and live status keep every session on track."; the `{/* AI Co-pilot Card */}` comment → `{/* Focus Card */}`. Icon and "Learn more" stay.
  - `Login`: "…a focused path into your rooms, AI copilots, and personal dashboard." → "…a focused path into your rooms and personal dashboard."; chip `'AI-assisted flow'` → `'Focused flow'`.
  - `Dashboard`: button "Generate AI Report" → "Generate Report"; heading "AI Recap" → "Recap"; fallback "…get personalized AI insights based on your progress." → "…get personalized insights based on your progress."; comment `{/* AI Recap widget */}` → `{/* Recap widget */}`.
- [ ] Grep checks, each prints nothing:
  - `grep -rnwE "AI|NexusAI|Gemini" frontend/src`
  - `grep -rnE "ai:(room|private)|question:(ask|upvote|new)|useRoomAi|useQuestions|AiRoomMessage|privateAi|roomAi|centerTab" frontend/src`
- [ ] Tests: every 002 test passes unchanged except the deleted ones listed under Decisions (`git diff --stat <base>..HEAD -- frontend/tests/characterization frontend/tests/helpers frontend/tests/setup.ts frontend/e2e/*.ts frontend/e2e/helpers frontend/vitest.config.ts frontend/playwright.config.ts` is empty, where `<base>` is the commit the worker starts from). `git diff --stat <test-sha>..HEAD -- frontend/tests/removal` is empty.
- [ ] Playwright baselines: only screens that changed are re-recorded, and only from this set: `01-landing`, `02-login`, `03-explore`, `04-dashboard`, `07-study-room`, `08-study-chat`, `09-study-pomodoro`. `05-profile`, `06-study-lobby`, `10-study-after-leave` must pass without re-recording.
- [ ] `npm test`, `npm run typecheck`, `npm run build`, `npm run test:e2e` exit 0. No dependency added or removed.

## Decisions (Opus's call, override if wrong)
- The quiz modal stays: its questions are a hard-coded `QUIZ_QUESTIONS` constant and the answers are never sent, so it has no AI in it.
- Remove the center tab bar entirely instead of leaving a lone "Video" tab — a one-button toggle is dead UI, and deleting it is the smaller diff.
- Old `'ai'` history messages need no label or avatar fallback (an empty sender name and a broken avatar image are acceptable) — "no crash" is the requirement, and spec 003 audits the look later.
- Knowledge-feed `'ai'` items lose their special icon and `AI` pill (consistent with chat), but `senderName` ('AI Assistant' from the BE) is data and still shows.
- Copy edits replace AI claims with true features (Pomodoro, phases, live status) at the same length, so layouts and screenshots move as little as possible. Icons (`BrainCircuit`, `Sparkles`) are decoration and stay. "Smart Insights" pill and "collective intelligence" stay (not AI claims).
- Keep the "I don't understand the last message" behaviour as it is: it reacts ❓ to the last message whatever its type (the old `!last.messageType !== 'ai'` check was always true).
- Deleted tests (feat commit): none of the 002 characterization tests or e2e flows cover AI or questions, so all of them stay. Delete whole the unit-test files for the removed hooks/components (`frontend/tests/unit/useQuestions.test.ts(x)`, `frontend/tests/unit/useRoomAi.test.ts(x)` and any test of the questions/AI panel components, whatever names 002 gave them). In kept unit files (e.g. `useRoomSocket`), delete whole only the `it` blocks that assert a removed event or `questions`; never edit a kept assertion. `worker_done` lists every deleted file and `it` title.
- The read-only 002 fixtures still carry `room:joined.questions` and an `'ai'` knowledge-feed item. They stay and double as proof that the FE ignores or neutralises them.
- New tests live in a new folder `frontend/tests/removal/` so no 002 file changes. They use only the 002 helpers (`fetch-stub`, `fake-socket`, `fixtures`) and import `src/App`/`src/pages/*` without extension.
- No `CONTRACTS.md` or `GLOSSARY.md` edit: spec 004 already moved these events to "Removed (spec 004)".

## Scope
- May edit: `frontend/src/**`; `frontend/tests/removal/**` (new, red commit only); `frontend/tests/unit/**` (deletions listed above only); `frontend/e2e/flows.spec.ts-snapshots/*.png` (re-record only the allowed set)
- Must not touch: `frontend/tests/characterization/**`, `frontend/tests/helpers/**`, `frontend/tests/setup.ts`, `frontend/e2e/*.ts`, `frontend/e2e/helpers/**`, `frontend/{vitest,playwright,vite}.config.ts`, `frontend/tsconfig.json`, `frontend/package*.json`, `frontend/index.html`, `frontend/metadata.json`, `frontend/README.md`, `frontend/.env*`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(005)` red first; tests are read-only after that commit.
- `frontend/tests/removal/no-ai-no-questions.test.tsx`:
  - Landing (via `App` logged out), Login, and Dashboard (fixtures): `document.body.textContent` does not match `/\bAI\b/`, `/co-?pilot/i` or `/NexusAI/`.
  - Explore with `fixtureKnowledgeFeed` (an `'ai'` item): its body renders; `queryByText('AI', { exact: true })` is null.
  - StudyRoom join (stub `POST /api/rooms/room-1/join` with `fixtureJoinResponse` plus one extra message `{ id: 'msg-ai-1', body: 'Old AI hint', messageType: 'ai', senderUserId: null, senderName: null, senderAvatarUrl: null, createdAt }`), then push `room:joined` = `fixtureRoomJoinedPayload` (it carries `questions`):
    - 'Old AI hint' renders inside the Live Chat column and has the 👍/🤯/❓ reaction buttons next to it.
    - No button named `/^Questions$/`, `/Room AI/`, `/My AI/` or `/^AI$/`; the question body 'When should we prefer Dijkstra over Bellman-Ford?' is not in the DOM; no text `NexusAI`.
    - Push `ai:room:new`, `ai:private:new`, `question:new`, `question:upvoted` with plausible payloads: no error, and none of their bodies appear in the DOM.
    - Send a chat message, toggle a reaction, leave via the quiz (`Skip`): no recorded emit has an event name starting with `ai:` or `question:`; `chat:send`, `room:leave` are still emitted.
- Runner setup: none (in place from 002).

## Contract changes
- None. Spec 004 already marked the AI and question events, `room:joined.questions` and `AiRoomMessage` as removed in `docs/memory/CONTRACTS.md`.

## Boundaries
- Always: run all four commands under Commands before reporting; follow `docs/memory/CONVENTIONS.md`; keep every other string, class name, API call and emitted event identical; smallest diff that passes.
- Ask first (via `orca orchestration ask`): any dependency change; edits outside scope; a 002 test that fails for a reason other than a removed feature; a screenshot outside the allowed set that changes.
- Never: redesign or restyle anything (spec 003 does that); touch chat, reactions, pomodoro or the quiz behaviour; edit or delete tests after `test(005)` (beyond the listed 002 unit-test deletions in the feat commit); write `docs/memory` or `docs/specs`; commit secrets; push or merge.

## Open questions
- Old `'ai'` messages show in chat with an empty sender name. Default: no fallback label; the user may want "AI Assistant" or to hide them.
- `index.html` title "My Google AI Studio App" and `metadata.json` still mention AI. Default: untouched (not shown on any screen; 002 lists the title as a known quirk).

## Commands
- Prereq: spec 002 is merged; `cd frontend && npm install && npx playwright install chromium`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && lsof -nP -iTCP:3100 -sTCP:LISTEN; npm run test:e2e`
- Re-record baselines (after the code is done, once): `cd frontend && npx playwright test --update-snapshots=changed && git status --short e2e/flows.spec.ts-snapshots` (only allowed-set files may show)
- Run: `cd frontend && lsof -nP -iTCP:3000 -sTCP:LISTEN; VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000` (BE from 001/004 on `127.0.0.1:4000`)

## Playwright
Automated: the existing `frontend/e2e/flows.spec.ts` (mocked API). With `playwright-cli` against `http://127.0.0.1:3000` and the real BE (if 004 is not merged, report `pending: BE not merged`), screenshot each step to `artifacts/screenshots/005/`:
1. `/` -> landing hero and the purple card read "shared insights" / "Focus together", no "AI" anywhere -> click Login -> no "AI copilots"/"AI-assisted flow"
2. Sign in -> Explore -> knowledge feed has no `AI` pill -> Sidebar Dashboard -> "Generate Report" and "Recap", no "AI"
3. Sidebar study room -> create a room -> no tab bar above the video area, no Questions/Room AI/My AI; send a chat message -> it appears with reactions; react 👍 -> count shows
4. Mobile width 375x812 -> bottom nav shows People / Video / Chat only
5. Leave -> quiz modal -> Skip -> back in the lobby

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA and its red run output (with the guard list); test output re-run by the worker lead (command + pass/fail counts for vitest and playwright)
- Output of the grep checks, `npm run typecheck`, `npm run build`, and the `git diff --stat` immutability checks
- Deleted 002 unit-test files and `it` titles; re-recorded snapshot file names
- Playwright screenshot paths
- Open issues / assumptions

## Failure semantics
A non-zero test exit, a test changed after the red commit, or a re-recorded baseline outside the allowed set means the task failed (not a deliverable).
