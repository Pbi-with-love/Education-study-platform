---
area: fe
depends_on: []
parallel_with: [068, 069, 070, 072]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 071 — fe-question-search

## Goal
Find help by searching the current room’s loaded questions and accepted answers.

## Acceptance criteria
- [ ] Provide a labelled search and clear action inside QuestionsPanel. Match trimmed case-insensitive literal substrings of question body or visible accepted answer text, including Unicode. Never search identity, hidden data, unsent drafts or unrelated messages. No server calls or persistence.
- [ ] Compose search with All, Open and Resolved. Show live counts for the matching set and distinguish no match from no questions. Preserve sort order and all existing empty states when query is empty.
- [ ] Preserve ask and per-question answer drafts on filtering. A new chat focus request reveals the target even if hidden by search and filter, focuses it once and allows subsequent typing. Reset search on room or account changes. Preserve anonymity, moderation and viewer limits.

## Decisions
Search only loaded room content, never imply full server search. Keep controls compact in the existing narrow panel.

## Scope
- May edit: frontend/src/features/room/components/questions/QuestionsPanel.tsx, frontend/src/features/room/components/questions/QuestionSearch.tsx, frontend/src/features/room/state/questions.ts, frontend/tests/room/r2-071.test.tsx and frontend/e2e/r2-071.spec.ts.
- Approved fix-only regression file frontend/tests/room/r2-071-unicode.test.tsx after fa94027. Freeze original tests. Check Greek ΚΟΣ in ΚΟΣΜΟΣ, sigma variants in questions and accepted answers, focus reveal and literal special characters. Include regression in focused checks.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs or unrelated features.

## Tests
Commit test(071) red first in frontend/tests/room/r2-071.test.tsx and frontend/e2e/r2-071.spec.ts. Record the expected failures for each criterion. Freeze tests then implement, verify and commit feat(071) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3171`. Generate untracked config only: `sed 's/3100/3171/g' frontend/playwright.config.ts > frontend/playwright.071.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-071.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.071.config.ts e2e/r2-071.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3171 --strictPort`

## Playwright
Use playwright-cli session r2-071 at $E2E_ORIGIN. Search by question and accepted answer, combine with filters, clear an empty result, follow a hidden chat target, recover a draft and exercise a live update. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/071/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
