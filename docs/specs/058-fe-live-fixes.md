---
area: fe
depends_on: ["039", "041", "045", "046", "047", "056"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md]
---

# Spec 058 — Fixes from the live checks

## Goal
Fix the remaining group, admin, date and board issues from the last two live checks.

## Acceptance criteria
- [ ] Group reports offer Delete only for a message that can still be deleted. Update after deletion without reopening. Keep other valid actions.
- [ ] At 1440×900 the group chat composer is visible on entry without scrolling the page. At 768–1023 the chat fills the available height without the extra 64 px gap. History scrolls independently.
- [ ] NoteCard and SummaryView use English dates even in a Vietnamese browser. Share formatDateLabel from social/rules via a common module, preserving invalid-date handling and feature boundaries.
- [ ] Back, leaving the page or changing rooms during an admin entry request prevents late entry. Guard repeated activation through the entire join, including preview refresh. One request and audit entry per attempt. Allow retry after failure.
- [ ] Giving up admin access removes Admin even if refreshing /me fails. Group reports show the available group name. Both reports and action history call a post “Post”. Preserve anonymity and handle missing places.
- [ ] A lone accepted answer has no empty “Other answers” heading. Keep it when other answers exist and keep the normal empty state.
- [ ] Cover the missing 039 and 056 cases below and fix failures in those cases within scope.

## Decisions (lead)
- Use existing server state and the current route to decide what actions remain valid. Keep existing labels and layout elsewhere.

## Scope
- Also allowed for 058: frontend/src/app/session.tsx for confirmed role loss. Clear admin queries for that account even on refresh failure. Test stale reloads and account changes.
- Before the red commit, replace fixed test origins throughout frontend/e2e/**/*.ts with a shared E2E_ORIGIN setting defaulting to http://127.0.0.1:3100. Include mock CORS headers, invite URLs and secondary browser contexts. Preserve assertions.
- May edit under frontend/ only: src/features/{groups,admin,room,session-summary,board,notes,social}/, src/pages/{Group,StudyRoom}.tsx, src/app/AdminPages.tsx, shared date helper in src/lib/, tests/, e2e/ specs and helpers for these flows.
- Must not touch backend, contracts, snapshots, dependencies or tracked runner configuration.

## Tests (test first)
Commit test(058) before implementation. Freeze tests after red.
- tests/{groups,admin,room,notes,board,social,unit}/ and e2e/{group-chat,groups,admin,board}.spec.ts as applicable. Cover each criterion including delayed responses.
- 039: scroll position after loading older messages, outbox cleared on logout/removal, late group:message after “Not sent”, paging button after emptying a page.
- 056: role gained on reload, single /me, ROOM_CLOSED and USER_NOT_FOUND, 401 on Try again, mic off, axe and Tab order.

## Contract changes
None.

## Boundaries
- Always follow docs/agents/fe.md and the style guide. Neon designs and tests. Hydrogen implements in disjoint sets.
- Ask via Orca about scope, dependencies or contract conflicts.
- Never read .env files, edit frozen tests, push, merge, touch demo ports or use remote services for tests.

## Open questions
None.

## Commands
- First run `export E2E_ORIGIN=http://127.0.0.1:3158` in each shell running these checks so mocked origins match the temporary config.
- From root after npm ci, create a temporary config in the worktree once with `sed 's/3100/3158/g' frontend/playwright.config.ts > frontend/playwright.058.config.ts`. Leave it untracked and remove it after verification.
- Test: `npm run lint -w frontend && npm run typecheck -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run build -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.058.config.ts`
- Run: `VITE_API_BASE_URL=http://127.0.0.1:4999 npm run dev -w frontend -- --host 127.0.0.1 --port 3158 --strictPort`

## Playwright
Use playwright-cli and existing mocked flows on http://127.0.0.1:3158. Capture artifacts/screenshots/058/ at 1440, 1024 and 375.
1. Group chat and reports → resize through 768 and 1023, load history, delete a reported message and check remaining actions.
2. Admin → inspect group and post reports, retry, navigate Back during entry, submit twice, give up role with failed refresh. Capture already logged, loading and failed states. Check keyboard focus.
3. Notes and session summary → check English dates. Board → compare accepted-only and multiple answers.

## Evidence required in worker_done
One report with paths, test and feature SHAs, design and swarm evidence, tester and lead command counts, screenshots, uncovered cases, contract needs and issues.

## Failure semantics
Fail on a nonzero final gate or changes to frozen tests.
