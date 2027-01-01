---
area: fe
depends_on: [065, 071]
parallel_with: [073, 074]
reads: [docs/memory/R2-STUDY-SPACE.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 075 — fe-question-bookmarks

## Goal
Let learners return to selected questions during the current room session.

## Acceptance criteria
- [ ] Toggle a private bookmark on a loaded question. Give it a distinct accessible name and pressed state. Provide a bookmarked-only toggle with count, a clear way back and a useful empty state. Explain the session lifetime. Keep voting and accepting answers distinct.
- [ ] Combine with search and All/Open/Resolved, preserving sort, live status changes, ask drafts and answer drafts. Unmarking the final visible item leaves focus in a sensible place. A chat focus request reveals even an unmarked target and focuses once.
- [ ] Use local in-memory IDs only. Preserve across normal tab changes while mounted. Prune removed questions and reset on room or account change even with reused IDs. No network writes, persistence, author disclosure, vote changes or new permissions. Verify anonymous and read-only viewer behaviour.
- [ ] Keep touch targets accessible, focus visible, keyboard order predictable and all actions reachable without horizontal overflow at 375, 1024 and 1440. Use the existing design system.

## Decisions
Start with personal bookmarks on the existing Help surface. No new board schema or public reactions. A viewer may filter and mark locally without sending commands.

## Scope
- May edit: frontend/src/features/room/components/questions/QuestionsPanel.tsx, frontend/src/features/room/components/questions/QuestionCard.tsx, frontend/src/features/room/components/questions/QuestionBookmark.tsx, frontend/src/features/room/state/questionBookmarks.ts, frontend/tests/room/r2-075.test.tsx and frontend/e2e/r2-075.spec.ts.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs, backend or contracts.

## Tests
Commit test(075) red first in frontend/tests/room/r2-075.test.tsx and frontend/e2e/r2-075.spec.ts covering the criteria. Record the expected failures. Freeze tests then implement with Hydrogen, verify and commit feat(075) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3175`. Generate untracked config only: `sed 's/3100/3175/g' frontend/playwright.config.ts > frontend/playwright.075.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-075.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.075.config.ts e2e/r2-075.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3175 --strictPort`

## Playwright
Use playwright-cli session r2-075 at $E2E_ORIGIN. Mark two questions, filter, search, remove a mark, follow a chat link, recover drafts and switch rooms. Exercise mobile Questions and viewer restrictions. Include 071 E2E in regression checks. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/075/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Approved navigation correction
After 1afd063 add only the Back to rooms click on Session Summary after Leave before rejoining in frontend/e2e/r2-075.spec.ts. Commit separately and preserve all assertions, including zero bookmarks on rejoin.

## Accessible bookmark controls
After a9b3a1a, adjust only bookmark queries in the two 075 tests in a separate commit. Scope to the intended card and check the accessible description where the original matcher checked question text. Keep legacy Vote tests and all behavior assertions. Use distinct action names with aria-pressed and associate the question text via aria-describedby.

## Reconnect regression
After 30f9830 add only frontend/e2e/r2-075-reconnect.spec.ts in a separate red commit. At 375px exercise ActiveRoomView through socket drop and restore. Keep bookmarks on same-session reconnect. With a new session and reused question IDs require zero count, inactive filter and unpressed bookmark. Freeze prior tests. Extend edit scope to frontend/src/features/room/components/ActiveRoomView.tsx only to pass room.id and sessionId to QuestionsPanel. Scope bookmarks and their filter to room, session and user without remounting the panel. Preserve draft and search behaviour.
