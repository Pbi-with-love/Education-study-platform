---
area: fe
depends_on: [005]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md, docs/specs/002-fe-typescript-refactor.md, docs/specs/005-fe-remove-ai-and-questions.md]
---

# Spec 003: Frontend UI audit and a11y/consistency fixes

## Goal
This spec runs after spec 005 is merged, so the AI tabs and panels and the questions panel are already gone. Audit every screen that remains (Landing, Login, Explore, Dashboard, Profile, StudyRoom, Sidebar, Topbar) against `ui-ux-pro-max:design` and `ui-ux-pro-max:ui-ux-pro-max`, record the results in `frontend/docs/ui-audit.md`, and fix every high and medium issue. Do not audit or restore removed UI. The fixes stay in today's visual language (dark theme, glass, Tailwind 4, `motion`, `lucide-react`). Nothing new is added: no features, pages, flows, API calls or data.

## Acceptance criteria
- [ ] `frontend/docs/ui-audit.md` holds one table with the columns `Screen | Issue | Severity | Rule (skill + rule name) | Fix or "keep"`. It covers all 8 screens, plus the StudyRoom states that remain after 005: lobby, in-room (video and chat columns, mobile People / Video / Chat nav), quiz modal and achievement toast. Severity:
  - **high**: a WCAG 2.1 A/AA failure, or a screen broken at 375px wide.
  - **medium**: a missing interaction state (focus, hover, disabled, loading), design-token drift, or a spacing/typography inconsistency.
  - **low**: polish.

  Every high and medium row says what was fixed. Every low row says "keep" or "deferred".
- [ ] Commit `test(003)` adds `frontend/e2e/a11y.spec.ts`, which reuses the 002 helpers `e2e/helpers/{mock-api,fake-socket-io}.ts` read-only. For each screen state in the list above it checks:
  1. **axe**: `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()` gives `violations` equal to `[]`. This runs at 1440x900 and at 375x812.
  2. **visible focus**: Tab through every focusable element. Each `document.activeElement` must show a focus indicator, meaning its computed `outline-style` is not `none` or its `box-shadow` is not `none`. No element may be skipped, so a clickable `div`/`span` fails the check.
  3. **no horizontal overflow at 375x812**: `document.documentElement.scrollWidth <= window.innerWidth`.
  4. **reduced motion**: with `page.emulateMedia({ reducedMotion: 'reduce' })`, no element on Landing has a running CSS animation (`getAnimations()` is empty, or every animation it returns is finished or paused).
  5. **dialogs**: the quiz modal has `role="dialog"`, `aria-modal="true"` and an accessible name, and focus moves inside it when it opens.
- [ ] At the `test(003)` commit, `npm run test:e2e -- a11y.spec.ts` fails, with at least the axe checks red (the run output goes in `worker_done`). Any check that is already green there is listed in `worker_done` as a guard.
- [ ] After `feat(003)`, the following all exit 0: `npm test`, `npm run typecheck`, `npm run build`, `npm run test:e2e` (the 002 flows and `a11y.spec.ts`).
- [ ] Test immutability, where `<base>` is the commit the worker starts from (005 merged):
  - `git diff --name-only <base>..HEAD -- frontend/tests frontend/e2e frontend/vitest.config.ts frontend/playwright.config.ts` lists only `frontend/e2e/a11y.spec.ts` and `frontend/e2e/flows.spec.ts-snapshots/*.png`.
  - `git diff --stat <test-sha>..HEAD -- frontend/e2e/a11y.spec.ts` is empty.
- [ ] Every baseline image that changed was regenerated in `feat(003)` with `npx playwright test flows.spec.ts --update-snapshots`. For each one, `artifacts/screenshots/003/before/<name>.png` holds the old post-005 image (`git show <base>:<path>`) and `artifacts/screenshots/003/after/<name>.png` holds the new one. The `worker_done` report lists every regenerated baseline.
- [ ] Design tokens: semantic colour tokens go into `@theme` in `src/index.css`:
  - text: `--color-fg`, `--color-fg-muted`, `--color-fg-subtle`;
  - surface: `--color-surface` (the `#0A0A0A` body);
  - one accent for focus: `--color-focus`.

  Every text colour the fixes touch uses these tokens, and no `text-white/25..45` is left on readable text. Shared primitives (for example `IconButton`, `Field`) go under `src/components/ui/` only when the same markup repeats 3 or more times.
- [ ] Clear a11y copy fixes only:
  - The `index.html` `<title>` becomes `Nexus Learning` (confirmed by the user).
  - `metadata.json` `description` drops the AI wording and becomes `A high-performance collaborative study platform with shared insights and collective growth.` (the same wording as the 005 Landing copy).
  - Icon-only controls get an `aria-label`.
  - Inputs that only have a placeholder get a label (visible, or `sr-only`).
  - Elements that already show visible text keep their accessible name unchanged, so the 002 role/name queries keep passing.
- [ ] The unused Material Symbols stylesheet link is removed from `index.html` (grep shows no use).

## Decisions (Opus's call, override if wrong)
- The a11y tests live in Playwright only and run against the real app with the mocked API. Axe needs real layout and computed colour, which jsdom cannot give, and the 002 mock helpers already drive every screen. No Vitest a11y tests are needed.
- The red commit holds a11y checks, not new screenshot baselines. This spec changes the look, so a baseline written first would only record the old look.
- The axe run uses the wcag2a/aa and wcag21a/aa tags and allows no `disableRules`. An `.exclude()` is allowed only for live `<video>` tiles, and each one needs a row in the audit that gives the reason. With no exceptions allowed, "fixed" is easy to check.
- The text contrast floor is 4.5:1, measured by axe. In practice that means `text-white/55` or lighter on glass surfaces. Grep shows 66 uses of `text-white/40` and about 50 uses of `/25`–`/35`, and `white/40` on `#0A0A0A` is about 3.8:1, which fails AA. Purely decorative text and disabled controls are exempt, as WCAG allows.
- Visible focus comes from one global `:focus-visible { outline: 2px solid var(--color-focus); outline-offset: 2px }` rule in `index.css`, and every `outline-none` that hides it is removed. One rule fixes all screens, so per-component rings are not needed.
- Clickable `div`s and `span`s, such as the Sidebar logo, become `<button type="button">` with the same classes and handler. This is the native fix and needs no `tabIndex` or `onKeyDown` work.
- Reduced motion uses `<MotionConfig reducedMotion="user">` in `App` and a `@media (prefers-reduced-motion: reduce)` block that turns off `.animate-float` and `.animate-marquee`. Both are platform features, so no hook is needed.
- Dialogs get `role`, `aria-modal`, `aria-labelledby` and initial focus. Their close and Escape behaviour stays as it is, because Escape skipping the quiz would be a new flow.
- 44px touch targets are not enforced by a test, because the axe `target-size` rule is WCAG 2.2. They are fixed where it is cheap and otherwise logged as medium in the audit.
- Suggested split for the Neon lead: Worker 1 goes first and takes `index.css` tokens, the focus and motion rules, `index.html`, `App`, `components/layout/**` and `components/ui/**`. Then two workers run in parallel on disjoint files: Worker 2 takes `features/study-room/**` and `pages/StudyRoom.tsx`, and Worker 3 takes the other pages and `features/{landing,explore,profile}/**`.

## Scope
- May edit:
  - `frontend/src/**`, `frontend/index.html`, `frontend/metadata.json`
  - `frontend/e2e/a11y.spec.ts` (new, red commit only)
  - `frontend/e2e/flows.spec.ts-snapshots/*.png` (regenerated in `feat(003)` only)
  - `frontend/docs/ui-audit.md`
  - `frontend/package.json` and `frontend/package-lock.json` (`@axe-core/playwright` only)
  - `artifacts/screenshots/003/**`
- Must not touch:
  - `backend/**`, `docs/**`
  - `frontend/tests/**` (this includes the 005 tests in `tests/removal/`), `frontend/e2e/flows.spec.ts`, `frontend/e2e/helpers/**`
  - `frontend/vitest.config.ts`, `frontend/playwright.config.ts`, `frontend/tsconfig.json`, `frontend/vite.config.ts`
  - `frontend/.env*`

## Tests (written test-first by the area worker)
The worker commits `test(003)` first, and it fails (red) on the current UI. The tests are read-only after that commit.
- `frontend/e2e/a11y.spec.ts`: the axe, visible focus, 375px overflow, reduced motion and dialog checks from the acceptance criteria, for Landing, Login, Explore, Dashboard, Profile, StudyRoom lobby, StudyRoom in-room (Sidebar and Topbar are covered inside these) and the quiz modal.
- Unchanged and still green: all 002 and 005 tests in `frontend/tests/**` and `frontend/e2e/flows.spec.ts`. Only the flow snapshot PNGs may be regenerated.
- Runner setup: dev dependency `@axe-core/playwright` (pre-approved).

## Contract changes
- None.

## Boundaries
- Always:
  - Run the full `Commands.Test` before reporting.
  - Load both `ui-ux-pro-max` skills for the audit.
  - Keep visible copy, API calls, socket events and page flow identical.
  - Follow `docs/memory/CONVENTIONS.md`.
  - Keep the diff as small as possible.
- Ask first (via `orca orchestration ask`):
  - any dependency other than `@axe-core/playwright`;
  - any edit outside scope;
  - an axe violation that cannot be fixed without changing copy or flow;
  - a 002 or 005 test that fails because of a fix.
- Never:
  - add features, pages, routes, API calls, data, or a router or state library;
  - change 002 or 005 test code or helpers;
  - bring back any AI or questions UI or copy removed by 005 (`grep -rnwE "AI|NexusAI|Gemini" frontend/src` must still print nothing);
  - edit `a11y.spec.ts` after the red commit;
  - regenerate baselines outside `feat(003)`;
  - write `docs/memory` or `docs/specs`;
  - push or merge.

## Open questions
- Raising muted text to `white/55` or lighter makes the UI visibly brighter. Default: accept this as the a11y fix, since the user can review it in the before/after images.
- The screenshot baselines are darwin-only, as in 002. Default: there is no CI, so no Linux baselines.

## Commands
- Prereq (once): `cd frontend && npm install && npm i -D @axe-core/playwright && npx playwright install chromium`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && lsof -nP -iTCP:3100 -sTCP:LISTEN; npm run test:e2e`
- Run: `cd frontend && lsof -nP -iTCP:3000 -sTCP:LISTEN; npx vite --host 127.0.0.1 --port 3000` (with the BE from 001/004 on `127.0.0.1:4000` and `VITE_API_BASE_URL=http://127.0.0.1:4000`)

## Playwright
The automated checks are in `frontend/e2e/a11y.spec.ts` and `flows.spec.ts`. With `playwright-cli` against `http://127.0.0.1:3000`, using the real BE if it is merged (otherwise report `pending: BE not merged`), screenshot each step to `artifacts/screenshots/003/manual/`, at 1440x900 and 375x812:
1. `/` -> Tab from the top -> a focus ring shows on every control, and the Login button is reachable by keyboard.
2. Login with the keyboard only (Tab, type, Enter) -> Explore loads.
3. Sidebar (desktop) and the bottom bar (375px): Tab to each item -> it has a visible focus ring and an accessible name; then go to Dashboard and Profile -> no horizontal scroll.
4. Study room -> join or create -> Tab into the chat input -> send a message with Enter -> leave -> the quiz dialog opens with focus inside it.

## Evidence required in worker_done (one consolidated report)
- Files changed, test-commit SHA, feat-commit SHA.
- Red run output of `a11y.spec.ts` at the test commit, and the list of checks that were already green (guards).
- `Commands.Test` re-run by the lead: the command and the pass/fail counts for vitest and playwright.
- The `git diff --name-only` immutability check output.
- The list of regenerated baselines with their `before/` and `after/` paths, plus the `manual/` screenshot paths.
- The path to `frontend/docs/ui-audit.md`, with its count of high, medium and low rows and the number fixed.
- Open issues and assumptions.

## Failure semantics
The task failed (not a deliverable) if any of these happens:
- a test exits non-zero;
- `a11y.spec.ts`, or any 002 or 005 test file or helper, changed after the red commit;
- a baseline image was regenerated without a before/after pair.
