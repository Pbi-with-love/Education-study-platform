# Nexus Frontend Style Guide (Spec 031b)

## Chosen Direction: A ("Study lamp")
Selected in Step 1 with the highest evaluation score (**9/10**) on Explore (`explore`, `explore-empty`, `explore-long`): warm cream (`#F0DDA8`, `#F5F2EC`) on deep charcoal (`#131211`) reduces eye strain during long study sessions, stays furthest from generic blue/purple, and passes every WCAG 7:1 / 4.5:1 contrast check and Machado 2009 colorblindness separation check.

## Colour Tokens (`src/index.css`)
| Token | Value | Notes |
|---|---|---|
| `--color-surface` / `-1` / `-2` / `-3` | `#131211` / `#1C1A18` / `#262421` / `#322F2B` | Ground to raised surface steps |
| `--color-line` / `--color-control` | `#383530` / `#827B71` | Card/divider border; input/secondary button border |
| `--color-fg` / `-muted` / `-subtle` | `#F5F2EC` / `#C2BCB1` / `#A39C91` | Primary, secondary, and meta/placeholder ink |
| `--color-primary` / `-ink` / `-tint` | `#F0DDA8` / `#1F1909` / `#3A352C` | Main CTA, active nav, focus, primary tint |
| `--color-primary-hover` / `-active` | `mix(white 45%)` / `mix(black 18%)` | `oklab` interactive states for `default` button |
| `--color-primary-tint-hover` / `-active` | `mix(white 18%)` / `mix(black 18%)` | `oklab` interactive states for `soft` button and selected pills |
| `--color-surface-2-hover` / `-active` | `mix(white 16%)` / `mix(black 18%)` | `oklab` interactive states for `secondary` controls and menu/select items |
| `--color-surface-3-hover` / `-active` | `mix(white 15%)` / `mix(black 18%)` | `oklab` interactive states for active/selected toggles |
| `--color-danger-active` | `mix(black 15%)` | `oklab` pressed state for destructive controls |
| `--color-warning-tint-hover` / `-active` | `mix(white 14%)` / `mix(black 18%)` | `oklab` interactive states for PROBLEM phase button |
| `--color-info-tint-hover` / `-active` | `mix(white 14%)` / `mix(black 18%)` | `oklab` interactive states for DISCUSSION phase button |
| `--color-success-tint-hover` / `-active` | `mix(white 14%)` / `mix(black 18%)` | `oklab` interactive states for SOLUTION phase button |
| `--color-accent` / `-tint` | `#7FCBC4` / `#2A3330` | Secondary series, break timer, section heading icons |
| `--color-success` / `-tint` | `#4FD1B0` / `#12291F` | Connected, live, `--color-phase-solution` |
| `--color-warning` / `-tint` | `#F5C451` / `#2E2510` | Locked, legendary, `--color-phase-problem` |
| `--color-danger` / `-tint` | `#FF7F73` / `#351C1B` | Errors, destructive actions |
| `--color-info` / `-tint` | `#8AB8F5` / `#182537` | Information, `--color-phase-discussion` |
| `--color-focus` / `--color-timer-focus` / `-break` | `var(--color-primary)` / `primary` / `accent` | Focus ring (2px, 2px offset) and Pomodoro states |
| `--color-scrim` / `--color-backdrop` | `80% surface` / `rgb(0 0 0 / 0.7)` | Video bar scrim; modal backdrop (no blur) |

## Colour Roles & Contrast (`tests/ui/theme.test.ts`)
| Role | Use | Never |
|---|---|---|
| Ground / Surface 1 / 2 / 3 | Page, rail, topbar / Cards, dialogs, menus, toasts / Inputs, secondary buttons, card rows / Pressed, neutral badges, track, avatar fallback | Card on ground |
| `fg` / `fg-muted` / `fg-subtle` | Titles, body, values / Supporting text, labels, inactive nav / Timestamps, meta, placeholders | `fg-muted` on titles; `fg-subtle` on readable sentences |
| `primary` / `soft` / `accent` | One primary CTA (`default`), active nav, focus, charts, progress / `soft` (`primary-tint` + `primary` text) for secondary room joins / Second series, break timer, section heading icons | Large fills, body copy, decorative hues; `accent` on action buttons |
| `success`, `warning`, `danger`, `info` | Real states and phases only; never colour alone (pair with text or named icon) | Decoration, heading icons, arbitrary badges |

- Outside state marks, use at most **two hues** (`primary`, `accent`). Categories: `programming` -> `primary`, `engineering` -> `accent`, else `neutral`. Rarity: common `neutral`, rare `accent`, epic `primary`, legendary `warning`.
- **Contrast:** `fg` on surfaces >= **7:1**; `primary-ink` on `primary` >= **7:1**; `fg-muted`, `fg-subtle`, `primary`, `accent`, and state hues on surfaces >= **4.5:1**; `primary` on `primary-tint` >= **4.5:1**; state hue on its tint & `fg` on every tint >= **4.5:1**; `--color-control` & focus ring on surfaces >= **3:1**; `success`/`warning`/`danger` pairs >= **19 CIE76 Lab** (Machado 2009 normal, protanopia, deuteranopia, tritanopia).

## Gradients & Motion
| Gradient (`data-gradient`) | Where | Limits |
|---|---|---|
| `mark` | Nexus logo tile (rail, landing nav/footer, login) | <= 48px, `primary` to `accent` |
| `field` | One soft area behind landing hero; one on login left half | `primary` to transparent, <= 16% opacity, no blur |
| `chart` | Dashboard Study Velocity bars | Two tones of `primary` |

- **Per screen:** `mark` plus at most **one** more (`explore`, `profile`, `study-room`, `404` use `mark` only). Forbidden on text, borders, buttons, cards, badges, avatars, icons, tabs, dialogs. Zero `blur-*`, `backdrop-blur-*`, or coloured shadows.
- **Group logo (038):** the one place for coloured tiles and further hues. Eight quiet tiles mixed from the tokens (`features/groups/GroupLogo.tsx`), at most 56px, only inside the logo; K4 and C1 do not apply there.
- **Motion:** `--duration-interact` (`150ms`) with `--ease-interact` (`cubic-bezier(0.2, 0, 0, 1)`) for control colour/opacity/press transitions, `duration-200` open/close; no `transition-all`, no hover lift on cards/rows, no `animate-pulse`; `prefers-reduced-motion: reduce` disables transitions, animations, and press movement.

## Interaction
- **Tokens:** `--duration-interact: 150ms`, `--ease-interact: cubic-bezier(0.2, 0, 0, 1)`.
- **Cursor (`@layer base`):** Controls (`button`, `a[href]`, `summary`, `select`, button/checkbox/radio/file inputs, wrapping checkbox/radio `label`, ARIA interactive roles) use `pointer`; disabled controls and disabled inputs/textareas use `not-allowed` (never `pointer-events-none`). No `cursor-pointer` or `cursor-default` classes on controls.
- **Hover (`(hover: hover)` only):** Every enabled control (including selected/active ones) changes fill, border, or text by `>= 10` CIE76 Delta E (logo mark shifts opacity `<= 0.85`; checkboxes react via wrapping `label`); inputs/select triggers shift border by `>= 10` Delta E. Non-clickable cards/rows never react.
- **Press:** Buttons, links, tabs, and `[role="button"]` differ in colour from hover and translate `1px` down (`transform: translateY(1px)`, `<= 2px` edge delta), suppressed under `prefers-reduced-motion: reduce` (colour still changes).
- **Disabled:** Zero hover or press feedback; clicks do nothing; contrast and `:focus-visible` ring hold in every state.

## Type Scale (Self-hosted `.woff2` in `src/assets/fonts/`)
- **Faces:** `Bricolage Grotesque` (700, `--font-display`), `Work Sans` (400 & 700, `--font-sans` and `--font-mono`; keep `.font-mono` class only on room timer). Zero external Google Font requests.
- **Sizes:** `text-5xl sm:text-7xl lg:text-8xl` (Landing hero 48/72/96, 700), `text-2xl md:text-3xl` (Page `h2`/login `h1` 24/32–30/36, 700), `text-xl` (Section/card title 20/28, 700), `text-base` (Item title, input, button, topbar `h1` 16/24; 700 or input 400), `text-sm` (Body, label 14/20; 400 or label 700), `text-xs` (Meta, badge, nav label 12/16, 400), `text-3xl tabular-nums` (Dashboard big figure 30/36, 700).
- **Rules:** Nothing under 12px; weights 400 & 700 only; `max-w-prose` (<= 70ch) for body text; sentence case only (no `uppercase` or `tracking-wide*`); `tabular-nums` for dynamic/aligned numbers.

## Space, Radius & Elevation
- **Scale:** Tailwind steps `0, 1, 2, 3, 4, 6, 8, 12, 16, 24` (`0, 4, 8, 12, 16, 24, 32, 48, 64, 96` px) for all `p`/`m`/`gap`/`space-*`. No arbitrary spacing.
- **Layout rhythm (`<768` / `768+`):** Page `px` `16` / `24` (`32` at `1024+`); page `pt` & header-to-section `24` / `32`; between sections `32` / `48`; section title to content `16` / `16`; card padding `16` / `24`; between cards `16` / `24`; inside card `16` between groups, `4` or `8` between lines.
- **Frame:** `Page` (`max-w-7xl` 1280px) and `Topbar` share the exact horizontal frame so titles align vertically.
- **Radius & Elevation:** `8px` (`rounded-lg`), `12px` (`rounded-xl` controls/rows), `16px` (`rounded-2xl` cards/overlays), `full` (avatars/badges/tabs). Child radius <= parent radius. Resting surfaces use `1px` `border-line` and no shadow; only overlays use `--shadow-overlay` (`0 8px 24px rgb(0 0 0 / 0.4)`). **Never nest a card inside a card**—use spacing, `divide-line`, or borderless `bg-surface-2` rows.

## Shared Components (`src/components/ui/`, `src/components/layout/Page.tsx`)
| Component | Variants / Sizes | Spec |
|---|---|---|
| `Button` | `default`, `soft`, `secondary`, `ghost`, `destructive`; `default` (44px, `px-4`), `lg` (48px, `px-6`), `icon` (`size-11`) | `rounded-xl`, `text-base font-bold`, `gap-2`, 20px icons; never override height/radius/colour on pages |
| `Input` / `Textarea` | 48px (`h-12`) / `min-h-24` | `bg-surface-2`, `border-control`, `rounded-xl`, `px-4` (`pl-12` with icon), `text-base`, `hover:border-fg-muted`, `aria-invalid:border-danger` |
| `Label` | Single | `text-sm font-bold text-fg`, sentence case, `mb-2` (8px) above field |
| `Card` / `CardTitle` | Flat `.glass` (`bg-surface-1 border border-line`) | `rounded-2xl p-4 md:p-6`; title `text-xl font-display font-bold`; non-interactive (no pointer cursor, no hover/press state) |
| `Badge` | `neutral`, `primary`, `accent`, `success`, `warning`, `danger`, `info` (`secondary`/`outline` -> `neutral`) | `h-6 px-2 rounded-full text-xs font-normal`, tint + hue text, no border, no pointer cursor |
| `Tabs` | Segmented (`TabsList`, `TabsTrigger`, `TabsContent`) | `bg-surface-2 p-1 rounded-full`; trigger `min-h-11 rounded-full`; active `bg-surface-3 text-fg` |
| `Dialog` / `Sheet` | Max `448px` (`max-w-md`), mobile `100vw - 32px` | Opaque `bg-surface-1 rounded-2xl border-line p-4 sm:p-6`, `bg-backdrop`, `shadow-overlay`, scrollable |
| `DropdownMenu` / `Select` | Items `min-h-12` (menu) / `min-h-11` (select) | Opaque `bg-surface-1 rounded-2xl p-2`, `shadow-overlay`; item `rounded-xl focus:bg-surface-2` |
| `Cover` | Single | `bg-surface-2 rounded-xl p-4`; one sentence and a `secondary` button; the content is not in the page before the click |
| `Tooltip` | Single | `bg-surface-3 text-fg text-xs rounded-xl px-2 py-2 shadow-overlay` |
| `Toaster` (Sonner) | `neutral`, `success`, `danger` | Opaque `bg-surface-1 rounded-2xl p-4 max-w-[360px]`, bottom-left (`104, 16` desktop / `16, 80` mobile) |
| `Page` / `PageHeader` | Frame + `h2` + optional description & right action | `max-w-7xl mx-auto px-4 md:px-6 lg:px-8 pt-6 md:pt-8 pb-24 md:pb-8` |

## Checklist (H1–M4) & Traps
- **Order:** **H1** In 1440 blurred 12px, strongest area is screen's primary focus; **H2** <= 1 primary button visible (dialogs standalone); **H3** First section starts <= y 208 (1440) / <= y 200 (375) on app pages; **H4** Primary focus visible above fold at 1440.
- **Space & Edges:** **S1** All spacing on scale (`style-rules.test.ts`); **S2** Row cards match top & height within 1px; **S3** Page title, section titles & cards share one left edge across Explore, Dashboard, Profile; **S4** No empty band > 40px inside cards; **S5** No bordered box inside a bordered box.
- **Colour:** **C1** Only `primary` + `accent` hues outside state marks; **C2** Only allowed gradients (`mark` + <= 1); **C3** No blur, glow, or coloured shadow; **C4** Greyscale preserves every state via text/icon.
- **Consistency:** **K1** <= 3 radii + `full`; **K2** Same button kind = same height, radius, colour everywhere; **K3** Non-interactive elements never look like buttons; **K4** Single icon family (Lucide), 16–24px, never in coloured tiles.
- **Reading:** **R1** >= 12px text, <= 6 sizes/screen; **R2** No CSS `uppercase` or wide tracking; **R3** Body lines <= 75ch; **R4** No truncated copy (except names/1-line titles with ellipsis + `title`); **R5** Icon-only buttons limited to search clear, bell, bar actions, room controls, each with accessible name + `title`/tooltip.
- **States & Responsive:** **E1** Empty/loading/error/long/many pass S1–S5 & R4; **E2** Empty card states why/what to do in 1 sentence, <= 160px tall; **M1** No horizontal overflow at 375/768/1024/1440; **M2** Controls >= 44x44px at 375; **M3** No content hidden behind fixed bars; **M4** At 768 no button wraps to 2 lines and no column < 280px.
- **Traps:** Glow on everything; tiny capitals; low-contrast grey text; cards in cards; unnamed icons; non-clickable button lookalikes; one hue per card; decorative gradients instead of concise layout; bolding everything; page-level overrides instead of fixing shared components.

## How to Build a New Screen
1. Wrap the page in `<Page>` and `<PageHeader title="..." description="..." />` (`max-w-7xl`, synced with `Topbar`).
2. Compose sections with `space-y-8 md:space-y-12` and section headings using `text-xl font-display font-bold` (`mb-4`).
3. Reuse `<Card>`, `<Button>`, `<Badge>`, `<Input>`, `<Tabs>`, and `<Dialog>` with zero height/radius/colour overrides.
4. Keep at most **one** `<Button variant="default">` visible on the screen; use `soft`, `secondary`, or `ghost` for other actions.
5. Use only semantic tokens (`bg-surface-*`, `text-fg*`, `border-line`, `primary`/`accent`, and state hues paired with text/icons).
6. Stick to the spacing scale (`0,1,2,3,4,6,8,12,16,24`), font weights `400`/`700`, sentence case, and zero blur or extra gradients.
7. Handle loading (centered spinner), error (`bg-danger-tint`), empty (single-sentence `<Card>`), and long text (`break-words`/`max-w-prose`).
8. Verify `npm test`, `npm run typecheck`, `npm run build`, and screenshots at `1440x900`, `768x1024`, and `375x812` against H1–M4.

## Room (Spec 031c)
- **Frame & Panes:** Active room fills `100dvh` minus `--topbar-h` (and `64px` phone bar under `768px`) with `overflow-hidden`; page never scrolls, each pane scrolls independently (`grid-rows-[minmax(0,1fr)]`, `min-h-0`). Widths: `1280+` `240 / 1fr / 344` (People / Video / Chat); `1024–1279` `216 / 1fr / 320`; under `1024` single pane with inline `People / Video / Chat` switch directly below the head (`>= 420px` pane height at `375x812`).
- **Head & Timer:** `1024+` two rows (`<= 136px`): title + topic left, timer centered, grouped controls right (`16px` gap: mic/cam, Close, Leave); phase buttons + description on row 2 (no full-width coloured strip, no host duplicate badge). Under `1024`: title + Leave, then timer + mic/cam/Close, then phase row. Timer is `24px` bold `font-mono tabular-nums` (`min-w-[72px]`), `--color-timer-focus` / `--color-timer-break`, `fg-muted` when paused; host controls `44x44`; Pomodoro menu closes on resize and stays inside content bounds.
- **Lobby & Join:** Lobby DOM order: continue, public rooms, create form, history; `1440` two columns (`1fr` / `400px` create form at top), one column below. One `default` button (`Create room and enter`); row actions use `soft`; rows separated by `divide-line` inside one `Card`; Lurk label `>= 44px` with `20px` primary checkbox. Join / unauthenticated screens use a `<= 560px` `Card` in the upper third.
- **Video Tile Grid:** All tiles (including self) share one `@container` `16:9` grid with `16px` gap (`data-slot="video-tile"`): 1 person -> 1 col (`max-w-[640px]`), 2–4 -> 2 cols from `560px`, 5+ -> 3 cols from `840px` (2 cols `440–839px`, 1 col below). Camera off uses `80px` avatar on `surface-2`; bottom bar uses flat `--color-scrim` (no blur). Room insight is one `Card` with two borderless columns.
- **People:** Divided rows inside `surface-1` (no nested cards), `40x40` `shrink-0` round avatars, 3 equal `>= 44px` status buttons (`surface-3` + `control` border when pressed), `16px` neutral mic/cam icons with text.
- **Chat & Composer:** Bubbles `max-w-[85%]`, `rounded-2xl` (`rounded-tr-lg`/`rounded-tl-lg` next to sender), `14px` left-aligned text (`[overflow-wrap:anywhere]`), `surface-2` (others) / `primary-tint` + `fg` (mine). Name + `tabular-nums` time on one `12px` line. Reaction pills `28px` inside `44x44` (`<1024`) / `32x32` (`1024+`) non-overlapping buttons. Composer pinned at pane bottom: 4 equal `>= 44px` context buttons, `48px` `Input`, `44x44` Send button; locked state is one neutral `surface-2` line.
