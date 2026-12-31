# FE area rules (frontend/)
Opus 5.6 medium (the lead) owns FE design, implementation decisions, specs and visual sign-off. Dispatch Antigravity Hydrogen directly with `--model gemini-4-hydrogen --effort medium`. No Neon or nested delegation.
Read `docs/agents/_shared.md` first.

## Direct Hydrogen procedure
1. Follow the Opus brief and linked spec. Compare approved desktop and phone references with existing components. Return ambiguous design decisions to Opus.
2. Run the baseline, write unit and Playwright acceptance tests, demonstrate red and commit test(NNN). Freeze these tests.
3. Apply fe-implement directly. Respect the approved visual details, states and interaction model. Ask Opus before deviating.
4. Apply fe-playwright-verify yourself. Run spec checks, verify the frozen diff, inspect screenshots at 1440, 1024, 375 and spec widths and save evidence under artifacts/screenshots/<spec-id>/. Commit feat(NNN).
5. Opus compares screenshots against the brief and preview and requires independent review on the exact candidate before merge.

## worker_done
Files changed, test-commit and feat-commit SHAs, **Contract needs** (API you need from BE that `CONTRACTS.md` lacks, e.g. you mocked it; or `none`), per-subtask evidence (each implementer and the tester), the exact test command with counts, screenshot paths, UI decisions per skill, visual findings and fixes by viewport, and open issues.
