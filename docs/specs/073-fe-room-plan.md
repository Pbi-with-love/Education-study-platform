---
area: fe
depends_on: [068, 069, 070]
parallel_with: [074, 075]
reads: [docs/memory/R2-STUDY-SPACE.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 073 — fe-room-plan

## Goal
Work on a private study plan from inside the room without publishing it as a session goal.

## Acceptance criteria
- [ ] In the signed-in participant’s own People area, expose one visibly private My study plan entry, including mobile People. Keep it out of other cards and viewer mode. Never fetch until opened. Preserve people collapse and the shared goals editor, including unsaved edits.
- [ ] Reuse StudyPlanEntry via the public feature export. Open, select current, complete, save, reopen and see the same owner plan as Dashboard across rooms. Preserve loading, errors, 409 draft recovery, cancellation and account isolation. No plan content in goals, presence, room events, storage or telemetry.
- [ ] Opening by keyboard places focus inside. Escape and Cancel when allowed return focus to the visible invoking button on Dashboard and People, including after a rerender. Preserve busy guards and never focus a hidden or detached opener. Keep Dashboard first section at or above y200 at 375px.
- [ ] Keep touch targets accessible, focus visible, keyboard order predictable and all actions reachable without horizontal overflow at 375, 1024 and 1440. Use the existing design system.

## Decisions
Reuse the owner-only sheet and endpoint. Separate private tasks from shared goals. Fix focus return once in the shared UI. No task sharing or timer coupling.

## Scope
- May edit: frontend/src/features/room/components/ParticipantsSidebar.tsx, frontend/src/features/study-plan/components/StudyPlanEntry.tsx, frontend/src/features/study-plan/components/StudyPlanSheet.tsx, frontend/tests/room/r2-073.test.tsx and frontend/e2e/r2-073.spec.ts.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs, backend or contracts.

## Tests
Commit test(073) red first in frontend/tests/room/r2-073.test.tsx and frontend/e2e/r2-073.spec.ts covering the criteria. Record the expected failures. Freeze tests then implement with Hydrogen, verify and commit feat(073) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3173`. Generate untracked config only: `sed 's/3100/3173/g' frontend/playwright.config.ts > frontend/playwright.073.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-073.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.073.config.ts e2e/r2-073.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3173 --strictPort`

## Playwright
Use playwright-cli session r2-073 at $E2E_ORIGIN. Enter as a member, open People, edit and save privately, compare with Dashboard. Check Escape and Cancel from both entry points, mobile People and goal draft retention. Include redesign.spec.ts and both 069 E2Es in regression checks. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/073/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Approved test fixture correction
After 471c192 only, capture the two People opener references before opening the modal for busy and hidden-opener checks. Radix hides background controls while open. Separate test-only commit. Preserve all assertions and freeze corrected tests.

After 26112c3, separate E2E test commit only. Keep the initial zero and first-open GET checks. Verify two GETs after two Dashboard opens before navigating away, then require an unchanged count after room entry. Preserve all other assertions.
