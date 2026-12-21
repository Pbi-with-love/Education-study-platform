---
area: be | fe
depends_on: []
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md]
---

# Spec NNN: <title>

## Goal
<one or two sentences>

## Acceptance criteria
- [ ] ...

## Decisions (Opus's call, override if wrong)
- <decision> — <why, or research file>

## Scope
- May edit: <paths>
- Must not touch: <paths>

## Tests (written test-first by the area worker)
Worker commits `test(NNN)` red first; tests are read-only after that commit.
- <test file paths>
- Runner setup (only if missing): <config file / dev dependency>

## Contract changes
- <endpoints added/changed in docs/memory/CONTRACTS.md by this spec, or none>

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, schema changes, edits outside scope, a test or contract that looks wrong
- Never: edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- ...

## Commands
- Test: `<cmd>`
- Run: `<cmd>`

## Playwright
UI flows to verify with `playwright-cli` (omit if no UI). Screenshots go to `artifacts/screenshots/<spec-id>/`.
1. <url> -> <action> -> <expected>

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Playwright screenshots/paths (if UI)
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
