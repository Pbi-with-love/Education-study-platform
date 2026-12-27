---
area: fe
depends_on: [069, 073]
parallel_with: [077, 078]
reads: [docs/memory/R2-STUDY-SPACE.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 076 — fe-explore-resume

## Goal
Make the signed-in Explore entry feel like a personal study desk, with a direct route back to the last eligible room and the private plan.

## Acceptance criteria
- [ ] In ExploreRoute pass the current authenticated user to Explore as an optional typed prop, preserving standalone rendering and existing route behaviour. Use the public study-plan export to open My study plan directly from the compact Explore header even without a recent room. No GET until deliberate open, no task text on the public-facing surface, no cross-account content. Verify save, cancellation and keyboard focus return.
- [ ] Keep the existing Explore the Network title. Replace generic description with a short, welcoming study prompt. Give the header and RejoinCard a coherent, distinctive café desk identity with an original small decorative study illustration or motif. Maintain real title, host or topic as available, state and occupancy, full refusal, busy and retry behaviour. Never fabricate a session, autojoin or expose forbidden entries.
- [ ] Keep search, filters, onboarding, topics and feed intact. Retain the first real section at y <= 200 at 375px with and without a recent room. No empty hero or duplicate plan trigger. Keep rejoin hidden while already in a room.
- [ ] Shared Study Café direction for /explore. Use the existing Study lamp design system, restrained warm accents and legible type. Avoid duplicate banners and decorative clutter. Keep English copy, visible focus, touch targets of at least 44px, readable contrast and no horizontal overflow at 375, 1024 and 1440. Respect reduced motion. Check axe and existing style rules.

## Decisions
Reuse the existing on-demand private editor and last-session flow. Keep the plan accessible without automatically disclosing a task on a shared screen. Only change ExploreRoute wiring in the router. Siblings own filters, room rows and topics.

## Scope
- May edit: frontend/src/app/router.tsx (ExploreRoute only), frontend/src/pages/Explore.tsx, frontend/src/features/explore/components/RejoinCard.tsx, frontend/src/features/explore/components/StudyDeskHeader.tsx, frontend/src/features/explore/index.ts, frontend/tests/room/r2-076.test.tsx and frontend/e2e/r2-076.spec.ts.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs, backend or contracts.

## Tests
Commit test(076) red first in frontend/tests/room/r2-076.test.tsx and frontend/e2e/r2-076.spec.ts covering the criteria. Confirm failures are due to missing behaviour. Freeze tests then implement with Hydrogen, verify and commit feat(076) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3180`. Generate untracked config only: `sed 's/3100/3180/g' frontend/playwright.config.ts > frontend/playwright.076.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-076.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.076.config.ts e2e/r2-076.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3180 --strictPort`

## Playwright
Use playwright-cli session r2-076 at $E2E_ORIGIN. On /explore, use isolated fixtures. Exercise no recent room, eligible and full rooms, retry, long names and private plan keyboard open/save/close. Test direct account change and no plan fetch on arrival. Include redesign.spec.ts and tests/app/explore-filters.test.tsx in regression checks. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/076/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Approved logout navigation correction
After 6d7b781, correct only the logout step of frontend/e2e/r2-076.spec.ts in a separate test commit. Assert landing at /, click the sign-in action and retain the /login assertion. Keep the same app instance without reloading and preserve all cross-account checks.

## Direct account switch regression
After 33f666b add frontend/tests/room/r2-076-account-switch.test.tsx in a separate failing test commit. Freeze all prior tests. With A’s plan open, switch directly to B. Count request starts including aborted GETs. Require no additional plan request or stale content until B deliberately opens the plan, then verify B’s fetch. Reset the editor synchronously by account ID in StudyDeskHeader. Verify in Chromium as well.
