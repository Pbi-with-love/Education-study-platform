---
area: fe
depends_on: [031]
parallel_with: [015b, 016, 016b, 017, 018, 018b, 019, 019b, 023, 024, 025, 026, 026b, 032, 033, 034, 035, 036]
reads: [docs/memory/CONVENTIONS.md, docs/memory/PROJECT.md, frontend/docs/ui-audit.md]
---

# Spec 031b: Redesign, part 1: direction, tokens, shared components, shell, pages

## Goal
The user looked at the running app and said the UI is bad. Give Nexus a calm, readable look with its own colours, harmonious and with few gradients, and apply it to the shared components, the shell and every page except the study room. Spec 031c does the room next. After this spec the room must already look like the same product, because it uses the same tokens.

Nexus is for IT students who study together in long sessions. Calm and readable comes first; "impressive" comes second.

**Order:** 031 → 031b → 031c → 022. Spec 022 moves the room files, so it must not start before 031c is merged.

## Words used here
- **Ground, surface 1, 2, 3:** the four background levels, darkest to lightest.
- **Hue:** any colour that is not a grey of the palette. Avatars, emoji and video do not count.
- **Primary button:** `<Button variant="default">`, the filled one.
- **Room files:** `src/features/study-room/**` and `src/pages/StudyRoom.tsx`.
- **Shot:** a screenshot made by `e2e/shots.spec.ts` (see Tests).

## Step 0: the three skills
The lead (Neon) reads these **in this order before anyone writes UI code**, and reports for each one what was taken from it and what was rejected. `S` is `~/.claude/plugins/marketplaces`.

| # | Skill | File | Use | Do not use |
|---|---|---|---|---|
| 1 | `ui-ux-pro-max:design` | `S/ui-ux-pro-max-skill/.claude/skills/design/SKILL.md` | "New Design System": brand, then tokens, then implementation. Its token sibling is `../design-system/SKILL.md` | Logo, CIP, icon, banner, slides, social photos. They call Gemini with an API key we do not have |
| 2 | `ui-ux-pro-max:ui-styling` | `S/ui-ux-pro-max-skill/.claude/skills/ui-styling/SKILL.md` | `references/shadcn-theming.md`, `shadcn-accessibility.md`, `tailwind-responsive.md`, `tailwind-customization.md`; the OFL fonts in `canvas-fonts/` | `npx shadcn init` or `add`, `tailwind.config.js`, `next-themes`, `react-hook-form`, `dark:` classes, canvas posters |
| 3 | `taste-skill:design-taste-frontend` | `S/taste-skill/skills/taste-skill/SKILL.md` (not the older copy in `~/.gemini`) | For app screens **all of `references/app-screens.md`**. For Landing and Login: the "House rules" table, `references/type.md`, `colour.md`, `critique.md`. Scripts `lint.mjs` and `inspect.mjs` | For Landing: the draw, new copy, pictures from archives, scroll scenes (they load GSAP from a CDN), the floor of four pictures and eight moving elements |

Checked while writing this spec: `lint.mjs` and `inspect.mjs` need only Node 22+ and Chrome, and both are on this machine. The inspector opens a URL without a login, so guarded pages must be given to it as saved HTML (see "Inspector").

**Where a skill and this spec disagree, this spec wins.** Known cases:

| Skill says | Here |
|---|---|
| Controls 27 to 40 px high | At least 44 px |
| Text from 11 px | At least 12 px |
| No gradients at all | Allowed in the three places under "Gradients" |
| No emoji | Emoji that are content stay (reactions, status, Virtual Desk). No new ones |
| Three review rounds | At most four |
| Write or replace copy | Text stays, except the lines listed under "Text and controls that change" |

## Step 1: choose the direction
All three are dark. Values were computed for this spec: text and hue contrast passes on every surface, and success, warning and danger stay apart in simulated colour blindness. Tune a value only if `theme.test.ts` still passes.

| Token | A "Study lamp" (default) | B "Chalkboard" | C "Blue hour" |
|---|---|---|---|
| Mood | A warm desk at night: charcoal, lamp light, a teal book spine | A classroom board: green-black, chalk mint, powder blue | A quiet evening: neutral dark, sky blue, a little apricot |
| ground `--color-surface` | `#131211` | `#0F1312` | `#111214` |
| `--color-surface-1` | `#1C1A18` | `#171C1A` | `#191A1D` |
| `--color-surface-2` | `#262421` | `#202725` | `#232529` |
| `--color-surface-3` | `#322F2B` | `#2B3431` | `#2E3036` |
| `--color-line` (cards, dividers) | `#383530` | `#303A36` | `#34363D` |
| `--color-control` (borders of inputs and buttons) | `#827B71` | `#74827C` | `#7A7E89` |
| `--color-fg` | `#F5F2EC` | `#EFF5F1` | `#F4F5F7` |
| `--color-fg-muted` | `#C2BCB1` | `#B7C3BD` | `#BBBEC6` |
| `--color-fg-subtle` | `#A39C91` | `#97A49D` | `#999DA7` |
| `--color-primary` | `#F0DDA8` | `#86DDB4` | `#8CC4FF` |
| `--color-primary-ink` (text on primary) | `#1F1909` | `#06241A` | `#06203A` |
| `--color-accent` | `#7FCBC4` | `#A9C9F5` | `#FFB893` |
| Headings, 700 | Bricolage Grotesque | National Park | Work Sans |
| Text, 400 and 700 | Work Sans | Work Sans | Work Sans |

The same in all three:

| Token | Value | On its tint |
|---|---|---|
| `--color-success` | `#4FD1B0` (in B: the primary colour) | `--color-success-tint` `#12291F` |
| `--color-warning` | `#F5C451` | `--color-warning-tint` `#2E2510` |
| `--color-danger` | `#FF7F73` | `--color-danger-tint` `#351C1B` |
| `--color-info` | `#8AB8F5` | `--color-info-tint` `#182537` |
| `--color-focus` | same as primary | |
| `--color-phase-problem`, `-discussion`, `-solution` | warning, info, success | the same tints |
| `--color-timer-focus`, `--color-timer-break` | primary, accent | |

`--color-primary-tint` and `--color-accent-tint` are the hue at 14% over surface 1, as solid values: A `#3A352C`, `#2A3330`; B `#273730`, `#2B3439`; C `#29323D`, `#39302E`. `--color-scrim` is the ground at 80% opacity, for the bar over a video; the dialog backdrop is black at 70%, `--color-backdrop`. Hover is `color-mix(in oklab, var(--color-primary), white 12%)`, active the same with `black 12%`. Remove `--color-surface`'s old value and every old hex; do not keep both sets.

**How to choose**
1. Build the new Explore page once (layout below), with the three palettes and font pairs as three token sets that can be swapped. Nothing else changes yet.
2. Take shots `explore`, `explore-empty` and `explore-long` for each direction at all three sizes.
3. A direction that fails `theme.test.ts` is out. Score the others 0 to 2 on each question:

| Question | 2 | 1 | 0 |
|---|---|---|---|
| Blur the 1440 shot by 12 px. What stands out first? | The rooms section | The page title | A chip, an icon or the rail |
| Turn it grey. How many background levels can you tell apart? | 3 or more | 2 | 1 |
| Coloured pixels at 1440 (HSV saturation and value both over 0.35, avatars masked) | 1 to 5% | under 1%, or 5 to 8% | over 8% |
| Primary against success, warning and danger, distance in `theme.test.ts` without simulation | all at least 30 | one of them 19 to 30 | one under 19 |
| The title "Cấu trúc dữ liệu và giải thuật nâng cao" at 24 px | all accents clear, nothing cut | a tight line | cut or fallback font |

4. The highest total wins. On a tie A wins, then C.
5. Commit the winner on Explore only: `feat(031b): direction on Explore`. Remove the two other token sets.
6. **Gate.** Send one `orca orchestration ask`: "031b direction", the winner, the three totals, the paths of the nine 1440 shots and the winner's checklist for Explore. Wait for "go" or "use A/B/C". Only then continue.

## Step 2: the system
Everything here goes into `src/index.css` and the shared components. Pages then use it and add no values of their own.

### Colour: which role may be used where
| Role | Use | Never |
|---|---|---|
| Ground | The page; the rail and top bar | A card |
| Surface 1 | Cards, dialogs, menus, toasts | |
| Surface 2 | Inputs, secondary buttons, rows inside a card, hover of a surface 1 row | |
| Surface 3 | Pressed, selected, neutral badges, empty progress track, avatar fallback | |
| `fg` | Titles, body, values | |
| `fg-muted` | Supporting sentences, labels, inactive navigation | Titles |
| `fg-subtle` | Time stamps, meta, placeholders | A sentence somebody has to read |
| Primary | The one primary button, current navigation icon, focus ring, chart bars, progress, focus timer | Large areas, body text, decoration |
| Accent | A second category or a second data series, break timer, own status "Coding" | Buttons; anything that needs action |
| Success, warning, danger, info | Only a real state: connected, locked, error or destructive, information; and the phases | Decoration, categories, icons of headings |

- Outside state marks a screen uses at most **two hues: primary and accent.**
- A state is never shown by colour alone. Next to it is a word or an icon with an accessible name.
- Topic categories: `programming` primary tint, `engineering` accent tint, everything else neutral.
- Achievement rarity: common neutral, rare accent, epic primary, legendary warning.
- Icons beside headings are `fg-muted`.

### Contrast that must hold (checked by `theme.test.ts`)
| Pair | At least |
|---|---|
| `fg` on ground and surfaces 1 to 3 | 7 |
| `fg-muted` and `fg-subtle` on ground and surfaces 1 to 3 | 4.5 |
| `primary-ink` on primary | 7 |
| primary, accent, success, warning, danger, info on ground and surfaces 1 to 3 | 4.5 |
| Each state hue on its tint; `fg` on each tint | 4.5 |
| `--color-control` against ground and surfaces 1 to 3 | 3 |
| Focus ring against ground and surfaces 1 to 3 | 3 |

**Colour blindness:** success, warning and danger, each pair, normal and with deuteranopia, protanopia and tritanopia (Machado 2009, severity 1.0, in linear RGB): CIE76 distance in Lab at least 19. The smallest value today is 19.5, success to danger with protanopia.

### Gradients
Allowed in three places only. The element that holds one carries `data-gradient` with the name.

| Name | Where | Limits |
|---|---|---|
| `mark` | The Nexus logo tile (rail, landing navigation and footer, login) | At most 48 px, primary to accent |
| `field` | **One** soft area behind the landing hero, and **one** on the login page's left half | Primary to transparent, never over 16% opacity, one hue, no blur filter |
| `chart` | The Study Velocity bars | Two tones of primary |

- Per screen: the mark plus **at most one** more. On Explore, Profile, Study Room and "Page not found": the mark only.
- Forbidden: text, borders, buttons, cards, badges, avatars, progress bars, icons, tabs, the page ground, dialogs.
- No glow: no `blur-*`, no `backdrop-blur-*`, no coloured shadow, anywhere.

### Type
| Use | Class | Size / line | Weight, face |
|---|---|---|---|
| Landing headline | `text-5xl` / `sm:text-7xl` / `lg:text-8xl` | 48 / 72 / 96, line height 1 | 700 heading |
| Page title (`h2`), login headline | `text-2xl` / `md:text-3xl` | 24/32, 30/36 | 700 heading |
| Section and card title | `text-xl` | 20/28 | 700 heading |
| Item title, inputs, buttons, bar title | `text-base` | 16/24 | 700 (inputs 400) |
| Body, supporting text, labels | `text-sm` | 14/20 | 400 (labels 700) |
| Meta, badge, navigation label | `text-xs` | 12/16 | 400 |
| Big figure (dashboard) | `text-3xl` | 30/36 | 700, tabular figures |

- Nothing under 12 px. No other size. Only weights 400 and 700.
- Body text is at most 70 characters wide (`max-w-prose`).
- Sentence case, normal letter spacing. The classes `uppercase` and `tracking-widest`, `-wider`, `-[...]` are gone. Text written in capitals in the JSX (the landing headline, "NEXUS") stays.
- Numbers that change or line up use `tabular-nums`.
- **Fonts are our own files.** Today `index.html` loads three families from Google, which also slows the first paint. Remove that link. Copy the chosen families from `ui-styling/canvas-fonts/` to `src/assets/fonts/` as `.woff2` with their `OFL` text and declare them with `@font-face`, `font-display: swap`. All families in the table cover Vietnamese. Subset with this command (`pyftsubset` is on the machine; it gives 27 to 55 KB per file). If it is missing, use the `.ttf` files as they are.
  `pyftsubset <in>.ttf --unicodes='U+0000-024F,U+0300-036F,U+1E00-1EFF,U+2000-206F,U+20A0-20BF,U+2190-21FF,U+2200-22FF' --layout-features='*' --flavor=woff2 --output-file=<out>.woff2`
- `--font-mono` becomes the text face. Only the room timer uses the `font-mono` class, and `flows.spec.ts` finds it by that class, so the class stays.

### Space, radius, elevation
- **Scale:** 4, 8, 12, 16, 24, 32, 48, 64, 96 px, i.e. Tailwind steps 1, 2, 3, 4, 6, 8, 12, 16, 24 (and 0). It holds for padding, margin, gap and `space-*`. No arbitrary values.

| Place | under 768 | 768 and up |
|---|---|---|
| Page side padding | 16 | 24 at 768, 32 from 1024 |
| Page top, page title to first section | 24, 24 | 32, 32 |
| Between sections | 32 | 48 |
| Section title to content | 16 | 16 |
| Card padding | 16 | 24 |
| Between cards | 16 | 24 |
| Inside a card between groups / between lines | 16 / 4 or 8 | 16 / 4 or 8 |

- **Page frame:** content is at most 1280 px wide including padding, centred, the same on every page. The top bar's content uses the same frame, so its title and the page title start on the same x.
- **Radius:** 8 (badge that is not a pill, inner chip), 12 (button, input, row in a card, tooltip), 16 (card, dialog, menu, toast), full (avatar, badge, tabs). A child never has a larger radius than its parent.
- **Elevation:** resting things have a 1 px `line` border and no shadow. Only menu, select, sheet, dialog, toast and tooltip have a shadow, one value: `0 8px 24px rgb(0 0 0 / 0.4)`.
- **No card inside a card.** Inside a card, group with space, a divider, or a surface 2 row without border.

### Motion
Colour changes 150 ms, opening 200 ms. No `transition-all`. Nothing moves on hover; topic cards no longer jump 10 px. No pulse. `prefers-reduced-motion` works as today.

### Shared components
States for every control: **default**; **hover** one surface level up, or the hover mix; **focus** the global ring, 2 px, offset 2 px, never clipped; **active** surface 3, or the active mix; **disabled** 50% opacity, no hover, `cursor-not-allowed`; **loading** the same width, a 16 px spinner before the existing text, disabled.

| Component | Variants and sizes | Look | Special states |
|---|---|---|---|
| `button` | `default` (primary fill), `secondary` (surface 2, `control` border), `ghost` (no border, `fg-muted`), `destructive` (danger tint, danger text). Sizes `default` 44 px, side padding 16; `lg` 48 px, 24; `icon` 44 x 44 | Radius 12, 16 px bold, gap 8, icon 20 px, set at the icon and not forced by the button (a test still wants the room's timer button at 37 x 37 until 031c) | `light` looks like `secondary` until 031c deletes it. A page never overrides height, radius or colour with classes |
| `input`, `textarea` | One size, 48 px; textarea at least 96 px | Surface 2, `control` border, radius 12, padding 16 (48 left with an icon), 16 px text so iOS does not zoom | Hover border `fg-muted`. Focus ring only, no second border colour. `aria-invalid` danger border. Placeholder `fg-subtle` |
| `label` | One | 14 px bold, `fg`, sentence case, 8 px above its field | |
| `card` (new, `ui/card.tsx`) | `Card`, `CardTitle` | Surface 1, `line` border, radius 16, padding from the table | As a row that is not clickable: no hover change |
| `badge` | `neutral`, `primary`, `accent`, `success`, `warning`, `danger`, `info`. `secondary` and `outline` stay as names for `neutral` | 24 px high, padding 8, 12 px text, pill, tint with text of its hue, no border | Never a pointer cursor, never beside a button at the same height, never above a title |
| `tabs` | Segmented | Track surface 2, padding 4, pill; item at least 44 px | Selected: surface 3 and `fg`, the same for every tab. Not white for one and lilac for the other |
| `dialog`, `sheet` | Dialog 448 px wide, at 375 the screen minus 32 | **Opaque** surface 1, radius 16, padding 24 (16 at 375), title 20 px, 24 px to the body; buttons in one row, primary first as today | Backdrop black 70%, no blur. A long dialog scrolls; its title does not get cut |
| `dropdown-menu`, `select` | | Opaque surface 1, padding 8, items 44 px, radius 12 | Item focus or hover surface 2, checked: check icon |
| `tooltip` | | Surface 3, `fg`, 12 px, padding 8 | |
| `sonner` toast | Neutral, success, danger; the achievement card uses warning for its icon only | Opaque surface 1, radius 16, padding 16, icon 20 px without a coloured tile, at most 360 px wide | Bottom left. Offset: 16 px from the rail and the bottom; under 768 px 16 px above the bottom bar. Two toasts do not overlap |

- `.glass` and `.glass-dark` keep their names (`velocity-bars.spec.ts` looks for `div.glass`) but become the flat card: surface 1 or surface 2 with a `line` border, no blur. `Card` uses `.glass`. This one change also takes the glass out of the room files.
- `.text-gradient`, `.animate-float` and `.clip-path-polygon` go if nothing uses them any more.
- Keep `--radius-*` and shadcn's variables working by mapping them to the new tokens.

**New shared files:** `ui/card.tsx`, and `layout/Page.tsx` with `Page` (the frame) and `PageHeader` (title, sentence, optional action at the right). Nothing else.

## Step 3: shell and screens
Shot names of the "today" pictures are the ones in "Tests"; the numbers were measured at commit 0887b17 with a real backend. A fixed bar in the middle of a full-page picture comes from the screenshot and is no defect.

### Shell (rail, top bar, phone bar)
**Today**
| Element | Measured |
|---|---|
| Top bar at 768 | Too wide: on Dashboard the page scrolls sideways, 827 px of content in 768; on Study Room 779. The search field covers the title. The avatar is cut |
| Top bar at 375 | Titles are cut: "Performance Da...", "Active Study Ro..." (limit 150 px) |
| Titles | Two on every page: "Network Explorer" in the bar, "Explore the Network" at 36 px below. The first section starts at y 240 of 900, its cards at y 300 |
| Same action twice | "Go to Landing": rail logo and bar icon. Log out: rail and bar |
| Rail icons | No visible names. Settings and Log out are 24 x 24 px targets; bar icons 34 and 36; phone bar 40 |
| Edges | The rail and the bar have a border on all four sides, so lines double where they meet |

**First thing to see:** where I am. **Layout**
- **Rail, 768 and up:** 88 px wide, only a right border. Logo tile 44 px. Under each icon its name in 12 px, visible (today `sr-only`; the names do not change). Items at least 56 px high, full width minus 16, 8 px between them. Current: surface 3, icon primary, text `fg`. Settings and Log out the same size at the bottom. Tooltips stay.
- **Top bar:** 64 px, 56 under 768. Only a bottom border. The height is one CSS variable, `--topbar-h`, and every `100vh-80px` in `src/`, also in the room files, becomes `calc(100dvh - var(--topbar-h))`.
  - The title stays the `h1`: 16 px bold, `fg-muted` at 768 and up, because the page title below is the big one. At 375 it is never cut; it may take two lines.
  - From 768 up the bar icons "Go to Landing" and "Logout" are hidden with CSS, because the rail has them. Under 768 they stay. Both stay in the DOM: tests use them.
  - Search: at most 256 px, shrinks down to 160, never over the title. Name and level text from 1024 up. The avatar is hidden under 640 to make room for the title; it has no action.
  - All icon buttons 44 x 44.
- **Phone bar, under 768:** 64 px, four items at least 64 x 48 with icon and 12 px name. Page content ends 96 px above the page bottom so nothing hides behind it.
- **States:** current, hover, focus, pressed; a 40-character name is cut with an ellipsis, with the full name in `title`.

### Explore (`explore`)
**Today**
| Element | Measured |
|---|---|
| Order | Rooms, the thing people come for, start at y 728 at 1440x900 and at y 1333 of 1915 at 375 |
| Six topic cards | Six different gradients with a 64 px blur, 24 px radius; rooms next to them have 16. A 40 px play icon that filters the list looks like "play a video" |
| Small text | 12 texts of 10 px (chips); room meta 10 px at 375 |
| Room row | "Join Room" is 104 x 36, at 375 85 x 28. At 768 "Join Room" and "Live Session" break into two lines. Without rooms "No public rooms right now" floats in a 142 px box |
| Knowledge feed heading at 375 | Heading and "Top voted moments across all rooms" squeeze each other in one row |

**First thing to see:** rooms I can join now. **Layout**
- Order in the DOM: page header, search result line, **Active Study Rooms, Trending Topics, Community Knowledge Feed**. With a search: matching rooms, then matching topics.
- Rooms: one card with rows and dividers, not one card per room. Row: title 16 px bold, at most two lines; meta 14 px; state; "Join Room" as a secondary button at the right. At 375 the button is full width under the text. "Live Session" is a success badge with a still dot, never broken.
- Topics: 3 columns at 1440, 2 at 768, 1 at 375. Badges, then the name, then "2 learners · 1 room" and the button in one bottom row. Cards of one row have the same height and the bottom rows align. The button keeps its name and gets a search icon, because it searches. No coloured area.
- **States:** no rooms and no topics: the sentence in the card, left aligned, card padding only. No match: today's two sentences. Loading: the spinner in the middle of the content area. Error: a danger tint box with an icon above the sections. Long: a 160-character title without spaces breaks and stays inside. Many: 30 rooms, 12 topics (six show, as today).

### Dashboard (`dashboard`)
**Today**
| Element | Measured |
|---|---|
| "Generate Report" | The only button on the page, 204 x 50, does nothing |
| Study Velocity | For a new user 277 px of empty card with seven 5 px lines. Labels 10 px, 8 px at 375 |
| Total Focus | 118 px hole in the middle of the card; "All-time study hours" in green with an arrow, as if it had gone up |
| Four stat cards | Four hues, an icon each, "LIVE" four times in 10 px capitals. At 375 11 texts of 8 px |
| Paddings | 24 and 32 mixed; radius 12, 16 and 24 |

**First thing to see:** how much I studied this week. **Layout**
- 1440: Study Velocity 2/3 and Total Focus 1/3, equal height; then **one** card with four figures side by side and dividers; then Skill Tree; then Recap. 768: chart, focus side by side only if both are at least 320 px, otherwise stacked; figures 2 x 2. 375: one column, figures 2 x 2.
- The chart row keeps the class `h-48` (192 px) at every width, the bars keep `bg-gradient-to-t`: a test uses both. Every bar has the same two tones of primary; a 0 day stays the 2% line. Day labels 12 px.
- Total Focus: figure 30 px, "All-time study hours" in `fg-muted` without arrow, the two bars directly below: primary and accent.
- Figures: value 24 px bold, label 14 px. Icons `fg-muted` or none.
- Skill Tree: name, category badge, percentage right aligned; bar 8 px, flat primary. Recap is plain text, at most 70 characters wide, no yellow icon.
- **States:** new user (all 0): no hole over 40 px inside a card. Loading, error as on Explore. Long: a 60-character skill name breaks without pushing the percentage. Many: 12 skills.

### Profile (`profile`) and the edit dialog (`edit`)
**Today**
| Element | Measured |
|---|---|
| Left edge | Content starts at x 216, on all other pages at x 112 |
| Right column, new user | Ends at y 520 of 1244. "Skill Tree" is a card, "Achievements" and "Activity Feed" stand on the ground without one |
| Profile card | 40 px radius, others 24. Blue-purple gradient plus an orange-pink one behind the avatar. "Level" appears three times. At 375 7 texts of 8 px |
| Main button | White, 297 x 56; everywhere else the main button is lilac and 40 to 52 high |
| Edit dialog | See-through: the page shines through the fields. Labels are 12 px capitals, 4 px above the field |

**First thing to see:** who this is, then what they did. **Layout**
- 1440: left 352 px (profile card, Virtual Desk), right Skill Tree, Achievements, Activity Feed, **each in a Card**. 768 and 375: one column in the same order.
- Profile card: surface 1, no banner, avatar 96 px on surface 3, name 24 px, headline `fg-muted`, badges, XP line in 12 px with a flat primary bar, three figures, "Edit Neural Profile" as the primary button.
- Virtual Desk: four tiles, 4 columns, state in 12 px. Locked tiles are readable, with no pointer cursor.
- Achievements: equal tiles, 3, 2 and 1 columns, name and rarity badge. Activity: rows with dividers.
- Edit dialog: fields 16 px apart, buttons "Save Changes" (primary) and "Cancel" (secondary), error in danger with an icon above the buttons.
- **States:** new user; loading; load error; 40-character name and 120-character headline break; 24 achievements; 30 activities; dialog at 375 x 600 scrolls; saving; save error.

### Login and register (`login`, `register`)
**Today**
| Element | Measured |
|---|---|
| Headline | 60 px with a blue-purple-pink gradient |
| Three boxes "Realtime rooms", "Persistent profile", "Focused flow" | Look like buttons (162 x 50), are not |
| Tabs | Selected Login is white, selected Register lilac. 40 px high |
| Labels | 12 px capitals with 0.24 em spacing |
| Backdrop | Two glows, a third under the card |

**First thing to see:** the form. **Layout**
- 1440: left half with the logo, headline at 30 px in one colour, one sentence, and the security note as plain text with a small lock icon, the three words as one line of text, not boxes. Right half the form in a Card, 448 px. 768: the card in the middle. 375: the form without a card border, 16 px from the edges; "Sign in" is visible without scrolling at 812 px.
- Back link 44 px high.
- **States:** wrong password (danger tint, icon, text), sending, browser autofill readable (it paints fields light today), long error text.

### Page not found (`notfound`)
Today: its own ground `#050505`, lilac pill button, unlike the rest. New: the logo, a Card of at most 480 px in the middle, title 24 px, one primary button. The same at every size.

### Landing (`landing`, `landing-in`)
Only the look. **The text is what 031 leaves, word for word,** and its tests stay green. Seen in 031's working copy: a gradient headline of up to 128 px, an 800 px glow, a pill above the headline, five identical cards with an icon in a coloured square plus a lilac one, 32 px radius, tags that look like buttons, `#5555E6` used only here.

**First thing to see:** the headline and one button. **Layout**
- Hero: the sentence that was a pill is plain text, `fg-muted`, under the headline or above it without border. Headline in one colour. One `field` gradient. One primary button; the navigation buttons are secondary and ghost.
- Features: no icon squares. "Live study rooms" and "Shared Pomodoro timer" large (7 and 5 of 12 columns), the other three as a row of equal height, the last one full width. Tags as neutral text separated by "·". No lilac card.
- Section distance 96 px at 1440, 64 at 375. No empty stretch over 160 px. 768: two columns, the last odd card full width. 375: one column.
- **States:** logged out and logged in.

### Room screens in this spec
No design work: 031c does it. But take the shots `rooms`, `room` and `room-chat` and check that nothing became unreadable through the new tokens. The only edit in the room files is the `100vh-80px` replacement. If a text there fails contrast, report it for 031c.

### Text and controls that change
| What | Now | Why |
|---|---|---|
| Login, left sentence | "Sign in to your rooms, your dashboard and your profile." | The old one describes the look ("soft gradients") and becomes untrue |
| "Generate Report", the four "Live" tags, "Smart Insights" | Removed | Do nothing or decorate; 030 removes them anyway and no test uses them |
| Bell | Stays, does nothing | 031 decided it; 040 makes it work |
| Settings | Stays, does nothing | 030 makes it work |
| Level, XP, reputation, "Live Session", "Deep Work", "Collaborative" | Stay, only restyled | 030 and 028 own them |
| Search missing on phones | Stays missing | A new function; 028 builds the Explore search |

## Step 4: look and judge
The user asked for this loop: after each implementation take screenshots, judge them yourself, and say whether the UI is good enough.

After Explore, after each further screen, and at the end over all screens:
1. Take all shots of the screen at 1440x900, 768x1024 and 375x812 and **open every picture**.
2. Fill in the checklist. A point is **pass** or **fail** or "n/a" with a reason. Judge the picture, not the code.
3. Write down the three weakest things, also when all points pass ("the Recap card has the same weight as the chart", not "could be nicer").
4. Fix every fail and the weakest thing, then start again at 1. **At most four rounds per screen.** What still fails after round four goes into the report as "not good enough", with its picture. Do not call it done.

The lead judges, not the implementer who built the screen.

### Checklist (used by 031c too)
| # | Pass if |
|---|---|
| **Order** | |
| H1 | In the 1440 shot blurred by 12 px, the strongest area is the "first thing to see" of that screen |
| H2 | At most one primary button is visible (dialogs count alone) |
| H3 | At 1440x900 the first section starts at y 208 or less, at 375x812 at y 200 or less (not Landing, Login, 404, room) |
| H4 | At 1440x900 the "first thing to see" is visible without scrolling |
| **Space and edges** | |
| S1 | Every padding, margin and gap is on the scale (`style-rules.test.ts`) |
| S2 | Cards in one row have the same top and the same height, to 1 px |
| S3 | Page title, section titles and cards share one left edge, to 1 px, and it is the same x on Explore, Dashboard, Profile |
| S4 | No empty band over 40 px inside a card, except beside shorter text in a row |
| S5 | No bordered box inside a bordered box (inputs, buttons, badges do not count) |
| **Colour** | |
| C1 | Only primary and accent appear as hues outside state marks |
| C2 | Only the allowed gradients: the mark plus at most one |
| C3 | No blur, no glow, no coloured shadow |
| C4 | In greyscale every state is still understood from its word or icon |
| **Consistency** | |
| K1 | At most three radii plus full circles |
| K2 | The same kind of button has the same height, radius and colour on all screens |
| K3 | Nothing that cannot be clicked looks like a button (border or fill and 32 px or more high with one centred word) |
| K4 | Icons are one family, 16 to 24 px, never in a coloured tile |
| **Reading** | |
| R1 | No text under 12 px, at most six sizes on a screen |
| R2 | No capitals by CSS, no wide letter spacing |
| R3 | No line of body text over 75 characters |
| R4 | No cut text, except names and one-line titles with an ellipsis and the full text in `title` |
| R5 | Every icon-only button is one of: search clear, bell, bar actions, room controls; all have a name and a tooltip or `title` |
| **States** | |
| E1 | Empty, loading, error, long and many were photographed, and each passes S1 to S5 and R4 |
| E2 | An empty section says in one sentence why it is empty or what to do, and is at most 160 px high |
| **Phone and tablet** | |
| M1 | No sideways scrolling at 375, 768, 1024 and 1440 |
| M2 | Every button, link, field and checkbox area is at least 44 x 44 px at 375 |
| M3 | Nothing is hidden behind a fixed bar at the end of the page |
| M4 | At 768 no button text breaks into two lines and no column is under 280 px |

### Traps
Glow on everything. Tiny capitals. Light grey on dark for text that matters. Cards in cards. Icons without names. Decoration that looks like a button. A hue per card. A gradient "to make it less empty": fill space with content or make it smaller. Making everything bold. Fixing a page with an override instead of the component.

### Inspector
`shots.spec.ts` also saves each page as one HTML file with its CSS inside. Run from a folder outside the repo, because the tools write `.taste-skill/` where they start:
```
cd "$(mktemp -d)" && T=~/.claude/plugins/marketplaces/taste-skill/skills/taste-skill
node $T/scripts/inspect.mjs <SHOTS_DIR>/html/dashboard.html --app --allow gradient,emoji
node $T/scripts/lint.mjs --app <repo>/frontend/src
```
Landing and Login without `--app`, and with `few-pictures,no-real-pictures,no-footage,still-page` also allowed. Any other FAIL is fixed or explained in one sentence in the report. Before this spec the dashboard gives 5 FAIL and `lint` 76 FAIL, 61 WARN (031 not yet merged). Put before and after in the report.

## Acceptance criteria
- [ ] The three skills were read first; the report names per skill what was used and rejected.
- [ ] Three directions were shown on Explore, scored with the table, and the gate was answered before the rollout.
- [ ] Tokens, components, shell and pages follow steps 2 and 3. Outside the room files `src/` has no colour, size, radius, shadow or spacing value of its own.
- [ ] No defect from the "Today" tables is left. The report has one line per row: fixed, with the picture.
- [ ] The checklist is filled in for every screen and size; every point passes or is reported as not good enough.
- [ ] All behaviour, routes, accessible names, keyboard order inside a component and reduced motion are as before. Axe is clean.
- [ ] The page makes no request to `fonts.googleapis.com` or `fonts.gstatic.com`, and no new one to any other host. (Avatars come from `api.dicebear.com` as before.)
- [ ] `frontend/docs/style-guide.md` exists: the chosen direction and why, all tables of step 2 with final values, the checklist, the traps, and "How to build a new screen" in at most ten lines. At most 200 lines. `ui-audit.md` gets one line on top that points to it.
- [ ] `artifacts/screenshots/031b/before/` and `after/` hold the same file names, `directions/` the nine 1440 shots of step 1.

## Rules for later specs (027 to 030, 037 to 041)
They must follow `frontend/docs/style-guide.md`. Where they say "in the glass theme", the style guide replaces it. In short: only tokens; the shared components without overrides; one primary button per screen; no new gradient; the space, type and radius scale; no card in a card; the checklist and shots at three sizes for each new screen. `style-rules.test.ts` fails otherwise. A missing token or variant is added in `index.css` or `ui/`, with a line in the guide.

Files they will also touch, so keep these simple:

| Files | Later specs |
|---|---|
| Room files | 022, 022b, 027, 027b, 028, 029 |
| `features/explore/**`, `pages/Explore.tsx` | 028, 029, 030 |
| `features/profile/**`, `pages/Profile.tsx` | 027, 030 |
| `pages/Dashboard.tsx` | 030 |
| `layout/Topbar.tsx` | 028, 030, 040 |
| `layout/Sidebar.tsx` | 030, 038 |
| `app/layout.tsx` | 022, 027 to 030, 037, 038, 040 |
| `components/ui/**` | 022b, 027 to 030, 038, 040 |

## Decisions (Opus's call, override if wrong)
- **Gate answered 2026-12-24: direction A.** A and C both scored 9, B 7. Because the user wants more colour and Explore showed only 0.2%: a Button variant `soft` (primary text on primary tint) for the main action of repeated rows such as "Join Room", and section heading icons in accent. This overrides the lines above that say "secondary button" for "Join Room" and `fg-muted` for heading icons. The filled primary stays at one per screen; no new gradients.
- **Two specs, not one.** Tokens, shell and seven screens are one worker's job; the room is another, and it has layout faults that need their own tests.
- **All directions are dark.** The room files are full of white text until 031c. A light theme would make the room unreadable in between, video looks better on dark, and people study in the evening.
- **No purple or violet.** It is what the user sees today together with blue glows, and what every generated page looks like.
- **A is the default** on a tie: it is the furthest from today's blue and purple, and cream on charcoal is easy on the eyes for hours.
- **`.glass` keeps its name.** A functional test looks for it, and redefining one class changes every card at once.
- **A narrow rail with names, not a wide sidebar.** The room needs the width, and names were what was missing.
- **Rooms before topics on Explore.** Joining a room is the reason to open the page.
- **The gate goes to the coordinator** and not into the worker's own judgement: a wrong direction is cheap to change on one page and expensive on ten.
- **Emoji stay.** Replacing them is a content change.

## Scope
- May edit: `frontend/src/index.css`, `frontend/index.html` (font link only), `frontend/src/assets/fonts/**` (new), `frontend/src/components/**`, `frontend/src/app/{layout,router,providers}.tsx` (classes and the toast position), `frontend/src/pages/{Landing,Login,Explore,Dashboard,Profile}.tsx`, `frontend/src/features/{landing,explore,profile}/**`, the room files (only `100vh-80px`), `frontend/docs/{style-guide,ui-audit}.md`, the tests and baselines below, `artifacts/screenshots/031b/**`
- Must not touch: anything else in the room files, `frontend/src/{lib,services,types}/**`, any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, `.github/**`

## Tests (written test-first by the area worker)
Worker commits `test(031b)` red first; tests are read-only after that commit, except the baselines.
- `frontend/tests/ui/theme.test.ts` reads `src/index.css` as text: every token exists; all pairs of the contrast table; the colour-blindness rule (write the formula in the test, no package); `index.html` and `index.css` name no other host.
- `frontend/tests/ui/style-rules.test.ts` reads every `.ts` and `.tsx` in `src/` and lists file, line and rule for: hex, `rgb(` or `rgba(` colours; Tailwind palette colours (`blue-500`, `white/10`, `black/40`, ...; `text-white` too); `text-[`, `tracking-[`, `rounded-[`, `p-[`, `m-[`, `gap-[`; padding, margin, gap and `space-` steps outside the scale; `text-lg`, `text-4xl`, `text-6xl`, `text-9xl`; `font-medium`, `font-semibold`; `uppercase` (but `first-letter:uppercase` is fine), `tracking-wide*`; `backdrop-blur`, `blur-`; `transition-all`, `animate-pulse`; `shadow-` outside `components/ui`; `bg-gradient` or `radial-gradient` in a file without `data-gradient` (which element holds it is checked in the browser test). An exported list `NOT_YET` in the test holds the room files; 031c empties it.
- `frontend/tests/ui/components.test.tsx`: `Button` in each variant and size, `Card`, `Badge`, `PageHeader` render, pass `className` on, and keep native attributes.
- `frontend/e2e/redesign.spec.ts`, with the mock API, on Landing, Login, Register, 404, Explore, Dashboard, Profile:
  - no sideways scrolling at 375, 768, 1024, 1440, also with the long data;
  - top bar: no two visible children overlap at 375, 768, 1024; the `h1` is not cut at 375;
  - computed font sizes at least 12 px and at most six per page; computed radii at most three plus full;
  - cards of one row have equal top and height: topics, focus and chart, achievements, landing features;
  - the left edge of the page title is the same on Explore, Dashboard and Profile;
  - H2, H3 and M2 of the checklist, measured;
  - gradients: every visible element with a gradient is inside `[data-gradient]`; besides `mark` at most one; no `background-clip: text`; no `backdrop-filter`, no `filter: blur`;
  - from 768 up exactly one visible "Go to Landing" and one visible log-out button; under 768 also one each;
  - the edit dialog's background is opaque; the dialog and an open menu stay inside the screen at 375;
  - axe on Explore empty, long and error, and on Dashboard and Profile for a new user;
  - no request to a Google font host.
- `frontend/e2e/shots.spec.ts`: skipped unless `SHOTS_DIR` is set. It makes `<screen>-<width>.png` for the three sizes (full page for pages, screen size for dialogs and the room) and `html/<screen>.html`. Screens: `landing`, `landing-in`, `login`, `login-error`, `register`, `notfound`, `explore`, `explore-empty`, `explore-long`, `explore-many`, `explore-nomatch`, `explore-loading`, `explore-error`, `dashboard`, `dashboard-new`, `dashboard-long`, `dashboard-error`, `profile`, `profile-new`, `profile-long`, `profile-many`, `edit`, `edit-error`, `toast`, `rooms`, `room`, `room-chat`. The data comes from overrides of the mock API in this file. Turn animations off and wait for the fonts. It must run on the old and the new look, so it finds things by role and text only. For the HTML copy, put the text of all style sheets into one `<style>` and remove scripts; this was tried on the dashboard and the inspector accepts it.
- **One existing test changes,** because it fixes the old look: in `e2e/review-fixes.spec.ts`, "Topbar search and chat input placeholders match 50% old look ...": the four placeholder checks become "the placeholder has at least 4.5:1 against the field". The 37 x 37 check of "Start Pomodoro" stays; 031c changes it. Every other existing test stays as it is and passes. If a visible name in the navigation makes a text query find two elements, change the markup, not the test.
- **Baselines:** all 14 pictures in `flows.spec.ts-snapshots/` and `ui-look.spec.ts-snapshots/` may be regenerated **once**, after the last round, in a commit of their own: `test(031b): new baselines`. Look at each one first.
- Runner setup: none.

**Order of commits:** `test(031b)` (red) with the "before" shots; `feat(031b): direction on Explore`; the gate; `feat(031b): tokens and components`; `feat(031b): shell and pages`; `test(031b): new baselines`. The "after" shots and the guide go with the last `feat`.

**Swarm:** the lead does tokens and components first with one implementer. After that up to three in parallel with separate files: shell; Explore, Dashboard and Profile; Landing, Login and 404.

## Contract changes
- None.

## Boundaries
- Always: skills first; fix the token or component before the page; open every picture; run the tests before reporting; smallest diff that meets the criteria
- Ask first (via `orca orchestration ask`): the direction gate; new dependencies; edits outside scope; any other change to an existing test; new or changed text that is not in the table
- Never: images, fonts, scripts from another host; invented content; new functions; edit tests after the red commit; write docs/memory or docs/specs; touch lockfiles; read `.env` files; commit secrets; push or merge; stop or use the demo servers on ports 3100 and 4100 without being told they are free

## Open questions
- Should the user see the three directions before the rollout? Default: the coordinator answers the gate and may show the user the pictures first.
- A light theme as an option later? Default: no; nobody asked. The tokens would allow it.
- Avatars come from `api.dicebear.com`, an outside service that gets a seed for each user. Not changed here. Default: a line in `IDEAS.md`.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- The user's demo listens on `[::1]:3100` only, and Playwright on `127.0.0.1:3100`, so both can run: leave the demo alone. If Playwright still cannot bind, ask. Old note:
- Port 3100 must be free for Playwright (`lsof -nP -iTCP:3100 -sTCP:LISTEN`). At the time of writing the user's demo runs there. If it is taken, do not stop it: use `orca orchestration ask`.
- Red check: `cd frontend && npx vitest run tests/ui/theme.test.ts tests/ui/style-rules.test.ts`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && npm run test:e2e`
- Shots: `cd frontend && SHOTS_DIR=../artifacts/screenshots/031b/before npx playwright test e2e/shots.spec.ts` (then `after`; for rounds in between a folder outside the repo). Do not commit `html/`.
- Baselines: `cd frontend && npx playwright test e2e/flows.spec.ts e2e/ui-look.spec.ts --update-snapshots`
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort` (check the port with `lsof` first)

## Playwright
`playwright-cli` on `http://127.0.0.1:3000`, screenshots to `artifacts/screenshots/031b/`. Flow 1 needs no backend. The **shipper runs flows 2 and 3 at the Integrate step** with a live backend.
1. `/`, `/login`, `/register`, `/nope` at the three sizes -> one look, nothing cut, Tab shows the ring everywhere.
2. Register a user with the name "Nguyễn Thị Phương Thảo" -> Explore, Dashboard, Profile, edit and save -> accents are clean, empty states are calm, the menu and dialog are opaque. Save `live-new-user.png`.
3. At 375: go through the four tabs of the phone bar, log out -> every title is readable, nothing behind the bar. Save `live-phone.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed, all commit SHAs
- Per skill: used, rejected and why
- The direction scores, the answer at the gate
- The final checklist per screen and size, the number of rounds, and **the honest weak points of each screen**, also where all points pass
- The "Today" rows, one line each, with the picture that shows the fix
- Inspector and lint: FAIL and WARN before and after, with a reason for each FAIL left
- Test output re-run by the lead (command, pass and fail counts), per-subtask evidence
- Paths of `before/`, `after/`, `directions/`, and the five pairs that show the change best, for the user
- Room texts that need care in 031c; open issues; assumptions

## Failure semantics
Non-zero test exit, a test changed after the red commit (other than the baselines), a rollout before the gate was answered, or a report without weak points = Task failed (not a deliverable).
