---
area: fe
depends_on: []
parallel_with: [068, 069, 070, 071]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 072 — fe-exam-timers

## Goal
Offer longer shared study blocks for exam preparation using the existing room timer.

## Acceptance criteria
- [ ] Add 50 and 90 minute focus choices to the existing timer menu beside Focus (25m). Use clear distinct names such as Study sprint (50m) and Exam sprint (90m). Retain both break options, the original default and keyboard navigation. Use unique stable item keys.
- [ ] Each new choice dispatches exactly one existing focus-cycle command with the selected minutes. Preserve existing permission checks and confirmed server timer display. Never auto-start, change mic rules or grant new controls to observers.
- [ ] Verify pause, resume, cancel and starting another preset after cancellation. Check readable long durations, error recovery, focus return, keyboard navigation and viewport fit.

## Decisions
Existing pomodoro:start supports up to 180 minutes. Reuse it. This is the timed study part of Exam Sprint, no new room type.

## Scope
- May edit: frontend/src/features/room/constants.ts, frontend/src/features/room/components/RoomHeader.tsx, frontend/tests/room/r2-072.test.tsx and frontend/e2e/r2-072.spec.ts.
- Approved test-only exception after 3c74371 in frontend/e2e/ui-components.spec.ts. Verify outdated count first, then check all five Pomodoro labels and touch targets. Preserve focus, axe and keyboard assertions. Commit separately and rerun both E2E files.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs or unrelated features.

## Tests
Commit test(072) red first in frontend/tests/room/r2-072.test.tsx and frontend/e2e/r2-072.spec.ts. Record the expected failures for each criterion. Freeze tests then implement, verify and commit feat(072) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3172`. Generate untracked config only: `sed 's/3100/3172/g' frontend/playwright.config.ts > frontend/playwright.072.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-072.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.072.config.ts e2e/r2-072.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3172 --strictPort`

## Playwright
Use playwright-cli session r2-072 at $E2E_ORIGIN. As host choose each new duration by keyboard and touch, verify payload and confirmed timer, pause, resume, cancel. Verify no start action for viewers and no menu clipping. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/072/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
