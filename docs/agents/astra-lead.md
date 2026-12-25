# Codex flow: Astra leads, Sol builds (user rule, 2026-12-25)
Backup flow for when Claude is out or the user starts it. It replaces every Opus role. Only one lead works at a time: Claude Opus or Astra, never both.

| Step | Who | How |
|---|---|---|
| Lead: plan, spec, design note, decisions, merge | `gpt-6.3-astra`, medium | the session the user starts |
| Tests, code, test run (BE and FE) | `gpt-6.2-sol`, medium | Orca worker, one worktree per spec |
| Review | `gpt-6.3-astra`, medium | a **new** Orca worker in that worktree, never the lead's own session |

## Start (user)
In an Orca terminal, in the worktree that has the orchestrator branch (`git config factory.orchestratorBranch`) checked out:
`codex -m gpt-6.3-astra -c model_reasoning_effort=medium "You are the lead. Follow docs/agents/astra-lead.md."`

## Lead procedure
1. Read `docs/memory/HANDOFF.md` first, then only what the next task needs. `git status` and `git log -5` must match its "State"; if a merge or a change by someone else is half done, ask the user.
2. Take tasks from `HANDOFF.md` in their order. Nothing outside that list, and nothing from `docs/memory/IDEAS.md`, without the user's yes in the chat.
3. **Spec.** If the task has none, write it as `.claude/agents/spec-writer.md` says (from `docs/specs/TEMPLATE.md`; commit `spec(NNN)`). For UI, add a design note of at most 60 lines to the spec: layout at 1440, 1024 and 375, states, focus order, races, case -> test. Check it against the code of today; the code and `CONTRACTS.md` win on facts.
4. **Build.** One Sol worker does everything for its spec:
   ```
   orca orchestration run-create --objective "<goal>"
   orca orchestration task-create --spec "Area: <be|fe>, role: implementer (Codex flow). Read docs/agents/astra-lead.md section Sol, then implement docs/specs/NNN-<slug>.md"
   orca orchestration worker-start --environment local --task <id> --worktree new-child --name NNN-<slug> --base-branch "$(git branch --show-current)" --agent codex --model gpt-6.2-sol --effort medium
   ```
   Independent specs run at the same time; the frontend specs left touch the same files, so they run one after another. After starting, end the turn; Orca wakes you. Never poll.
5. **Review.** Start a new Astra worker in the spec's worktree (`--worktree path:<abs> --agent codex --model gpt-6.3-astra --effort medium`): "Role: reviewer. Follow .claude/agents/reviewer.md with the limits of 'Review' below. spec= worktree= base= test-sha=". It changes no files. On FAIL send its fixes to the Sol worker (`orca orchestration send --to dispatch:<id>`); then only the fix is checked. After 2 FAIL rounds ask the user.
6. **Merge.** You do what `.claude/agents/shipper.md` says for `step=ship`, on the orchestrator branch, with `git merge --no-ff`. Passed branches go in together, then a Sol worker runs the full suites once on the result; all failures are repaired in one round.
7. **Live check** (`step=integrate`): real frontend against the real backend, own ports, own local database. An insight counts only when all its specs are merged and its flow passed live.
8. After every step update `HANDOFF.md` (state, next task) and `STATUS.md`, and commit. Someone else must be able to go on from there.

## Review
One round. Read the diff, check scope and test integrity, run typecheck, lint and the spec's own tests, try the main flow once. FAIL only for data loss, a leak of personal data, a security hole, a broken main flow, or a missing behaviour of the spec; the rest goes under "Later". Look hardest at the faults found again and again here:
- an older load overwrites the answer of an action (await `cancelQueries`, write the answer, invalidate the same list, reload after every error);
- the page shows an assumed answer before the server's;
- code inside a transaction that uses the pool instead of `tx` (it hangs the whole server);
- a sign that someone is suspended, was removed or asked anonymously;
- a test that cannot fail.

## Sol (implementer and tester)
Follow `docs/agents/_shared.md` and your area file (`be.md` or `fe.md`), with these changes:
- You write the tests, the code and run the tests yourself. No Terra, no swarm, no subagents that edit.
- In this flow a Codex worker may edit `frontend/` when the spec's `area` is `fe`. The design is in the spec: do not design again. Colours, sizes and components come from `frontend/docs/style-guide.md`.
- `npm ci` at the repo root first. Commit per piece: `test(NNN)` red, then `feat(NNN)`, by path names; never `add -A`, amend, stash, reset or `--no-verify`.
- Run only the spec's tests, the tests of files you changed, typecheck and lint. Several test files, builds and e2e go through `scripts/heavy.sh` (whole suites, builds, e2e with `HEAVY_ALONE=1`); beside other work use `--maxWorkers=2`. An e2e filter is a file path (`e2e/<name>.spec.ts`).
- UI: screenshots at 1440, 1024 and 375 in `artifacts/screenshots/NNN/`; look at each and correct what is cramped, uneven or empty.
- `worker_done`: SHAs, results with counts, every case without a test, departures, contract needs, what is left.

## Always
- Never read a `.env` file. Never touch a remote database: `backend/.env` points to it, so pass local `DATABASE_URL`, `REDIS_URL`, `TEST_DATABASE_URL` and `TEST_REDIS_URL` explicitly. Backend tests **flush** their Redis database: use 5 to 10 or 15, never 12, 13 or 14.
- Push or open a pull request only when the user asks. Ports 3100 and 4100 belong to the user's demo.
- Codex out of quota: commit `wip(NNN)`, write the state into `HANDOFF.md`, stop, and tell the user.
