---
area: fe
depends_on: [007]
parallel_with: [009]
reads: [docs/memory/CONVENTIONS.md]
---

# Spec 008: Study Velocity bars render their height

## Goal
On the Dashboard "Study Velocity" chart every bar renders at 0px height. Each bar's height is a `%` of its column, but the columns sit in an `items-end` flex row and have no height of their own. Fix it with the smallest CSS change, so each bar shows its `pct` height. Change no other visual, copy or behaviour.

## Acceptance criteria
- [ ] On the mocked dashboard flow (`fixtureUserMetrics`: Mon 45, Tue 90, Wed 60 min), after the animation settles, the `Tue` bar (pct 100) is taller than half the chart row's height, the `Mon` bar (pct 50) is taller than 0 and shorter than `Tue`, and a zero day (`Sun`, drawn at the 2% minimum) is taller than 0 and shorter than `Mon`.
- [ ] Each bar's height is its `pct` of the space above its day label. The day labels stay inside the chart row and line up on one baseline.
- [ ] Only `frontend/e2e/flows.spec.ts-snapshots/04-dashboard-chromium-darwin.png` changes among the baselines. Every other existing test and snapshot passes unchanged. `npm run typecheck` and `npm run build` exit 0.
- [ ] `artifacts/screenshots/008/` holds `dashboard-before.png` (taken on the `test(008)` commit) and `dashboard-after.png`.

## Decisions (Opus's call, override if wrong)
- Fix in `Dashboard.tsx` chart markup (find it by the `chartData.map` under "Study Velocity", not by line number). Each day column gets `h-full`. The `motion.div` bar goes inside a new wrapper `<div className="flex-1 min-h-0 w-full flex items-end">`, and the label stays below it. Why: the bar's `%` then resolves against a definite height that excludes the label and gap. Adding only `h-full justify-end` would let a 100% bar push its label out of the row, or shrink unevenly.
- Keep the classes, the `motion` animation, the 2% minimum and the >60 colour rule as they are. Why: the plan allows no other visual change.
- Red test is a new Playwright spec, `frontend/e2e/velocity-bars.spec.ts`, which reuses `installMockApi`/`installFakeSocketIo` read-only and reaches Dashboard the same way `flows.spec.ts` does. It finds bars with `page.locator('div.glass', { hasText: 'Study Velocity' }).locator('.bg-gradient-to-t')` (indexes 0..6 = Sun..Sat, the `DAYS` order), and checks `boundingBox().height` with `expect.poll` so the 1 s animation can finish. Why: jsdom has no layout, and this selector matches both the old and new markup, so the test is red for the right reason and needs no `data-testid`.
- The baseline is regenerated with `npx playwright test e2e/flows.spec.ts --update-snapshots=changed` in the `feat(008)` commit (Playwright 1.66). `git diff --stat` must list only `04-dashboard-chromium-darwin.png`. Why: this is the one allowed exception to "tests read-only after red", and it is the visual the fix is meant to change.

## Scope
- May edit: `frontend/src/pages/Dashboard.tsx`, `frontend/e2e/velocity-bars.spec.ts` (new, red commit only), `frontend/e2e/flows.spec.ts-snapshots/04-dashboard-chromium-darwin.png` (regenerated in `feat(008)` only), `artifacts/screenshots/008/**`
- Must not touch: `backend/**`, `docs/**`, every other file in `frontend/tests/**` and `frontend/e2e/**` (specs, helpers, other snapshots), `frontend/package*.json`, `frontend/*.config.ts`, `frontend/tsconfig.json`, `frontend/.env*`

## Tests (written test-first by the area worker)
Worker commits `test(008)` red first; tests are read-only after that commit (except the one baseline above).
- `frontend/e2e/velocity-bars.spec.ts`: mocked dashboard, the bar-height checks in Acceptance criterion 1. It is red at `test(008)` because every bar is 0px.
- Runner setup: none.

## Contract changes
- None.

## Boundaries
- Always: run the full `Commands.Test` before reporting, follow `docs/memory/CONVENTIONS.md`, and make the smallest diff that passes.
- Ask first (via `orca orchestration ask`): any dependency, any edit outside scope, a baseline other than `04-dashboard` that changes, an existing test that fails.
- Never: change copy, colours, animation or data logic (`buildWeeklyChart`); edit existing tests, helpers or other snapshots; edit tests after the `test(008)` commit; write `docs/memory` or `docs/specs`; push or merge.

## Open questions
- None. (The Explore and Profile charts were not checked for the same bug. Default: out of scope; report one in worker_done if you see it.)

## Commands
- Prereq: `cd frontend && npm install && npx playwright install chromium`
- Red check: `cd frontend && npx playwright test e2e/velocity-bars.spec.ts`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && lsof -nP -iTCP:3100 -sTCP:LISTEN; npm run test:e2e`
- Baseline: `cd frontend && npx playwright test e2e/flows.spec.ts --update-snapshots=changed && git diff --stat -- e2e/`
- Run: `cd frontend && lsof -nP -iTCP:3000 -sTCP:LISTEN; VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000`, with the real BE for login: `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start`. Use a user with study minutes on at least two days this week. If there is no such user, use the bar heights from the `velocity-bars.spec.ts` run as evidence instead.

## Playwright
With `playwright-cli` at 1440x900 on `http://127.0.0.1:3000`. Screenshots go to `artifacts/screenshots/008/`.
1. On the `test(008)` commit: log in, open Dashboard, wait 2 s -> the Study Velocity bars are flat. Save `dashboard-before.png`.
2. On the `feat(008)` commit: same steps -> the bars have different heights, the tallest reaches near the top of the chart, and the day labels sit in one row under them. Save `dashboard-after.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), with `velocity-bars.spec.ts` red at `test(008)`
- `git diff --stat` of the snapshot folder (only `04-dashboard`), and the before/after screenshot paths
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
