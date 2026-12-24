---
area: fe
depends_on: [031c]
parallel_with: [018, 018b, 019, 019b, 023, 024, 025, 026, 026b, 032, 033, 034, 035, 036]
reads: [docs/memory/CONVENTIONS.md, frontend/docs/style-guide.md]
---

# Spec 031d: Pointer cursor, and hover and press states you can feel

## Goal
Everything you can click shows the pointer and answers visibly to hover and press. The user likes the colours of the redesign, but found no pointer cursor and called the hover stiff.

**Merge before 022 starts:** 022 moves `features/study-room/`. The look at rest does not change.

## Words used here
- **Control:** an enabled button, link, tab, menu item, option, select trigger, or a label that wraps a checkbox or radio.
- **Movement:** any change of `transform`, `translate`, `scale` or `rotate`.

## What is wrong today (commit 498a22c)
| Where | Today |
|---|---|
| All buttons | `cursor: default` (Tailwind v4). Only the logo and "Lurk" set the pointer; menu items and options set `cursor-default` themselves |
| Disabled `Button`, tab, menu item, option, `Sheet` close | `pointer-events: none`, so the `not-allowed` cursor never shows and the pointer reaches whatever lies behind |
| `secondary` button, select options, menu items | The fill changes by about 5 Delta E: hardly visible. `default` changes by about 7 |
| `secondary` and `ghost` press | `secondary` looks the same as on hover; nothing moves on any button |
| Phone bar (`Sidebar`), current nav item, active tab, pressed toggles, logo | No hover change |
| Room rows on Explore | The whole row lights up, but only "Join Room" can be clicked |

## Acceptance criteria

**Cursor**
- [ ] One rule in the base layer of `index.css` gives controls `pointer`: `button`, `a[href]`, `summary`, `select`, inputs of type `button`, `submit`, `reset`, `checkbox`, `radio` and `file`, a `label` that wraps a checkbox or radio, and the roles `button`, `tab`, `menuitem`, `option`, `switch`, `checkbox`, `radio`.
- [ ] The same place gives `not-allowed` to those that are `:disabled`, `[data-disabled]` or `[aria-disabled="true"]`, and to a label around a disabled checkbox or radio.
- [ ] Text fields keep `text`; plain text, badges and cards keep their cursor. No `cursor-pointer` or `cursor-default` class is left on a control in `src/`.
- [ ] `pointer-events-none` is gone from the disabled state of buttons, tabs, menu items, options and dialog or sheet close buttons. They still do nothing on click, tap, Enter or Space, and show no hover or press change.

**Hover** (only under `(hover: hover)`)
- [ ] Every control changes its background, border or text colour by at least **10 Delta E (CIE76)**, the selected ones too. Text fields and select triggers change their border by the same amount.
- [ ] Two exceptions: the logo tile is a gradient, so it changes its opacity (to 0.85 or less, press lower than hover); a checkbox reacts through its label.
- [ ] Selected and hovered stay distinguishable: hovering a neighbour never makes it look like the current item, active tab or pressed toggle.
- [ ] An arrow or chevron that points where the button leads may move at most 2 px that way. Other icons stay still.
- [ ] What cannot be clicked does not react. The row hover in `ActiveRoomsSection.tsx` goes.

**Press** (mouse and touch)
- [ ] Every button, tab and nav item differs from its hover state in colour and moves a little: 1 px down, or a scale of 0.96 to 0.98. **No edge moves more than 2 px**, so a wide button does not slip away from the pointer.

**For all states**
- [ ] Only colour, background, border colour, transform and opacity change, in 120 to 200 ms, with one duration and one easing token in `index.css`. No layout shift, blur, glow, shadow or new gradient.
- [ ] With `prefers-reduced-motion: reduce` nothing moves; the colour change stays.
- [ ] The focus ring is as today, also on a hovered or pressed control. The contrast rules of the style guide hold in every state.
- [ ] `frontend/docs/style-guide.md` has a section "Interaction" of at most 20 lines, and its "Motion" line and the `Card` row agree with it.
- [ ] Behaviour, texts, accessible names, sizes and all screenshot baselines are unchanged.

## Decisions (Opus's call, override if wrong)
- **The shared place comes first.** Cursor and press go in the base layer, hover in `components/ui`. The room's own `<button>`s get class changes only; turning them into `Button` is not part of this.
- **10 Delta E as the limit.** "Clearly visible" needs a number; today's weak states are at 5 to 7, the good ones (input border, ghost text) near 20.
- **Selected controls react too.** They can still be clicked, and one that stays dead feels stiff.
- **The resting colours stay.** Only the hover and active mixes in `index.css` may change, or new tokens for them be added.
- **A label that only points to a checkbox (`for`) gets no rule.** CSS cannot see that link and the app has none. The style guide says: wrap the checkbox.

## Traps
- Tailwind v4 writes `scale-*` and `translate-*` to the CSS properties `scale` and `translate`, not to `transform`. `transition-colors` does not animate them. Tests must read all four movement properties.
- "Clear search" is centred with `-translate-y-1/2`, and menus are placed with a transform. A press rule that overwrites `translate` makes them jump.
- `transition-all` is forbidden by `style-rules.test.ts`; name the properties.
- Tailwind's `hover:` is already limited to `(hover: hover)`; hand-written CSS is not. Movement needs `motion-safe:` or the media query, because the present reduced-motion rule only stops transitions.
- Base-layer rules lose to any utility class, so an old `cursor-default` wins until it is removed.
- After a click the mouse still lies on the page. If a baseline differs, look at this first.

## Scope
- May edit: `frontend/src/index.css`, `frontend/src/components/ui/**`, `frontend/src/components/layout/{Sidebar,Topbar}.tsx`, `frontend/docs/style-guide.md`, `frontend/e2e/interaction.spec.ts` (new), `artifacts/screenshots/031d/**`
- Classes only: `frontend/src/features/**/*.tsx`, `frontend/src/pages/*.tsx`
- Must not touch: hooks, handlers, texts and markup structure, `frontend/src/{app,lib,services,types}/**`, existing tests and baselines, any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(031d)` red first; tests are read-only after that commit.
- `frontend/e2e/interaction.spec.ts`, with the mock API and fake socket of `e2e/helpers/`. Screens: landing, login, register, 404, explore, dashboard, profile, edit dialog, lobby, join, active room as host (each pane at 375), Pomodoro menu, quiz; at 1440 and 375.
  1. **Cursor:** collect every visible control, disabled one and text field, and compare the computed cursor. While a dialog or menu is open, look only inside it. Fail if a screen yields no control. A checkbox label is found through `label.control`.
  2. **Hover:** for each control, move the mouse away, read the styles, hover, wait, read again: at least 10 Delta E on background, border or text. Blend transparent colours with what is behind them. The boxes of the control's siblings and parent stay equal.
  3. **Press:** `mouse.down()`, read, then move the mouse off **before** `mouse.up()`, so that nothing is clicked. Colour differs from hover, movement is present, and no edge moves more than 2 px.
  4. **Not clickable:** cards, Explore room rows, lobby rows and people rows have the same computed styles with the mouse on their text.
  5. **Reduced motion:** hover and press leave the four movement properties as at rest, and the colour still changes.
  6. **Touch** (`hasTouch`, `isMobile`): after a tap on a nav item, a tab and a toggle no hover style remains.
  7. **Disabled:** a busy "Join room" and a disabled "Submit & Leave" in the quiz show `not-allowed`, do not change on hover, and a real mouse click at their centre sends no request and changes nothing.
  8. **axe** `color-contrast` for each `Button` variant, nav item, tab, menu item and room toggle while hovered and while pressed; focus ring visible on a hovered button.
- `Select` is on no page: check its class strings in the report by hand, and add no demo page.
- Waiting: `waitForFiniteAnimations` from `e2e/helpers/animations.ts` or `expect.poll`. No fixed sleeps.
- The pictures come from a test in the same file that is skipped without `SHOTS_DIR`.
- All existing tests and baselines stay as they are and pass. Runner setup: none.

**Steps for the lead:** (1) list every kind of control with its cursor, hover, press and disabled state today; (2) red tests; (3) choose the values within the limits above, using `ui-ux-pro-max` and `taste-skill` only for these states; (4) one implementer; (5) hover and press through the real pages and judge: calm, but alive.

## Contract changes
- None.

## Boundaries
- Always: fix it in the shared place before a page; run the tests before reporting; smallest diff that meets the criteria
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, a changed baseline (say which and why), an existing test that looks wrong
- Never: page transitions, skeletons, sounds or a new look; change behaviour; edit tests after the red commit; use `--update-snapshots`; write docs/memory or docs/specs; commit secrets; push or merge

## Open questions
- "Settings" in the sidebar and the bell in the top bar are enabled but do nothing, and the pointer now promises more. Default: treat them like any button; 040 gives the bell its function, "Settings" has no spec yet.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Port check: `lsof -nP -iTCP:3100 -sTCP:LISTEN`. The user's demo may listen on `[::1]:3100`; leave it alone. Playwright uses `127.0.0.1:3100`; if it cannot bind, ask.
- Red check: `cd frontend && npx playwright test e2e/interaction.spec.ts`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && npm run test:e2e`
- Pictures: `cd frontend && SHOTS_DIR=../artifacts/screenshots/031d npx playwright test e2e/interaction.spec.ts`
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort` (check the port with `lsof` first)

## Playwright
Pictures for the user in `artifacts/screenshots/031d/`, cropped to the control with 16 px around it, named `<control>-{rest,hover,press}.png`. The cursor is not visible in a picture; test 1 proves it.
1. /login, /explore, /rooms and an active room -> each `Button` variant: `button-default`, `button-soft`, `button-secondary`, `button-ghost`, `button-destructive`
2. /explore -> sidebar item that is not current: `sidebar-item`
3. /login -> the inactive tab: `tab`
4. /explore -> a room row with the mouse on "Join Room": `room-row`; the row itself stays still

## Evidence required in worker_done (one consolidated report)
- Files changed, test-commit and feat-commit SHAs
- The table of step 1 with a column "after"
- The chosen duration, easing, hover and press values
- Test output re-run by the lead (command, pass and fail counts), per-subtask evidence
- The 24 pictures; confirmation that no baseline changed
- Open issues, assumptions

## Failure semantics
Non-zero test exit, a test or baseline changed after the red commit, or a missing table = Task failed (not a deliverable).
