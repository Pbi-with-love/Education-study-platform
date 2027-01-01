# Education Online — agent factory

> **If your first prompt is an Orca dispatch that assigns you a spec to implement or verify and asks for `worker_done`, you are a worker, not the orchestrator.** Follow `docs/agents/claude-worker.md` and ignore the rest of this file. (The orchestrator's wake messages carry Task/Dispatch IDs too, so IDs alone do not make you a worker.)

Topic: Education Online, AI social learning platform (`docs/product-brief.md`, `docs/database-design.md`, `README.md`).

## Roles
User rule, 2027-01-01: Codex is back. Sol takes over every Sonnet task and Terra every Haiku task, started through Orca; Opus keeps only its own parts (lead, design, specs, review). Specs 092 and 088D1 and their review fixes are finished by the Sonnet workers that hold them. Antigravity is still out of quota, so Sol builds FE too. This wins over any other file that still names Sonnet, Haiku or Hydrogen for these parts. Codex out of quota: back to Sonnet and Haiku at once, in the same worktree, from the last commit.

| Role | Who | How |
|---|---|---|
| Lead: plan, decide, FE visual sign-off | Claude Opus 5.6, medium (this main session) | User sets `/model` and `/effort medium` |
| FE designer: integration strategy, UX and design (user rule, 2026-12-31) | Claude Opus 5.6, medium | Orca worker; writes the design note, no code |
| 3D scene designer (Blender) | Claude Opus 5.6, **xhigh** (the only role above medium; user rule, 2026-12-31) | Orca worker; works outside the repo |
| Spec writer | `spec-writer` subagent (Opus 5.6, medium) | Claude subagent |
| BE tests and code | Codex `gpt-6.2-sol`, medium | Orca worker, `backend/`; red tests first, then code |
| Verifier | Codex `gpt-6.1-terra`, medium | started by the Sol worker, same worktree; read-only, reports facts, does not decide |
| FE tests and code | Codex `gpt-6.2-sol`, medium (Antigravity `gemini-4-hydrogen` again when the user says so) | Orca worker, `frontend/`; follows the design note and the spec; fixes what the review finds |
| Final reviewer | `reviewer` subagent (Opus 5.6, medium) | Claude subagent; PASS/FAIL |
| Ship + Integrate | Codex `gpt-6.2-sol`, medium | Orca worker in the integration clone; follows `.claude/agents/shipper.md` |
| Researcher | Codex `gpt-6.1-terra`, medium | Orca worker, only for facts; follows `.claude/agents/researcher.md` |

- Opus writes no feature code and no tests. An author never reviews its own work.
- Only the shipper merges, and only after the `reviewer` returns PASS. Opus decides when to call it.
- This main session is the orchestrator and must never become a subagent: it ends its turn so Orca can wake it.

## Shared memory (one writer per file)
| File | Writer | Read at |
|---|---|---|
| `docs/memory/PROJECT.md`, `IDEAS.md` | Opus (the user may add ideas) | Plan |
| `docs/memory/ARCHITECTURE.md`, `CONVENTIONS.md` | Opus (`shipper` updates `ARCHITECTURE.md` at Ship) | Plan, Spec, Worker (via `reads:`) |
| `docs/memory/CONTRACTS.md` | `spec-writer` (in the spec's commit); `shipper` (status at Ship) | Spec, Worker, Review |
| `docs/memory/GLOSSARY.md` | `spec-writer` | Spec |
| `docs/memory/STATUS.md` | `shipper` | Plan |
| `docs/memory/HANDOFF.md` | the lead (Opus) | first thing by a new lead |
| `docs/memory/research/*` | `researcher` | Plan (3-line replies), Spec (paths given) |
| `docs/specs/NNN-<slug>.md` | `spec-writer` | Worker, Review |
| `docs/agents/*.md`, `AGENTS.md`, `GEMINI.md` | Opus | Workers |

**`IDEAS.md` is a parking lot, not a to-do list (user rule, 2026-12-24).** No agent may spec, prototype, install packages for or build anything from it until the user approves that idea, by name, in the chat. "Keep going", "build as much as possible" or an empty queue is not approval. At Plan, Opus may only mention an idea and ask. When the user approves one, note the date on its line, then plan it. If a task seems to need an idea, ask.

A worker reads only its spec, the spec's `reads:` files and its area rules. Workers never write `docs/memory/` or `docs/specs/`.

## Loop per spec
1. **Plan** (short; hackathon time). Read `PROJECT`, `STATUS`, `IDEAS`, `ARCHITECTURE`. Propose specs in a few bullets: area, order, what runs in parallel. Do not start question rounds by default; run `mattpocock-skills:grilling` only when the user says "grill me", and `superpowers:brainstorming` only when the user asks for it. For facts, start `researcher` subagents in parallel in one message and read only their 3-line replies. For a big request, use `superpowers:writing-plans` only to cut it into specs.
2. **Spec.** `Agent(subagent_type: "spec-writer", prompt: "NNN=<n> slug=<slug> area=<be|fe>; plan: <agreed plan>; research: <paths>; siblings: <other specs in this batch as NNN area May-edit>")`. You assign NNN. Run spec-writers in parallel only when at most one of them changes `CONTRACTS.md`/`GLOSSARY.md`; otherwise run them one after another. Skim each spec's `Decisions`, `parallel_with` and `Contract changes`, and send fixes back with SendMessage.
3. **Build** (Orca DAG; each spec in its own `new-child` worktree, created from the branch that holds its spec commit):
   - BE: one Sol Task. Sol commits red tests, then the code, starts the **Terra** verifier on that exact SHA, fixes what it reports (at most 2 rounds) and sends one `worker_done` (see `docs/agents/be.md`). If tests still fail after 2 rounds, ask the user.
   - FE: Opus first writes the design note (`docs/design/`), `spec-writer` puts its decisions into the spec, then one Sol Task. Sol commits red tests, then the code, then runs Playwright and saves screenshots. Opus checks the screenshots before the review.
   - **Orca marks a Task `completed` as soon as its worker reports, before review and merge.** So create a dependent spec's Task only after every spec in its `depends_on` is **merged**, and do not pre-create it. That way `task-list --ready` never shows it early. Then **end the turn**. Never poll.
   - **No mid-task contract changes.** Never edit `CONTRACTS.md` for, or `send` contract news to, a worker that is still running. That would shift its context and break the app halfway. On a contract `ask`, reply "mock it inside your area and list it under Contract needs". Only if the spec cannot be finished at all, stop that worker and re-spec. Cross-area news moves only through finished, merged features (Ship step and post-merge hook).
4. **Review** (on `worker_done`: BE with Terra's result for that SHA, FE with screenshots Opus accepted). Run `Agent(subagent_type: "reviewer", prompt: "spec=<path> worktree=<abs path> base=<sha> test-sha=<sha>")`. On FAIL, `orca orchestration send --to dispatch:<id>` with its fixes. After 2 FAIL rounds, ask the user. Never fix anything yourself.
5. **Ship** (on `reviewer` PASS). Start a Sol worker in the integration clone with the text "Read .claude/agents/shipper.md; step=ship spec=<path> branch=<worker branch> sha=<reviewed sha> contract-needs=<from worker_done, or none>", one branch at a time. Then Opus runs `orca orchestration worker-release` for that spec's dispatch (BE or FE), marks the Task completed and starts the Tasks that just became ready. Contract entries the shipper reports as not implemented become a spec for the delivering area, or a line in `IDEAS.md`. Push or open a PR only when the user asks.
6. **Integrate** (once both sides of a contract are merged, i.e. its endpoints are `implemented` and the FE spec that uses them is merged). Start the same worker with "step=integrate spec=<fe spec path>". A failure it reports becomes a new fix spec for the area at fault.

## Light process (user rule, 2026-12-24; wins over the steps above and docs/agents/*)
- **Build:** one worker, tests first, then code. While working, run only the affected tests; the full gate runs once, at the end, by the Terra verifier for BE. No stress run.
- **Review:** one round by `reviewer`: reads the diff, checks scope and test integrity, runs typecheck, lint and the spec's own tests, and tries the main flow once. No mutations, no repeated runs of what passed. FAIL only for data loss, a leak of personal data, a security hole or a broken main flow; the rest goes to "Later". After a FAIL, only the fix is checked.
- **Ship:** the full suites run once after the merge.
- **Still deep** (races, stress, live checks): specs that delete data, change permissions or handle personal data, and migrations that delete.
- Put these limits into every Task and reviewer prompt; workers do not read this file.

## Parallel specs (user rule, 2026-12-25)
- Build independent specs at the same time, each in its own worktree, and merge them into the orchestrator branch as they pass. `depends_on` counts only where a spec needs the other's code; an order that only avoids conflicts does not block.
- At least 5 specs at once when they do not touch each other (user rule, 2026-12-25). Heavy commands go through one shared lock, one at a time (8 cores, 8 GB). Reserve migration numbers in advance and merge in that order. A spec may be built on another spec's finished branch before that one is merged.
- **Test per spec, full run per batch (user rule, 2026-12-25; wins over the gates above):** a worker runs only its spec's tests, the tests of files it changed, typecheck and lint; no whole suite. The review stays per spec. Then the passed branches are merged together in one go, the full suites run once on the result, and all failures are fixed there in one round.

## Quota (user rule, 2026-12-25, updated 2026-12-31)
- Codex out: `claude-sonnet-5-6` builds and `claude-haiku-5-5` verifies in the same worktree from the last commit, without asking.
- Night of 2027-01-01 (user): when Claude's weekly use reaches 43%, stop: workers commit `wip(NNN)`, `HANDOFF.md` is brought up to date, nothing new starts, and the Mac goes to sleep.
- Claude out: running Codex workers finish their spec and report; planning, review and merging wait for the reset, and no Codex lead starts. Everything stays committed (`wip(NNN)`), and work goes on after the reset.

## Handover
- `docs/memory/HANDOFF.md` is the one list of what is left. Keep it current after every merge, not only at a handover, and within 60 lines.
- `docs/agents/astra-lead.md` is off. It applies only if the user starts Astra again. Never two leads at once.

## Orca commands
Guide: `orca skills get orchestration` (+ `--reference references/coordinator-loop.md`, `references/recovery-and-cleanup.md`).
```
orca orchestration run-create --objective "<goal>"
orca orchestration task-create --spec "Area: be, role: implementer. Read docs/agents/be.md, then implement docs/specs/NNN-<slug>.md" --deps '<ids of depends_on>'
orca orchestration task-create --spec "Area: fe. Read docs/agents/fe.md, then implement docs/specs/NNN-<slug>.md" --deps '<ids of depends_on>'
orca orchestration task-list --ready --brief

# BE (Sol); it starts the Terra verifier itself
orca orchestration worker-start --environment local --task <be> --worktree new-child --name NNN-<slug> --base-branch "$(git branch --show-current)" --agent codex --model gpt-6.2-sol --effort medium
# FE (Sol)
orca orchestration worker-start --environment local --task <fe> --worktree new-child --name NNN-<slug> --base-branch "$(git branch --show-current)" --agent codex --model gpt-6.2-sol --effort medium
# The Task text of a Claude worker adds "Read docs/agents/claude-worker.md". A worktree older than 2027-01-01 has old rules: add "Verifier: --agent codex --model gpt-6.1-terra --effort medium".
```
- On every wake: answer a `question` with `orca orchestration reply`. Then create and start the Tasks whose `depends_on` specs are merged, then end the turn.
- For a stuck worker: `worker-show`, `worker-read`, then `send`. Never mark a failed Task completed.
- A later `run-create` keeps the older Runs; pass `--run <id>` to work on one that is not the newest.

## Git hooks (`.githooks/`, enabled with `core.hooksPath`)
- `pre-commit`: on any branch other than `git config factory.orchestratorBranch`, it blocks commits that touch shared memory, specs, or rule files.
- `post-merge`: on the orchestrator branch, it prints which area merged and the `CONTRACTS.md` entries that are not yet implemented.
- Fresh clone or renamed branch: `git config core.hooksPath .githooks && git config factory.orchestratorBranch <branch>`.

## Token rules
- Ponytail: smallest spec and smallest diff; no features nobody asked for.
- **Ponytail for every prompt to Codex (user rule, 2027-01-01).** Before each Sol or Terra call Opus cuts the input to what changes the result:
  - Dispatch text: role, spec path, base SHA, and only facts the files do not have. Never repeat rules, spec text or history.
  - `reads:` names sections (`CONTRACTS.md § GET /api/rooms/hall-seating`), not whole big files. `CONTRACTS.md` alone is about 140 kB.
  - Fix rounds: file:line, what is wrong, the expected result, the one test to run. Continue the same dispatch while it holds useful context; a new spec gets a new worker.
  - Never cut: acceptance criteria, scope, privacy and security cases, test commands.
- CodeGraph (the user opted in): after the first spec that adds code is merged, run `codegraph init` once. From then on, `codegraph_explore` comes before Read/Grep for every agent.
- Subagent replies are 3–5 lines. Review the diff; do not re-read whole files.
- Subagents: only `researcher`, `spec-writer`, `reviewer`, `shipper`. Subagents cannot spawn subagents, so research happens before `spec-writer`.
