---
area: fe
depends_on: [013, 020]
parallel_with: [014, 015, 016, 017, 018, 019]
reads: [docs/memory/CONVENTIONS.md, frontend/docs/ui-audit.md]
---

# Spec 021: shadcn/ui components, same look

## Goal
Replace the hand-written dialogs, menu, tabs, tooltip and toast with shadcn/ui components, so they work by keyboard and screen reader (NFR-12). Layout and colours stay as they are.

## Acceptance criteria

### Theme
- [ ] `src/index.css` maps shadcn's variables to today's values (table under Decisions). The five existing `--color-*` tokens, `.glass`, `.glass-dark`, Tailwind's `--radius-*` scale and the default border colour keep their values.
- [ ] The app looks the same whether the OS is in light or dark mode: no `dark:` class in `src/`.
- [ ] Every focusable part of the new components shows the global 2px `--color-focus` outline on keyboard focus.
- [ ] With `prefers-reduced-motion: reduce`, opening and closing a dialog, sheet, menu, select or tooltip runs no animation.

### Dialogs: `EditProfileModal`, `QuizModal`
- [ ] Built on `ui/dialog`: `role="dialog"`, `aria-modal="true"`, named by its title. Focus moves inside on open, and Tab and Shift+Tab stay inside.
- [ ] Escape closes. Focus returns to the button that opened it ("Edit Neural Profile" or "Leave"). A click on the backdrop does nothing, as today.
- [ ] The page behind does not scroll while a dialog is open, and scrolls again after it closes. A dialog taller than the screen scrolls itself, with no horizontal overflow at 375 px.
- [ ] Edit profile: Escape does the same as Cancel, and does nothing while saving.
- [ ] Quiz: Escape cancels leaving. The user stays in the room, with no `room:leave` and no leave request. After "Submit & Leave", Escape does nothing and the leave goes on. Skip and Submit work as today.
- [ ] If the user leaves the room page (browser Back) with the quiz open, it is not shown over the other page. It is there again on return.

### Pomodoro menu
- [ ] Built on `ui/dropdown-menu`: the trigger has `aria-haspopup="menu"` and `aria-expanded`; presets are `menuitem`s, at least 44 px high.
- [ ] Enter, Space or Arrow Down opens it. Arrow keys move between presets, Enter picks one and emits the same `pomodoro:start` as today.
- [ ] Escape or a click outside closes it. After Escape, focus is back on the trigger. It is not shown over another page after browser Back.

### Login / Register switch
- [ ] Built on `ui/tabs`: `tablist`, two `tab`s with `aria-selected`, one `tabpanel` holding the heading and form. Left and Right arrows switch the mode and keep focus on the tab. The path change, return target and typed values behave as in spec 020.

### Sidebar labels
- [ ] Built on `ui/tooltip`: the label shows on hover and on keyboard focus; Escape hides it. The four buttons keep their accessible names, visible-label look and position.

### Achievement toast
- [ ] Shown through `ui/sonner`: same card, top right, 6 seconds, announced politely, readable at 375 px without horizontal overflow. It can be focused, with the visible outline. Two unlocks in a row are both shown.

### Buttons and fields
- [ ] `ui/button`, `ui/input`, `ui/textarea`, `ui/label` and `ui/badge` replace the copied class strings in the files listed under Decisions. Names, `type`, `disabled`, `title` and size on screen do not change.
- [ ] Buttons that show a choice by colour only also say it: `aria-pressed` on the host's phase buttons, my-status buttons, chat context buttons and quiz answers.

### Nothing else moves
- [ ] All Vitest and Playwright tests pass, including `e2e/a11y.spec.ts` unchanged. Only the test edits listed under Tests are made.
- [ ] None of the ten images in `e2e/flows.spec.ts-snapshots/` changes.
- [ ] `npm run typecheck` and `npm run build` exit 0. No lockfile or `package.json` change.
- [ ] Replaced code is gone: the hand-written overlays, focus effects, `achievementToast` state with its timer and props, and the sidebar's `group-hover` label.

## Decisions (Opus's call, override if wrong)

### Components
| File in `src/components/ui/` | Used by |
|---|---|
| `button`, `input`, `textarea`, `label`, `badge` | see "Where" below |
| `dialog` | EditProfileModal, QuizModal |
| `dropdown-menu` | Pomodoro menu |
| `tabs` | Login |
| `tooltip` | Sidebar |
| `sonner` | achievement toast, one `<Toaster>` at the app root |
| `select` | **not used yet**: filters in 026, room type and roles in 027 |
| `sheet` | **not used yet**: room preview in 026 |

- `select` and `sheet` are the only unused files allowed. In every file, keep only the parts and variants that are used; for these two, keep the basic parts.
- **Copy the source by hand** from `https://ui.shadcn.com/r/styles/new-york-v4/<name>.json`. Do not run the shadcn CLI: it installs packages. No `components.json` and no `@/` alias; use relative imports.
- **`cn` goes in `src/lib/utils.ts`** as `twMerge(clsx(inputs))`. Upstream now imports a package called `cn`; we do not have it, so change that import.
- **Strip these from the copied classes**, because they change today's look or break accessibility:
  - all `dark:` classes (Tailwind ties them to the OS setting here);
  - `outline-none`, `outline-hidden` and `focus-visible:ring-*` (they hide the global outline);
  - the rule that resizes icons to `size-4`;
  - `next-themes` in `sonner`: pass `theme="dark"`.
- **Do not copy shadcn's `--radius-*` theme lines or its `@layer base` block.** The first would resize every `rounded-*` in the app, the second would recolour borders.

### Variables
In `:root`, exposed through `@theme inline`. Only define those the kept classes use.

| Variable | Value |
|---|---|
| `--background`, `--popover`, `--card` | `var(--color-surface)` |
| `--foreground` and the `-foreground` of popover, card, secondary, accent | `var(--color-fg)` |
| `--primary` / `--primary-foreground` | `#B5B5FF` / `#000000` |
| `--secondary`, `--muted`, `--input` (background) | `rgba(255,255,255,0.05)` |
| `--muted-foreground` | `var(--color-fg-muted)` |
| `--accent`, `--border` | `rgba(255,255,255,0.10)` |
| `--destructive` | Tailwind `red-500` |
| `--ring` | `var(--color-focus)` |

### Behaviour
- **Put `DialogContent` inside `DialogOverlay`**, not beside it. Today's card sits inside the blurred backdrop, so this keeps the pixels, and a tall dialog can scroll in the overlay.
- **Radix gaps to fill once, in `ui/dialog.tsx`:** it does not set `aria-modal`, which the a11y suite checks. With no `DialogTrigger` it also does not return focus: remember `document.activeElement` in `onOpenAutoFocus` and focus it in `onCloseAutoFocus`. Pass `aria-describedby={undefined}` where there is no description.
- No corner X button: today's dialogs have none, and Cancel, Skip and Escape cover it.
- **Escape on the quiz means "stay"**, because it must never drop someone out of a room by accident.
- **Portals escape the `hidden` wrapper around StudyRoom**, so the quiz and the Pomodoro menu are open only while `isActive`.
- **The menu uses `modal={false}`**: a small menu should not lock the page or hide the room from screen readers. Keep `showPomodoroMenu` in `usePomodoro`, since its unit test covers it.
- **Phase buttons stay buttons, not tabs.** Arrow keys on tabs would change the phase for the whole room. `MobileNav` also stays: on desktop all three panels show at once.
- **Login uses one `TabsContent` whose `value` is the current mode**, so the form is not remounted. Give it `tabIndex={-1}` to avoid an extra Tab stop.
- **Sidebar labels keep an `sr-only` span in the button**: the e2e tests find buttons by that text. `TooltipProvider` sits inside `Sidebar`, because a test renders it alone. No delay, no arrow, 16 px from the button.
- Native `title`s stay on Logout, Start Pomodoro and the rest; tests use them.
- `AchievementToast.tsx` stays as the card only, passed to `toast.custom` with `duration: 6000`. Drop its own `role="status"`, since sonner's region already announces. Sonner's default focus ring is black, so override it with the global outline.
- Reduced motion: one `!important` rule on `[data-slot]` in the existing media query. Class selectors such as `.animate-in` do not match variant classes.
- **No new menus in Topbar.** It has none today, and Notifications and Settings do nothing yet. The create-room form stays inline.

### Where buttons, fields and badges change
`EditProfileModal`, `QuizModal`, `StudyLobby`, `JoinRoomView`, `RoomHeader`, `ParticipantsSidebar` (badges), `ChatPanel` (input and send), `Login`, `Topbar`. Variants come from the class strings repeated there: lilac, white, faint white, ghost, red. Leave one-off buttons alone (reaction pills, status, phase, nav items) and all of Landing, Dashboard, Explore and the rest of Profile.

## Scope
- May edit:
  - `frontend/src/components/ui/**` (new), `frontend/src/lib/utils.ts` (new), `frontend/src/index.css`
  - `frontend/src/components/layout/{Sidebar,Topbar}.tsx`
  - `frontend/src/features/profile/EditProfileModal.tsx`
  - `frontend/src/features/study-room/components/{QuizModal,AchievementToast,RoomHeader,ActiveRoomView,StudyLobby,JoinRoomView,ParticipantsSidebar,ChatPanel}.tsx`
  - `frontend/src/pages/{Login,StudyRoom}.tsx` (StudyRoom: toast, quiz cancel and `isActive` only)
  - `frontend/src/app/providers.tsx` or `frontend/src/App.tsx` (only to mount `<Toaster>`)
  - the test files listed under Tests
- Must not touch: `package.json` and lockfiles, `frontend/vite.config.ts`, `frontend/tsconfig.json`, `frontend/src/features/study-room/hooks/**`, `frontend/src/services/**`, `frontend/src/lib/{http,socket}.ts`, `frontend/e2e/flows.spec.ts-snapshots/**`, `packages/**`, `backend/**`, `docs/**`, `frontend/docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(021)` red first; tests are read-only after that commit, with one exception (menu baseline, below).

**Before touching `src/`, record today's look.** Write `frontend/e2e/ui-look.spec.ts` with four full-page screenshots at 1440x900, video masked: `edit-profile.png`, `quiz.png`, `pomodoro-menu.png`, `achievement-toast.png` (override the join response as `a11y.spec.ts` does). Create the images from the **old** code with `npx playwright test e2e/ui-look.spec.ts --update-snapshots`, and commit them in `test(021)`. Use locators that work on old and new code. These tests are green from the start and must stay green.

**Baselines**
- Only `pomodoro-menu.png` may be regenerated, in the `feat(021)` commit, and only for the page behind it being blurred, the 44 px items or a focus outline. Attach before and after images.
- The other three new images and the ten in `flows.spec.ts-snapshots/` may not. Baselines 04 to 06 contain the sidebar's hover label, which now hides after a click; that is about 0.1% of the pixels, under the 1% tolerance. If one still fails, ask.

**Allowed edits to existing tests, all in `test(021)`:**
- `tests/setup.ts`: add no-op stubs for `ResizeObserver` and `hasPointerCapture`/`setPointerCapture`/`releasePointerCapture`, which jsdom lacks and Radix calls.
- `tests/characterization/study-room.test.tsx` and `e2e/flows.spec.ts`: the `Focus (25m)` lookup changes role from `button` to `menuitem`.
- Spec 020's tests: the Login/Register switch lookups change role from `button` to `tab`. Landing's "Login" button stays a `button`.
- Nothing else in existing tests changes.

**New tests:**
- `frontend/tests/ui/dialogs.test.tsx`: role, `aria-modal` and name; Escape and focus return for both dialogs; backdrop click ignored; no close while saving; quiz Escape keeps the room and emits nothing; Escape ignored after Submit; quiz hidden while `isActive` is false.
- `frontend/tests/ui/menu-tabs-tooltip.test.tsx`: menu by keyboard, including the emitted payload; Login tabs by arrow keys, with typed values kept; sidebar tooltip on focus and on Escape; `aria-pressed` on the four groups.
- `frontend/tests/ui/toast.test.tsx`: joining with an unlocked achievement shows the card, and it is gone after 6 seconds (fake timers); two unlocks both show.
- `frontend/tests/ui/unused-yet.test.tsx`: `select` opens, moves by arrow keys and picks a value; `sheet` opens as a named dialog and closes with Escape.
- `frontend/e2e/ui-components.spec.ts`: Tab and Shift+Tab stay in both dialogs; the page does not scroll behind the profile dialog but does after it closes; dialogs fit and scroll at 375x500; axe is clean with each dialog, the menu, a tooltip and the toast open; the focus outline is visible on a menu item, a tab and the toast; menu items are at least 44 px high; browser Back with the quiz open hides it; no running animation in an opening dialog under reduced motion; `body` background and a lilac button have the same computed colours under light and dark `colorScheme`.
- Runner setup: none (packages come from spec 013).

## Contract changes
- None. Do not touch `CONTRACTS.md`.

## Boundaries
- Always: use `ui-ux-pro-max` before implementing, as `docs/agents/fe.md` says, to check states and accessibility, not to restyle. Run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Controls that are 44 px today stay at least 44 px.
- Ask first (via `orca orchestration ask`): new dependencies, a package from spec 013 missing after `npm install`, edits outside scope, any other change to an existing test, any other baseline that differs.
- Never: run the shadcn CLI, change copy, colours or layout, edit or delete tests after the red commit, write `docs/memory` or `docs/specs`, touch lockfiles, commit secrets, push or merge.

## Open questions
- Should Escape on the quiz stay in the room or leave? Default: stay.
- Should clicking the backdrop close a dialog? Default: no, as today, so an edited profile is not lost by a stray click.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/ui`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && npm run test:e2e` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Baselines unchanged: `git diff --stat <base>..HEAD -- frontend/e2e/flows.spec.ts-snapshots` prints nothing; `git diff --stat <test-sha>..HEAD -- frontend/tests frontend/e2e` prints nothing or only `pomodoro-menu` image
- Leftovers, each prints nothing (run in `frontend/`): `grep -rnE "dark:|outline-none|outline-hidden|from ['\"]cn['\"]" src`; `grep -rnE "aria-modal|achievementToast|group-hover:opacity" src --include='*.tsx' --exclude-dir=ui`
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE: `cd backend && HOST=127.0.0.1 PORT=4000 npm start` (check both ports with `lsof` first)

## Playwright
With `playwright-cli` on `http://127.0.0.1:3000`. Screenshots go to `artifacts/screenshots/021/`. Take flows 1 to 4 on the old code first (`before-*.png`), then on the new code (`after-*.png`), at 1440x900 and 375x812.
1. `/profile` -> "Edit Neural Profile" -> dialog; new code: Tab around, Escape -> closed, focus on the button. Save `*-edit-profile.png`.
2. Create a room -> "Start Pomodoro" -> menu; new code: Arrow Down, Enter -> timer runs. Save `*-pomodoro-menu.png`.
3. In the room -> "Leave" -> quiz; new code: Escape -> still in the room; Leave, Skip -> lobby. Save `*-quiz.png`.
4. `/login` -> Register, new code by arrow key -> register form. Save `*-login-tabs.png`.
5. New code: Tab to the sidebar's "Dashboard" -> label shows. Save `after-sidebar-tooltip.png`.

The toast's before and after come from `ui-look.spec.ts`, because a real unlock cannot be repeated.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- The diff of existing test files, showing only the allowed edits
- Output of the baseline and leftover commands; before and after for `pomodoro-menu.png` if regenerated, with the reason
- Playwright screenshot paths
- Open issues / assumptions

## Failure semantics
Non-zero test exit, or a test changed after the red commit (other than the `pomodoro-menu.png` baseline) = Task failed (not a deliverable).
