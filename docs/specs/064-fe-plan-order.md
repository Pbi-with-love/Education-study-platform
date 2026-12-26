---
area: fe
depends_on: []
parallel_with: [062, 063, 065, 066]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 064 — fe-plan-order

## Goal
Let learners prioritise their session plan in the existing goal editor.

## Acceptance criteria
- [ ] Move a draft goal up or down with named keyboard and touch controls. Disable impossible moves and preserve focus on the moved item. Keep the existing three-goal limit.
- [ ] Maintain stable identity, edited text, unsaved additions and existing IDs through moves. Preserve completed goals by ID. Submit existing goal payload in visible order only on Save. Cancel leaves original untouched.
- [ ] Explain that saved session goals are shared. Handle saving, errors and retry without losing order or double submission. No new storage or privacy claims.

## Decisions
Use the existing session lifecycle and UI patterns. Keep changes incremental and backwards compatible. No schema migration or new dependency.


## Scope
- May edit: frontend/src/features/room/components/goals/, frontend/tests/room/r2-064.test.tsx and frontend/e2e/r2-064.spec.ts.
- Must not touch: sibling specs, other areas, shared config, lockfiles, existing snapshots or unrelated tests.

## Tests
Commit test(064) red first covering each criterion in frontend/tests/room/r2-064.test.tsx and frontend/e2e/r2-064.spec.ts. Record expected failures. Preserve all tests from then on. Implement, verify and commit feat(064) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3164`. Generate untracked config only: `sed 's/3100/3164/g' frontend/playwright.config.ts > frontend/playwright.064.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-064.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.064.config.ts e2e/r2-064.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3164 --strictPort`

## Playwright
Use playwright-cli session r2-064 at $E2E_ORIGIN. Open goal editor with two goals, add a third, reorder with keyboard, cancel, repeat, save and verify server-confirmed order and completion. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/064/ (evidence only, untracked). Report design decisions per skill.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
