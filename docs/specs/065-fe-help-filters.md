---
area: fe
depends_on: []
parallel_with: [062, 063, 064, 066]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 065 — fe-help-filters

## Goal
Make the Help section of the future board usable today by separating open and resolved room questions.

## Acceptance criteria
- [ ] Preserve unsent answer drafts per question through filter changes, empty results and live resolution. Clear on successful send. Keep drafts isolated by room and user.
- [ ] Inside QuestionsPanel provide accessible All, Open and Resolved filters with live counts. Default All. Use acceptedAnswer to classify and keep existing ordering within each set. Distinguish no questions from no matches.
- [ ] Incoming updates and resolution must refresh counts and results. A focus request for a hidden question reveals and focuses it, without repeatedly resetting user selection. Preserve ask draft, votes, anonymity, answer history and lurker limits.
- [ ] Keep current Questions navigation and moderation. No new post types, fabricated content, persistence or server calls.

## Decisions
Use the existing session lifecycle and UI patterns. Keep changes incremental and backwards compatible. No schema migration or new dependency.


## Scope
- May edit: frontend/src/features/room/components/questions/, frontend/tests/room/r2-065.test.tsx, frontend/tests/room/r2-065-drafts.test.tsx and frontend/e2e/r2-065.spec.ts.
- Must not touch: sibling specs, other areas, shared config, lockfiles, existing snapshots or unrelated tests.

## Tests
Commit test(065) red first covering each criterion in frontend/tests/room/r2-065.test.tsx, frontend/tests/room/r2-065-drafts.test.tsx and frontend/e2e/r2-065.spec.ts. Record expected failures. Preserve all tests from then on. Implement, verify and commit feat(065) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3165`. Generate untracked config only: `sed 's/3100/3165/g' frontend/playwright.config.ts > frontend/playwright.065.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-065.test.tsx tests/room/r2-065-drafts.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.065.config.ts e2e/r2-065.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3165 --strictPort`

## Playwright
Use playwright-cli session r2-065 at $E2E_ORIGIN. Open Questions, switch filters by keyboard, resolve a question, verify counts and empty state, follow a link to a filtered-out question and verify focus. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/065/ (evidence only, untracked). Report design decisions per skill.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
