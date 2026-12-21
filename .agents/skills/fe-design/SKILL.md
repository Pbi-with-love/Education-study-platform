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

## 0. Required skills (every design step)
The FE lead (Neon) does design itself. Before designing each UI step, use BOTH `ui-ux-pro-max:design` and `ui-ux-pro-max:ui-ux-pro-max`. If your agent cannot load them by name, read these files and follow them:
- `~/.claude/plugins/marketplaces/ui-ux-pro-max-skill/.claude/skills/design/SKILL.md`
- `~/.claude/plugins/marketplaces/ui-ux-pro-max-skill/.claude/skills/ui-ux-pro-max/SKILL.md`

If neither way works, stop and report it with `orca orchestration ask`; do not design without them. Say in `worker_done` which of the two you used.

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
