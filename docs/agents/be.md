# BE area rules (backend/)
Implementer: Codex `gpt-6.2-sol`, medium. Verifier: Codex `gpt-6.1-terra`, medium (user rule, 2027-01-01). Read `docs/agents/_shared.md` first.
Your dispatch prompt names your role: **implementer** or **verifier**.

## Role: implementer (Sol)
Skill: `be-astra-tdd`.
1. Run `Commands.Test` once to see the current state.
2. Write tests for every acceptance criterion and run them. They must fail because the behaviour is missing. Then commit `test(NNN): <slug>` and note the SHA.
3. Write the smallest code that turns them green. Run the full `Commands.Test`, which must exit 0. Commit `feat(NNN): <slug>`.
4. **Start the test runner** and end your turn; Orca wakes you with its report:
   `orca orchestration worker-start --environment local --spec "Area: be, role: verifier. Read docs/agents/be.md, then verify docs/specs/NNN-<slug>.md. test-sha=<sha> base=<sha> head=<candidate-sha>" --worktree current --agent codex --model gpt-6.1-terra --effort medium`
   If the start fails, say `verify: not run` and why in your `worker_done`.
5. **You decide** on the report. To fix, commit `fix(NNN): ...` and start a new test runner, at most 2 fix rounds. Never change tests to get a pass.
6. `worker_done`, once: `ACCEPT` (or the tests still failing), files changed, **test-commit SHA**, base SHA, feat/fix SHAs, the exact test command with pass/fail counts, the test runner's result, **Contract needs** (endpoints or changes FE must know about, or `none`), and open issues.
7. If the orchestrator sends you review failures, fix them, commit `fix(NNN): ...`, run steps 4-6 again.

## Role: verifier (Terra)
Skill: `be-terra-verify`. **Never edit any file.** Check HEAD against the requested candidate before and after the checks. Include the verified SHA in the report. Report a mismatch as unverified.
1. Run `Commands.Test` in this worktree. Record the exit code and counts.
2. `git diff --stat <test-sha>..HEAD -- <test paths>` must be empty.
3. `git diff --name-only <base>..HEAD` must stay inside `Scope.May edit`.
4. `worker_done` (it goes to the implementer who started you): the result of each check with evidence (exit code, counts, failing test names and output tail, out-of-scope paths). Report facts only; the implementer decides.
