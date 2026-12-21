---
area: be
depends_on: [006]
parallel_with: [008]
reads: [docs/memory/CONVENTIONS.md]
---

# Spec 009: Pomodoro end always emits, remove dead `userRepository.rooms`

## Goal
Two small fixes from the spec 006 review. Add no new feature, event or endpoint. (1) When a Pomodoro cycle's timer ends and `repo.completeCycle` throws, the server logs the error and still emits `pomodoro:ended`, so clients are not stuck at 0. (2) Delete the unused `userRepository.rooms`.

## Acceptance criteria
- [ ] **Start path.** In `backend/src/services/pomodoroService.ts`, inside the timer callback set by `start`, `completeCycle` rejects. The callback then calls `console.error('[socket pomodoro:ended]', error)` once and emits `pomodoro:ended` `{ roomId, cycleType }` (the started type) once. The room's `meta.pomodoro` is `null`, and nothing rejects unhandled.
- [ ] **Resume path.** The timer callback set by `resume` does the same, with `cycleType` = the paused cycle's type.
- [ ] **Unchanged behaviour.** When `completeCycle` succeeds, the emit is the same as today (payload, order and count). A stale timer still emits nothing: `meta` is gone, or `meta.pomodoro.cycleId` differs. The `start`/`pause`/`resume`/`cancel` handlers keep their 006 error behaviour: a DB error there emits nothing.
- [ ] **Dead code.** `rooms(userId)` is removed from `backend/src/repositories/userRepository.ts`. `grep -rn "\.rooms(" backend/src` finds nothing that calls the user repository.
- [ ] Every existing test passes unchanged. `npm run typecheck` exits 0.

## Decisions (Opus's call, override if wrong)
- Fix: remove the `return;` in the two `catch` blocks of the timer callbacks, so the code falls through to `emit`. `currentMeta.pomodoro = null` already runs before the DB call. Why: it is the smallest diff and restores the behaviour from before 006.
- Keep the log tag `'[socket pomodoro:ended]'`. Why: the 006 convention, and the test can assert it.
- No `CONTRACTS.md` edit. Why: the contract already says "at end room `pomodoro:ended`". The 006 rule "a handler that hits a DB error … emits nothing" covers socket handlers, and the timer end is not one of them.
- `tests/unit/userService.test.ts` keeps its `rooms:` fake entry, unedited. Why: it is passed through a spread into `fake<T>(Partial<…>)`, and TS runs no excess-property check on spread members, so it still typechecks. If `tsc` disagrees, ask before editing that test.
- Test in a unit file with `vi.useFakeTimers()` and the existing `fake`/`rows` helpers. No socket integration test. Why: the bug lives entirely in `pomodoroService`, and a unit test is fast and deterministic.

## Scope
- May edit: `backend/src/services/pomodoroService.ts`, `backend/src/repositories/userRepository.ts`, `backend/tests/unit/pomodoroEnd.test.ts` (new)
- Must not touch: every existing test file, `backend/tests/helpers/**`, `backend/tests/unit/fakes.ts`, `backend/schema.sql`, `backend/package.json`, `backend/package-lock.json`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(009)` red first; tests are read-only after that commit.
- `backend/tests/unit/pomodoroEnd.test.ts` (copy the setup pattern of `tests/unit/realtimeService.test.ts`):
  1. Start path: `startCycle` gives `{ id: 'c' }` and `completeCycle` returns `Promise.reject(new Error('db down'))`. Spy on `console.error` (mock implementation) and use a `vi.fn()` emit. Call `start` with `durationMinutes: 1, cycleType: 'short_break'`, then `await vi.advanceTimersByTimeAsync(60000)`. Expect emit last called with `('pomodoro:ended', { roomId: 'r', cycleType: 'short_break' })`, `console.error` called with `'[socket pomodoro:ended]'` and the error, and `meta.pomodoro` to be `null`. Red on the current code.
  2. Resume path: start, pause after 10 s, resume, advance 50 s, then the same expectations with `cycleType: 'focus'`. Red on the current code.
  3. Success path: `completeCycle` resolves. Emit is called with `pomodoro:ended` exactly once and `console.error` is not called. Green on both the red and green commits (a guard).
- The dead-code removal needs no new test (`npm run typecheck` proves no caller).
- Runner setup: none.

## Contract changes
- None (the behaviour matches the existing `pomodoro:start` contract).

## Boundaries
- Always: run `npm test` and `npm run typecheck` before reporting, follow `docs/memory/CONVENTIONS.md`, and make the smallest diff that passes.
- Ask first (via `orca orchestration ask`): any new dependency, any change outside the three paths in scope, or an existing test or typecheck failure caused by the `rooms` removal.
- Never: edit existing tests, edit or delete tests after the `test(009)` commit, write `docs/memory` or `docs/specs`, commit secrets, push or merge.

## Open questions
- None. The behaviour was chosen in the plan: emit anyway, and the cycle row may stay `running` in the DB when `completeCycle` fails. Default: accept it, since the error is logged.

## Commands
- Prereq: spec 006 is merged, Postgres and Redis run locally, then `cd backend && npm install`
- Test: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test && npm run typecheck`
- Unit only (fast loop): `cd backend && npx vitest run tests/unit/pomodoroEnd.test.ts`
- Run: `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start`, then `curl -s http://127.0.0.1:4000/health`

## Playwright
None (no UI).

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (implementer, Terra test run)
- The test-commit SHA, showing tests 1 and 2 red and test 3 green at `test(009)`. The full test output re-run by the worker lead (command + pass/fail counts)
- `npm run typecheck` output, `npm start` + `/health`
- Open issues / assumptions

## Failure semantics
A non-zero test exit, or a test changed after the red commit, means the task failed (not a deliverable).
