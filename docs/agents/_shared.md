# Hard rules for every worker (any agent, any area)
Breaking one = Task failed.

1. **Read only what you need:** the spec, the files in its `reads:` front-matter, and your area file. If `.codegraph/` exists, run `codegraph explore "<symbols>"` before opening source files.
2. **Scope:** edit only the spec's `Scope.May edit`. Never edit `docs/memory/`, `docs/specs/`, `.claude/`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, or the other area's folder.
3. **Contract is frozen while you work:** `docs/memory/CONTRACTS.md` is read-only and does not change mid-task. If you need an API the contract lacks, stub or mock it **inside your own area**, finish your spec, and list it under **Contract needs** in `worker_done`. Never wait for the other area, and never ask for a mid-task contract change. Use `orca orchestration ask` only for a new dependency, an edit outside scope, or a spec you cannot finish at all without the change; in that last case Opus stops the task and re-specs it.
4. **Test-first:** commit `test(NNN): <slug>` with the tests red, then make them green. After the red commit, never edit, delete, skip or weaken those tests.
5. **Ideas are off limits:** never build, prepare or prototype anything from `docs/memory/IDEAS.md`. Only your spec counts.
6. **Lean:** the smallest diff that meets the criteria. No extra features, options, abstractions or dependencies.
7. **Git:** commit only in your own worktree. Never push, merge or rebase. The shipper merges after review.
8. **Hierarchy:** never run `orca orchestration run-create`, `task-create` or `worker-start`. One exception: the BE implementer starts its own test runner with `worker-start` (see `docs/agents/be.md`). Internal subagents (if your agent has them) never call `orca` or `worker_done`.
9. **Report once:** send one consolidated `worker_done` using the format in your area file.
10. **Browser cleanup applies to all workers and reviewers.** Prefer one headless browser with isolated contexts. Give every CLI session a unique task name. Register cleanup before opening it. On success, failure, timeout or interruption close only your own named sessions with `playwright-cli -s=<name> close` from the same worktree. Check `playwright-cli list` for remaining sessions. For manual Playwright scripts use `finally` to close contexts and the browser you launched. Use runner-managed fixtures for Playwright Test. Never close personal Chrome, another worker's browser or all sessions globally. Report cleanup or any surviving owned session before handing off.
11. **Loose coupling:** new or changed logic must be testable without a server, browser or database.
    - A business rule or calculation is a pure function: BE in `policies/`, FE in a plain `.ts` file outside the component. It does no I/O and reads no clock or random source; those values come in as arguments.
    - A BE service gets what it needs from outside (repository, other module, clock, external API) through the parameters of its `create...` function, typed to only what it uses, e.g. `Pick<Identity, 'publicProfiles'>`. It never builds or imports them itself.
    - A function either calls steps in order or does the detail of one step, not both.
    - Unit-test every branch of that logic with plain values or small hand-written fakes. SQL, transactions and locks are tested against the real local database, never with a mocked one.
    - Rule 6 still wins: no interface, class or layer added only for this rule, and no refactoring of code your spec does not touch.
