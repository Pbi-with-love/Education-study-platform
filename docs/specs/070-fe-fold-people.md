---
area: fe
depends_on: []
parallel_with: [068, 069, 071, 072]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 070 — fe-fold-people

## Goal
Let learners reclaim space for video by collapsing the people sidebar independently on desktop.

## Acceptance criteria
- [ ] Provide a discoverable keyboard and touch control at desktop widths with an accessible name, aria-expanded, aria-controls and visible focus. Default expanded. Collapsing reclaims actual grid width. Keep an accessible restore control.
- [ ] Preserve unsaved goals, presence editor text and existing component state while collapsed. Hidden controls cannot take focus. An explicit Set goals action reveals the editor and focuses the intended field. No unrequested media or timer change.
- [ ] Work with right rail folded or expanded, reset on room change, preserve mobile People navigation and desktop/mobile resizing. Keep call and moderation controls reachable.

## Decisions
Keep collapse local to the current room view. Preserve mounted state. No global preference, RoomHeader or questions changes.

## Scope
- May edit: frontend/src/features/room/components/ActiveRoomView.tsx, frontend/src/features/room/components/ParticipantsSidebar.tsx, frontend/src/features/room/components/focus/PeopleToggle.tsx, frontend/tests/room/r2-070.test.tsx and frontend/e2e/r2-070.spec.ts.
- Approved test-only correction after 10f6f6a in the two scoped tests. Match Turn camera on, Manage room, Actions for Maya Chen and the intended fixture room Rejoin button. Preserve all assertions and commit separately before feature code.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs or unrelated features.

## Tests
Commit test(070) red first in frontend/tests/room/r2-070.test.tsx and frontend/e2e/r2-070.spec.ts. Record the expected failures for each criterion. Freeze tests then implement, verify and commit feat(070) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3170`. Generate untracked config only: `sed 's/3100/3170/g' frontend/playwright.config.ts > frontend/playwright.070.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-070.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.070.config.ts e2e/r2-070.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3170 --strictPort`

## Playwright
Use playwright-cli session r2-070 at $E2E_ORIGIN. Toggle with keyboard at 1440 and 1024, compare video width, restore drafts, check right rail and Set goals. Resize to 375 and use People and Video. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/070/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
