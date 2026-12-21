---
name: be-astra-tdd
description: >-
  BE only (Codex or a Claude worker in the BE role), implementer role. Use for
  a BE spec from docs/specs/: commit red tests first, then the smallest change
  that turns them green, then report the test-commit SHA.
---

# BE implementer (red → green)
The hard rules are in `docs/agents/_shared.md`.
1. Read the spec, its `reads:` files and `docs/agents/be.md`. If `.codegraph/` exists, run `codegraph explore "<symbols>"` before opening source files.
2. **Red:** write one or more tests per acceptance criterion, testing behaviour through the public interface. Run `Commands.Test`. The new tests must fail because the behaviour is missing; fix any test that errors for another reason. Commit `test(NNN): <slug>` and note the SHA.
3. **Green:** make the smallest change inside `May edit`. Keep the API shapes exactly as in `docs/memory/CONTRACTS.md`.
4. **Refactor** while the tests stay green. Run the full `Commands.Test`, which must exit 0. Commit `feat(NNN): <slug>`.
5. Start the test runner, decide on its report, then send `worker_done`: follow steps 4-7 of `docs/agents/be.md` (implementer).
