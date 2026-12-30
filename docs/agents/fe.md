# FE area rules (frontend/)
Default agent: Antigravity (Neon medium lead and designer, Hydrogen medium implementers). A Claude worker given the FE role follows the same rules, doing the subtasks itself. Read `docs/agents/_shared.md` first.

## Lead procedure
Skill: `fe-neon-orchestrator`.
1. Run `Commands.Test` once to see the current state.
2. **Tests first:** write tests for every acceptance criterion (unit tests, plus Playwright specs for UI flows if the spec lists them). Confirm they are red, then commit `test(NNN): <slug>` and note the SHA.
3. **Design (you, the lead).** Before any UI implementation, apply the four required skills and relevant specialist skills in `fe-design`. Send the design decisions and acceptance checks to Hydrogen and the tester. Keep design notes in the brief and report within the assigned scope.
4. **Swarm (always, after design).** Open `/swarm`. You coordinate and do not write UI code. Add one implementer worker per disjoint file set (a small spec gets exactly one, at most 3 at a time), each with `model: gemini-4-hydrogen-medium`, the `fe-implement` skill and your design notes in its brief. Coordinate through the swarm message board. Workspace mode `share` for disjoint files, `branch` only if build outputs clash (then merge the branches into your worktree). Run the full test suite only after you have gathered their work. A Claude worker in the FE role does the subtasks itself.
5. **Tester:** after the implementers finish, run `fe-playwright-verify`. If the BE this spec needs is not in your worktree yet, report the Playwright step as `pending: BE not merged`; the active lead arranges it at the Integrate step. It is not a failure. The tester runs the full suite plus the `playwright-cli` flows, with screenshots in `artifacts/screenshots/<spec-id>/`.
6. **Gate (you, not a subagent):** re-run `Commands.Test` (must exit 0); `git diff --stat <test-sha>..HEAD -- <test paths>` is empty; the diff stays inside `May edit`; for UI, open the screenshots at 1440, 1024 and 375 and apply the visual checks in `fe-design`. Record outstanding checks if BE is pending. On a failure, send it back to the subagent, at most 2 rounds.
7. Commit `feat(NNN): <slug>`.

## worker_done
Files changed, test-commit and feat-commit SHAs, **Contract needs** (API you need from BE that `CONTRACTS.md` lacks, e.g. you mocked it; or `none`), per-subtask evidence (each implementer and the tester), the exact test command with counts, screenshot paths, UI decisions per skill, visual findings and fixes by viewport, and open issues.
