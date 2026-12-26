---
area: fe
depends_on: []
parallel_with: [062, 063, 064, 065]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 066 — fe-session-recap

## Goal
Help a learner continue unfinished personal goals after a session.

## Acceptance criteria
- [ ] In the existing session summary show personal completed versus total goals from summary.me.goals separately from room totals. Keep study and focus minutes distinct. Handle no goals, all complete, loading, banned and unavailable states.
- [ ] Offer Copy unfinished goals only when there are unfinished personal goals. On explicit action copy just their text, one per line in order. Never include participants, room totals or completed tasks. No automatic clipboard access, navigation or persistence.
- [ ] Provide accessible success after actual clipboard resolution and recoverable error with selectable text on denial or unsupported clipboard. Avoid stale feedback on session switch. Keep long text usable on mobile.

## Decisions
Use the existing session lifecycle and UI patterns. Keep changes incremental and backwards compatible. No schema migration or new dependency.


## Scope
- May edit: frontend/src/features/session-summary/, frontend/tests/room/r2-066.test.tsx and frontend/e2e/r2-066.spec.ts.
- Must not touch: sibling specs, other areas, shared config, lockfiles, existing snapshots or unrelated tests.

## Tests
Commit test(066) red first covering each criterion in frontend/tests/room/r2-066.test.tsx and frontend/e2e/r2-066.spec.ts. Record expected failures. Preserve all tests from then on. Implement, verify and commit feat(066) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3166`. Generate untracked config only: `sed 's/3100/3166/g' frontend/playwright.config.ts > frontend/playwright.066.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-066.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.066.config.ts e2e/r2-066.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3166 --strictPort`

## Playwright
Use playwright-cli session r2-066 at $E2E_ORIGIN. Open a summary with mixed goals, copy and verify exact text, simulate denial, select text manually, then check an all-complete summary. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/066/ (evidence only, untracked). Report design decisions per skill.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
