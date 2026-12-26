---
area: fe
depends_on: []
parallel_with: [068, 070, 071, 072]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 069 — fe-private-plan

## Goal
Give learners a private, ordered plan on Dashboard that persists independently of shared session goals.

## Acceptance criteria
- [ ] Never send an offline queued save from A with B credentials after a direct account switch. Verify zero such HTTP requests. Ignore stale versions and owner/session responses. A delayed GET cannot undo a confirmed save.
- [ ] Prevent edits during pending writes or reloads, or retain newer edits. Keep the draft and conflict warning when reload fails. Match 068 validation including Cc, Zl and Zp.
- [ ] Offer a compact My study plan entry, visibly private. Load on intentional open for authenticated users. Support adding, editing, removing, moving up/down, checking and reopening tasks, selecting one unfinished current task or none. Preserve stable IDs. Completing or removing the current item clears currentId.
- [ ] Use the 068/069 contract and existing http and TanStack Query conventions. Use account-scoped cache keys. Provide explicit Save and Cancel, disable duplicate writes, preserve drafts on errors, and never let late loads or account switches leak or overwrite data. On 409 retain draft and offer deliberate reload with clear discard warning. No background overwrite.
- [ ] Show accessible loading, retry, empty, saved and maximum states. Validate text and item limits. No local persistence, analytics payload, automatic sharing or room changes. Keep current Dashboard actions usable.

## Decisions
Use structural response types compatible with 068 until integration. No unsafe casts. Use an on-demand editor so existing dashboard loads do not require new API mocks.

## Scope
- May edit: frontend/src/pages/Dashboard.tsx, frontend/src/features/study-plan/, frontend/src/services/studyPlanService.ts, frontend/tests/room/r2-069.test.tsx and frontend/e2e/r2-069.spec.ts.
- Approved test-only correction after 37c3a06 in frontend/e2e/r2-069.spec.ts. Keep refresh signed out until account B signs in and wait for login completion before navigation. Preserve logout, login and all isolation assertions. Commit separately and freeze the corrected baseline.
- Approved after 7386fd7 for review regressions only, add frontend/tests/room/r2-069-races.test.tsx and frontend/e2e/r2-069-races.spec.ts. Freeze original tests and run both new files alongside the originals.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs or unrelated features.

## Tests
Commit test(069) red first in frontend/tests/room/r2-069.test.tsx and frontend/e2e/r2-069.spec.ts. Record the expected failures for each criterion. Freeze tests then implement, verify and commit feat(069) separately.

## Contract changes
Use R2 068/069 in CONTRACTS.md. Live integration follows both merges.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3169`. Generate untracked config only: `sed 's/3100/3169/g' frontend/playwright.config.ts > frontend/playwright.069.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-069.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.069.config.ts e2e/r2-069.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3169 --strictPort`

## Playwright
Use playwright-cli session r2-069 at $E2E_ORIGIN. Open Dashboard, build a plan, reorder, choose current, save and reload. Complete current, cancel edits, simulate a version conflict and account switch. Verify keyboard and narrow display. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/069/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Follow-up to review msg_0c0f3a373e54
After a conflict, keep the draft and warning when reload returns an older or equal version or a cached fallback. Only a successful fresh response newer than the rejected draft can replace it. Add frontend/tests/room/r2-069-stale-reload.test.tsx in a separate failing test commit on 9811858. Cover both stale cases and subsequent successful recovery. Keep existing tests frozen and run all 069 suites.
