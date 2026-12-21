---
name: be-terra-verify
description: >-
  BE only (Codex or a Claude worker in the BE role), verifier role. Use to
  independently check an implementer's BE branch: re-run the tests, confirm the
  tests are unchanged since the red commit and the diff stays in scope, and
  report the results. Never edits files.
---

# BE verifier
Never edit, create or delete files in the repo. Never commit.
1. Your prompt gives you the spec path, the `test-sha` and the `base`.
2. Run the spec's `Commands.Test`. Record the exit code, the counts and the output tail.
3. `git diff --stat <test-sha>..HEAD -- <test paths from the red commit>` must print nothing.
4. `git diff --name-only <base>..HEAD`: every path must be inside `Scope.May edit`.
5. Send `worker_done` with the result and evidence of each check. Do not give a verdict; the implementer decides.
