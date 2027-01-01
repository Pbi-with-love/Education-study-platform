---
name: fe-design
description: >-
  FE only (Antigravity, or a Claude worker in the FE role). Use whenever a spec involves UI, frontend
  pages, components, layout, design tokens, or visual polish. Establishes a
  cohesive design system, accessible interactive states, and clean handoff
  criteria for implementation and playwright-cli verification.
---

# FE Design

## Purpose
Deliver intentional, high-craft UI/UX design and frontend styling that fits the product domain and stays strictly within `Scope.May edit`.

## 0. Research before handing UI work to Hydrogen
Neon owns the design. For each UI step, load and apply all four skills by their unprefixed names or read `~/.agents/skills/<name>/SKILL.md`. In the handoff and worker_done, give one concrete finding and its design consequence per skill. A list of names alone is insufficient.

- `ui-ux-pro-max` — research the task, suitable interaction patterns and accessibility pitfalls. Record the query and relevant recommendation.
- `design-taste-frontend` — choose a visual direction, hierarchy and density suited to the screen and its primary action.
- `design` — resolve composition, typography and visual consistency with nearby screens.
- `ui-styling` — map decisions to existing components, responsive behaviour, keyboard focus and interaction states.

Also use `design-system` for shared tokens, reusable components or cross-screen patterns, and `brand` for identity, voice or public-facing brand work. Add other relevant skills when useful. Follow the spec, accessibility requirements and `frontend/docs/style-guide.md` over generic recommendations. Do not introduce dependencies, assets or external services outside scope. If a required skill cannot be loaded, tell the lead via `orca orchestration ask` before UI implementation.

## 1. Ground in Context First
1. Read the assigned spec (`docs/specs/NNN-<slug>.md`) and `docs/memory/CONVENTIONS.md` / `ARCHITECTURE.md`.
2. Inspect existing design tokens, CSS/Tailwind config, typography, and component patterns in the repo so new UI feels native and consistent.

## 2. Design Principles
- **Clear Visual Hierarchy**: Establish a deliberate primary focal point, readable type scale, consistent spacing rhythm, and purposeful use of contrast.
- **Cohesive Token System**: Define or reuse semantic tokens (surface, ink/text, border, accent, semantic status colors, spacing, radii) rather than ad-hoc magic values.
- **Complete Interactive States**: Explicitly design and style `default`, `hover`, `focus-visible`, `active`, `disabled`, `loading`, `empty`, and `error` states.
- **Responsive & Accessible**: Support mobile and desktop viewports cleanly without horizontal overflow; use semantic HTML, keyboard navigation, and sufficient color contrast.
- **Avoid Generic Templates**: Do not fall back to cliché gradients, cluttered card-in-card nesting, or unaligned grids.
- **Lean**: only the UI the spec asks for; reuse existing tokens/components before adding new ones.

## 3. Handoff (to implementers and Playwright)
Write design notes for the implementer workers:
- List the components and files to create or update.
- Document key UI states, responsive breakpoints, and stable selectors / accessible roles (`getByRole`, `data-testid` if used) so tests can use deterministic unit tests and `playwright-cli` flows.
- Note any visual assumptions or asset placeholders.

## 4. Visual sign-off by Neon
Inspect rendered screenshots at 1440, 1024 and 375. Compare with the brief and adjacent product screens. Check hierarchy, readable contrast, spacing, clipping, long content and primary action visibility. Use Playwright to check keyboard order, visible focus, touch actions and relevant loading, empty and error states. Return defects to Hydrogen and inspect the corrected views. Report evidence paths, what changed and anything still unverified. Never pass a UI based on screenshot file existence alone.
