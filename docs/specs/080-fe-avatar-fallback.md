---
area: fe
depends_on: [076, 077, 078]
parallel_with: [079]
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 080 — fe-avatar-fallback

## Goal
Show a legible local fallback when the top bar avatar cannot load.

## Acceptance criteria
- [ ] Use existing avatar primitives where suitable. On load failure show initials from display name or username with a neutral fallback for blank names. No broken icon, clipped alt text, repeated requests or extra external fallback. Preserve healthy image rendering, dimensions, account actions and accessible name without duplicating nearby text.
- [ ] Reset on user or URL change. Ignore stale errors and never show previous account imagery or initials. Handle non-Latin names and long names.
- [ ] Keep desktop layout and mobile navigation unchanged. Test actual failed image requests and recovery.

## Decisions
Address live finding msg_e6dd6cd80d9f locally using the Study lamp system. Preserve existing routes and API behaviour. See ../r2-wave4-live-check/artifacts/screenshots/integrate-r2-wave4/ for evidence.

## Scope
- May edit: frontend/src/components/layout/Topbar.tsx, frontend/src/components/layout/TopbarAvatar.tsx, frontend/tests/room/r2-080.test.tsx and frontend/e2e/r2-080.spec.ts.
- Must not touch: sibling paths, existing tests, snapshots, dependencies or backend.

## Tests
Commit test(080) red first with new unit and E2E cases for these criteria. Freeze tests then implement with Hydrogen and commit feat(080) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3186`. Generate untracked config only: `sed 's/3100/3186/g' frontend/playwright.config.ts > frontend/playwright.080.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-080.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.080.config.ts e2e/r2-080.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3186 --strictPort`

## Playwright
Use playwright-cli session r2-080 at $E2E_ORIGIN. Block avatar requests, verify initials, restore with a changed URL, switch accounts and compare responsive layout. Include redesign regression. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/080/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Approved selector correction
After a27058a, change only the logout locator in frontend/e2e/r2-080.spec.ts line 172 to the Log out button inside Primary navigation. Commit separately, preserve every assertion and freeze corrected tests.

## Independent review regression
After 214df3d add frontend/tests/room/r2-080-recovery.test.tsx for both URL and account round trips. Failed A, healthy B, then recovered A must retry and display A. Ignore late errors from earlier mounts. Verify in Chromium. Commit the failing regression separately before the fix. Keep previous tests frozen.
