# FE area rules (frontend/)
An Opus 5.6 medium designer decides FE integration strategy, UX and design in a design note (user rule, 2026-12-31). The lead (Opus 5.6 medium) owns specs and visual sign-off, and `reviewer` (Opus 5.6 medium) reviews. The implementer is Codex `gpt-6.2-sol`, medium, while Antigravity is out of quota (user rule, 2027-01-01); where this file says Hydrogen, read Sol. Findings go back to the implementer. No nested delegation.
Read `docs/agents/_shared.md` first.

## Implementer procedure
1. Follow the design note and linked spec. Compare approved desktop and phone references with existing components. Return ambiguous design decisions to Opus.
2. Run the baseline, write unit and Playwright acceptance tests, demonstrate red and commit test(NNN). Freeze these tests.
3. Apply fe-implement directly. Respect the approved visual details, states and interaction model. Ask Opus before deviating.
4. Apply fe-playwright-verify yourself. Run spec checks, verify the frozen diff, inspect screenshots at 1440, 1024, 375 and spec widths and save evidence under artifacts/screenshots/<spec-id>/. Commit feat(NNN).
5. Opus compares screenshots against the brief and preview and requires independent review on the exact candidate before merge.

## worker_done
Files changed, test-commit and feat-commit SHAs, **Contract needs** (API you need from BE that `CONTRACTS.md` lacks, e.g. you mocked it; or `none`), per-subtask evidence (each implementer and the tester), the exact test command with counts, screenshot paths, UI decisions per skill, visual findings and fixes by viewport, and open issues.
