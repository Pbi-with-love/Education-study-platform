---
name: fe-implement
description: >-
  FE only (Antigravity implementer subagent, or a Claude worker in the FE
  role). Makes the lead's already-committed failing tests pass with the
  smallest clean change, inside the assigned files only.
---

# FE implement (green + refactor)

## Rules
- Tests from the lead's `test(NNN)` commit are READ-ONLY.
- Edit only the `May edit` paths you were given.
- Make the smallest change that passes. No extra features, options, abstractions or dependencies.
- If `.codegraph/` exists, run `codegraph explore "<symbols>"` before opening files.

## Steps
1. Run the assigned tests and read why they fail.
2. **Green:** write the simplest code that passes. For visual work, also follow `fe-design`.
3. Extra behaviour needs a new test first, in a new file inside `May edit`.
4. **Refactor** while the tests stay green, then run the full `Commands.Test`.

## Output to the lead (post on the swarm message board)
The files you changed, the exact test command with its pass/fail counts, and any assumptions.
