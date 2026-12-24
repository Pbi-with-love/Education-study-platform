---
area: fe
depends_on: [022, 019b]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 022b: Pending chat messages, achievement event, no fake quiz, and checked frontend boundaries

## Goal
Show what happens to a chat message after Send (FR-18), show achievements when the server announces them (FR-24), remove the hard-coded quiz, and let CI check the frontend's module boundaries and lint as it does for the backend.

## Acceptance criteria

**Pending messages**
- [ ] A sent message appears at once at the end of the chat in the sender's own style, marked "Sending...", and the input is cleared.
- [ ] It becomes a normal message without ever showing twice. It is confirmed by the first of: an ok ack, or a `chat:new` from me with the same body (oldest pending one first).
- [ ] A refusal or timeout marks it "Not sent" with the reason, and "Retry" and "Delete" buttons. Several messages can be pending or failed at once; each has its own state. A failed message shows no toast as well.
- [ ] Retry sends the same body again as a new pending message at the end. A double click sends it once.
- [ ] After a drop, pending messages wait for the snapshot. One that is in it as a new message of mine with the same body is confirmed; each new message confirms at most one. The others become failed with "We could not confirm this message." Nothing is ever sent again by itself.
- [ ] While not live, Send keeps the text in the input and shows the offline toast, as in 022. A failed message can be retried only while live.
- [ ] Leaving the page keeps pending and failed messages; the end of the stay clears them.
- [ ] States are readable by screen reader (failure announced politely) and are text, not colour only. Buttons are at least 44 px high.

**Achievements**
- [ ] The socket event `achievement:unlocked` `{ code, name, description, rarity }` shows the existing `AchievementToast` (021) on whatever page the user is, during the whole stay, also while the room is still joining.
- [ ] A `code` already shown is ignored until another user logs in; two different codes both show.
- [ ] `unlockedAchievement` from the join response is no longer read; `grep -rn unlockedAchievement frontend/src` prints nothing.

**Quiz removed**
- [ ] "Leave" leaves at once: same `room:leave`, HTTP leave, lobby and status text as "Skip" does today.
- [ ] `QuizModal`, `QUIZ_QUESTIONS`, its types, state and props are gone.

**Boundaries** (`frontend/tests/unit/architecture.test.ts`)
- [ ] The rules below hold on the real `src/`, and the test catches one planted violation per rule.

| Rule | A file in | may import from `src/` only |
|---|---|---|
| a | `lib/`, `types/` | `lib/`, `types/` |
| b | `services/` | `services/`, `lib/`, `types/` |
| c | `components/ui/` | `components/ui/`, `lib/` |
| d | `components/layout/` | `components/`, `lib/`, `types/` |
| e | `features/<x>/` | its own files, the `index.ts` of another feature, `components/ui/`, `services/`, `lib/`, `types/` |
| f | `pages/` | the `index.ts` of features, `components/`, `services/`, `lib/`, `types/` |
| g | `app/`, `App.tsx`, `main.tsx` | anything, but features only through `index.ts` |
| h | a `.tsx` in `components/` or `features/`, outside a `state/` folder | also not `services/`, `lib/http`, `lib/socket` or `@tanstack/react-query` |

- [ ] No file is part of an import cycle. `src/` has no entries other than `app`, `components`, `features`, `lib`, `pages`, `services`, `types`, `App.tsx`, `main.tsx`, `index.css`.
- [ ] `explore`, `landing`, `profile` and `room` each have an `index.ts` that exports only what is used outside the feature.
- [ ] Components contain no rule about who may do what, no message merging and no code-to-text mapping; those are in `features/room/state/`.

**Lint**
- [ ] Root `eslint.config.js` has a frontend block, at the place 014b marked: `typescript-eslint` recommended for `frontend/**/*.{ts,tsx}` (tests and e2e too), with `no-explicit-any` and `no-unused-vars` as errors and the same `^_` pattern as the backend; `no-floating-promises` for `frontend/src/**`. `dist`, `test-results` and `playwright-report` are ignored.
- [ ] `frontend/package.json` has `"lint": "eslint ."`. `npm run lint -w frontend` passes, with no `eslint-disable` comment in `frontend/`. The backend and contracts lint still pass.
- [ ] The `frontend` job in `.github/workflows/ci.yml` runs `npm run lint -w frontend` after `npm ci`.

**Dead code**
- [ ] Gone: `PRIVATE_AI_SUGGESTIONS`, re-exported contract types in `features/room/types.ts`, exports nobody imports, handlers and props nobody passes.
- [ ] No baseline image changes, apart from the deleted `quiz.png`.

## Design
- **The outbox is part of `roomReducer`:** a list of `{ localId, body, state: 'sending' | 'failed', reason? }` drawn after the messages. Matching on `chat:new` and on the snapshot happens in the reducer, so it is tested without React. `localId` is made in the provider and never sent.
- "New message of mine" in the snapshot means: my `senderUserId`, and an `id` this client did not have before the drop.
- **`achievement:unlocked` does not go through the reducer** or its queue: it has no `roomId` and is not room state. `roomConnection` listens to it with the others; `RoomProvider` keeps the set of shown codes and calls `toast.custom` as 021 does.
- The architecture test follows `backend/tests/unit/architecture.test.ts` (014b): a function `violations(files: Record<string, string>)`, using Node `fs` and regular expressions. Do not import the backend's file.
- `no-floating-promises` needs types: use `projectService` as the backend block does. `frontend/tsconfig.json` leaves out `tests/` and `e2e/`, so keep the typed rule to `src/`.

## Decisions (Opus's call, override if wrong)
- **The achievement event is here and not in 022,** because its type and the event itself arrive with 019b, which runs in parallel with 022. Between 019b and this spec no toast shows, as 019b accepts.
- **The socket still lives only during a stay.** An award that arrives after the user has left the room shows no toast; it is on the profile. A socket for the whole login belongs to notifications (032).
- **No automatic resend.** The server cannot yet recognise a repeated message, so only the user can decide to send again. See the Contract need.
- **"Leave" has no confirmation.** Coming back is one click on the join screen, and 023 puts the real end-of-session summary here. This replaces 021's "Escape on the quiz stays".
- **Remove the quiz, not hide it.** Its answers go nowhere and its questions do not depend on the session. Spec 031 builds a real one.
- **The "Share screen" button stays,** although it does nothing yet: removing it changes the look, and nobody asked for it. Listed under Open questions.
- **No React hooks lint rules:** the plugin is not installed, and this spec adds no dependency.
- **`services/` stays a shared folder** next to `lib/`, instead of moving into features. Several pages use the lobby and profile data.

## Scope
- May edit: `frontend/src/**` (outside `features/room` only import lines, new `index.ts` files, and fixes needed for lint or the rules above; `components/ui/**` only lint fixes that keep the look), the `lint` script in `frontend/package.json`, the tests listed below
- Agreed exceptions to the area rule, and the only paths outside `frontend/`: the frontend block and ignores in the root `eslint.config.js`, one lint step in `.github/workflows/ci.yml`
- Must not touch: any lockfile or dependency, `frontend/e2e/flows.spec.ts-snapshots/**`, `packages/**`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(022b)` red first; tests are read-only after that commit.

**New**
- `frontend/tests/room/outbox.test.ts`, table-driven on the reducer: ack before and after `chat:new`; two pending with the same body; the same body from another person; refusal; timeout; drop with the message in the snapshot, not in it, and already known before the drop; two equal pending messages with one in the snapshot; retry; delete; end of stay.
- `frontend/tests/room/chat-pending.test.tsx`: "Sending..." then a normal message, once; `CHAT_LOCKED` shows the reason; Retry sends once on a double click; Delete; draft kept while offline; states survive a visit to Dashboard; Leave goes to the lobby with no dialog.
- `frontend/tests/room/achievement-event.test.tsx` (`<App/>`): the toast shows in the room, on Dashboard and before the snapshot; the same code twice shows once, also after leaving and joining again; two codes both show; the next user on the same tab can get the same code; a join response that still has `unlockedAchievement` shows nothing.
- `frontend/tests/unit/architecture.test.ts`: the real tree, and one planted violation per rule, for a cycle and for an extra folder.
- `frontend/e2e/chat-pending.spec.ts` (fake server from 022, with the ack held back or refused): pending and failed state are axe clean and fit at 375 px; drop right after Send, with and without the message saved, ends confirmed or failed, never twice.

**Allowed edits to existing tests, all in `test(022b)`**
- Everywhere the quiz appears, remove its steps and assertions; after "Leave" the next step is the lobby. This covers `study-room`, `lobby-refresh`, `no-ai-no-questions`, tests of 020 and 022, 021's `dialogs` and `menu-tabs-tooltip` tests, and `flows`, `a11y`, `ui-components` and `ui-look` in `e2e/`. Delete the `quiz.png` baseline.
- Where a test gets the achievement toast from the join response (021's `toast` test, `a11y`, `ui-look`, `ui-components`), the server sends `achievement:unlocked` with the same values instead. The assertions and `achievement-toast.png` stay.
- 022's test that the chat text stays in the input until the ack now expects a pending message.
- `e2e/helpers/fake-socket-io.ts`: hold back or refuse an ack, send `achievement:unlocked`.
- Import paths that change, and lint findings that do not change what a test checks.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`. `achievement:unlocked` is agreed in 019b.
- **Contract need** to repeat in `worker_done`: `chat:send` takes an optional `clientMessageId` (UUID); the server stores it once per sender, answers a repeat with ok and no second message, and returns it in `chat:new` and in the messages of `RoomSnapshot`. Then the client can match exactly and resend safely after a drop. Until then it matches by body and never resends by itself.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, a baseline that differs, a rule that the real code cannot meet, the type of `achievement:unlocked` missing in `@nexus/contracts`
- Never: add an exceptions list or `eslint-disable`, edit or delete tests after the red commit, update snapshots, write docs/memory or docs/specs, touch lockfiles, commit secrets, push or merge

## Open questions
- Should the "Share screen" button be hidden until it works? Default: leave it.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/room tests/unit/architecture.test.ts`
- Test, from the repo root: `npm run lint -w frontend && npm run lint -w backend && npm run lint -w @nexus/contracts && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Leftovers, prints nothing: `grep -rnE "QuizModal|QUIZ_QUESTIONS|quizAnswers|PRIVATE_AI_SUGGESTIONS|eslint-disable" frontend/src frontend/tests frontend/e2e`
- Baselines: `git diff --stat <base>..HEAD -- 'frontend/e2e/*-snapshots'` shows only the deleted `quiz.png`
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE: as in spec 022

## Playwright
The worker's proof is `e2e/chat-pending.spec.ts`, with screenshots `sending.png` and `not-sent.png` in `artifacts/screenshots/022b/`. With the live backend, the **shipper runs these at the Integrate step** on `http://127.0.0.1:3000`, users A (host) and B, newly registered, in one public room:
1. B joins their first room -> if 019b awards something for it, the toast shows once, about 1 s later. Save `achievement.png`.
2. A sets DISCUSSION; B sends a message -> it shows once in both browsers. Save `sent.png`.
3. B sends the same text twice, quickly -> two messages in both browsers, no pending one left.
4. B sends a message and goes offline at once; restore after 10 s -> it is either a normal message or "Not sent" with Retry, never both. If it failed, Retry -> it becomes a normal message.
5. B clicks Leave -> the lobby at once, no dialog. Save `left.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint output included
- The diff of existing test files, showing only the allowed edits
- Output of the leftovers and baseline commands, screenshot paths
- Contract need, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
