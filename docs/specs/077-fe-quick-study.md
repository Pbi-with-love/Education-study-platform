---
area: fe
depends_on: []
parallel_with: [076, 078]
reads: [docs/memory/R2-STUDY-SPACE.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 077 — fe-quick-study

## Goal
Let a learner start a personal timed study block immediately from Explore, without creating or joining a room.

## Acceptance criteria
- [ ] Mount a distinct compact Quick study control at the start of the Explore FilterBar component, visually separate from filters. Offer 25, 50 and 90 minutes via an accessible disclosure or dialog. Explicit Start only. Clearly label solo use, no progress credit and that leaving Explore or refreshing ends the timer. No automatic join, media, storage, notifications, socket or API calls.
- [ ] Show remaining minutes and seconds and a concise study prompt. Pause, resume, end and start again without duplicate ticks. Refuse accidental duration changes during a running or paused block. Compute from an absolute deadline, reconcile after tab suspension and clamp at zero. Finish once with an accessible status and a clear restart option. No screen-reader announcements every second.
- [ ] Collapsing the controls leaves remaining time visible. Keep the timer across normal search, filter and pagination updates on Explore. Clean up on unmount. Preserve focus return and Escape behaviour. Use deterministic clock tests for all durations, paused time, elapsed jumps, completion and cleanup. Keep normal room discovery fully usable.
- [ ] Shared Study Café direction for /explore. Use the existing Study lamp design system, restrained warm accents and legible type. Avoid duplicate banners and decorative clutter. Keep English copy, visible focus, touch targets of at least 44px, readable contrast and no horizontal overflow at 375, 1024 and 1440. Respect reduced motion. Check axe and existing style rules.

## Decisions
Bound the first release to page-local solo study. Existing shared room timers remain host controlled. Choose a compact interaction that works when filters wrap, including Sort and Clear filters. The mount point is only a layout boundary, never couple timer state to filter parameters.

## Scope
- May edit: frontend/src/features/explore/components/FilterBar.tsx, frontend/src/features/explore/components/QuickStudy.tsx, frontend/src/features/explore/useQuickStudy.ts, frontend/tests/room/r2-077.test.tsx and frontend/e2e/r2-077.spec.ts.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs, backend or contracts.

## Tests
Commit test(077) red first in frontend/tests/room/r2-077.test.tsx and frontend/e2e/r2-077.spec.ts covering the criteria. Confirm failures are due to missing behaviour. Freeze tests then implement with Hydrogen, verify and commit feat(077) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3181`. Generate untracked config only: `sed 's/3100/3181/g' frontend/playwright.config.ts > frontend/playwright.077.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-077.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.077.config.ts e2e/r2-077.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3181 --strictPort`

## Playwright
Use playwright-cli session r2-077 at $E2E_ORIGIN. On /explore, use isolated fixtures. Choose duration by keyboard, start and collapse, search, pause and resume, end, verify natural completion using a controlled clock, leave and return. Confirm no shared timer action. Include tests/app/explore-filters.test.tsx and redesign.spec.ts. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/077/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
