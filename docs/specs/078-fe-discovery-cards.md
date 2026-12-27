---
area: fe
depends_on: []
parallel_with: [076, 077]
reads: [docs/memory/R2-STUDY-SPACE.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 078 — fe-discovery-cards

## Goal
Help learners choose a room at a glance by subject, atmosphere, activity and available seats. Make topics a visual way to discover rooms.

## Acceptance criteria
- [ ] Redesign Explore RoomCard within the existing divided list. Preserve real title, topic, level, room type, host fallback, occupancy, current state and accessible View room action. Add an at-a-glance capacity cue and honest text for empty, occupied and full rooms. Use real participantCount and maxCapacity, handle singular, clamp visual values and update on rerender. Never imply membership is guaranteed. Full rooms still permit preview.
- [ ] Give Focus, Discussion and Chill distinct accessible visual cues. Keep type separate from current state. Unknown types must degrade gracefully without leaking raw codes. Use original small visual motifs, no fake avatars, invented live data or subject stereotypes. Make topic tiles feel related, expose real counts and a discoverable action to apply a topic. Preserve matching and trending variants, empty states and long labels.
- [ ] Preserve order, top-six topic limit, accessible names, navigation and callbacks. View opens exactly the requested preview once, topic selection uses its slug and existing page reset. No autojoin, new queries, duplicated room list or nested interactive controls. Verify responsive alignment of action rows and equal-height topic cards.
- [ ] Shared Study Café direction for /explore. Use the existing Study lamp design system, restrained warm accents and legible type. Avoid duplicate banners and decorative clutter. Keep English copy, visible focus, touch targets of at least 44px, readable contrast and no horizontal overflow at 375, 1024 and 1440. Respect reduced motion. Check axe and existing style rules.

## Decisions
Use the existing public room and topic data and existing callbacks. The current directory is paged, so never claim site-wide totals or silently reorder a page. Keep existing container geometry and use typography and small illustrations for character.

## Scope
- May edit: frontend/src/features/explore/components/RoomCard.tsx, frontend/src/features/explore/TrendingTopicsSection.tsx, frontend/src/features/explore/components/RoomOccupancy.tsx, frontend/src/features/explore/components/StudyMotif.tsx, frontend/tests/room/r2-078.test.tsx and frontend/e2e/r2-078.spec.ts.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs, backend or contracts.

## Tests
Commit test(078) red first in frontend/tests/room/r2-078.test.tsx and frontend/e2e/r2-078.spec.ts covering the criteria. Confirm failures are due to missing behaviour. Freeze tests then implement with Hydrogen, verify and commit feat(078) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3182`. Generate untracked config only: `sed 's/3100/3182/g' frontend/playwright.config.ts > frontend/playwright.078.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-078.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.078.config.ts e2e/r2-078.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3182 --strictPort`

## Playwright
Use playwright-cli session r2-078 at $E2E_ORIGIN. On /explore, use isolated fixtures. Compare empty, occupied and full rooms, long Unicode labels, live prop changes, keyboard preview, matching and trending topic selection and empty topics. Include tests/app/explore-filters.test.tsx and redesign.spec.ts. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/078/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Approved test correction
After d5e6f90, commit only the two visible topic action expectations (Find rooms and Open study rooms) and the E2E mock routing correction in the existing 078 test files. Match GET room list and nested room preview, passing unrelated requests through. Preserve exact accessible names, axe and behaviour assertions. Freeze corrected tests.

## Visual review follow-up
In a separate test commit update only the two copy expectations in the 078 tests. Show “1 person online · capacity 6” with dynamic capacity and “Full · View room details” without promising watch access. Keep the existing preview flow and all other assertions. Verify affected screens after implementation.
