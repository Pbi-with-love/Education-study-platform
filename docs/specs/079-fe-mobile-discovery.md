---
area: fe
depends_on: [076, 077, 078]
parallel_with: [080]
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 079 — fe-mobile-discovery

## Goal
Show the first room title above bottom navigation on Explore at 375×812 even with Rejoin and onboarding present.

## Acceptance criteria
- [ ] Keep search and Quick study directly accessible. Collapse secondary filters into a keyboard-accessible mobile disclosure with an active count, clear action and accurate expanded state. Preserve query URL, sort eligibility, unknown topics, back navigation and running timer across edits and breakpoint changes.
- [ ] Reduce mobile gaps and compact Rejoin and onboarding as needed. Keep both actions and original order. In the live scenario use Distributed Systems Reading Room, Algorithms, Dan Patel, zero online, pending onboarding and first result Lo-Fi Calculus Café. Assert first title fully above fixed navigation at scroll zero. Previous first card y882. Never hide required content to satisfy this check.
- [ ] Keep desktop controls inline and desktop visuals stable. Handle long names and empty results. Keep 44px targets, focus and no overflow.

## Decisions
Address live finding msg_e6dd6cd80d9f locally using the Study lamp system. Preserve existing routes and API behaviour. See ../r2-wave4-live-check/artifacts/screenshots/integrate-r2-wave4/ for evidence.

## Scope
- May edit: frontend/src/features/explore/components/FilterBar.tsx, frontend/src/features/explore/components/RejoinCard.tsx, frontend/src/pages/Explore.tsx, frontend/src/features/onboarding/OnboardingCard.tsx, frontend/tests/room/r2-079.test.tsx and frontend/e2e/r2-079.spec.ts.
- Must not touch: sibling paths, existing tests except the approved setup change below, snapshots, dependencies or backend.

## Approved regression setup change
Neon reported 8/9 rhythm-explore checks at 67ede36 (msg_b63c1f35e085). The 375px touch flow expects secondary controls before opening Filters. Add only the Filters click after login in frontend/e2e/rhythm-explore.spec.ts in a separate commit. Preserve all assertions and frozen 89536cf tests. Rerun rhythm-explore and r2-079 together without retries.

## Tests
Commit test(079) red first with new unit and E2E cases for these criteria. Freeze tests then implement with Hydrogen and commit feat(079) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3185`. Generate untracked config only: `sed 's/3100/3185/g' frontend/playwright.config.ts > frontend/playwright.079.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-079.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.079.config.ts e2e/r2-079.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3185 --strictPort`

## Playwright
Use playwright-cli session r2-079 at $E2E_ORIGIN. Exercise combined rejoin plus onboarding, filters, clear, timer, keyboard and resizing. Include 076, 077, redesign and explore-filters regressions. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/079/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Keyboard regression after dc56e8c
For msg_c4f3faf94601 add only frontend/e2e/r2-079-focus.spec.ts as a failing regression commit before fixing FilterBar.tsx. At 640 to 639 with Level focused and disclosure previously closed, keep Level focused in an open panel or move focus to Filters. On expansion with Filters focused move focus to Topic. Preserve unrelated focus, running timers and prior tests. Verify both transitions in Chromium and rerun 079 and rhythm-explore.

Approved additive check after msg_7fd528a77e72 reported 14/15 on repeated focus tests. In a separate test commit assert Quick study has regained focus after Escape before focusing Level in r2-079-focus.spec.ts. Preserve existing assertions and verify five repetitions without retries.
