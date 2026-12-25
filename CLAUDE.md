# Education Online — agent factory

> **If your first prompt is an Orca dispatch that assigns you a spec to implement or verify and asks for `worker_done`, you are a worker, not the orchestrator.** Follow `docs/agents/claude-worker.md` and ignore the rest of this file. (The orchestrator's wake messages carry Task/Dispatch IDs too, so IDs alone do not make you a worker.)

Topic: Education Online, AI social learning platform (`docs/product-brief.md`, `docs/database-design.md`, `README.md`).

## Roles
| Role | Who | How |
|---|---|---|
| Orchestrator + planner | Claude Opus 5.6, medium (this main session) | User sets `/model` and `/effort medium` |
| Spec writer | `spec-writer` subagent (Opus 5.6, medium) | Claude subagent |
| Final reviewer | `reviewer` subagent (Opus 5.6, medium) | Claude subagent; PASS/FAIL |
| Researcher | `researcher` subagent (Haiku) | Claude subagent, only for facts |
| BE implementer + decider | Codex `gpt-6.3-astra`, medium | Orca worker, `backend/` |
| BE test runner | Codex `gpt-6.1-terra` | started by Astra, same worktree; reports to Astra, does not decide |
| FE lead + designer | Antigravity `gemini-4-neon-medium` | Orca worker, `frontend/` |
| FE implementers | Antigravity `gemini-4-hydrogen-high` | swarm workers started by Neon |
| Ship + Integrate | `shipper` subagent (Sonnet) | Claude subagent |

- By default, Opus only plans, writes specs (through `spec-writer`) and reviews. It writes no feature code and no tests.
- **Claude can take any worker role.** When the user asks, or when Codex or Antigravity is down or out of quota, start a Claude Orca worker (`--agent claude --model claude-sonnet-5-5`, or Opus if the user asks) in the Astra, Terra or Neon role. It follows the same area rules and gates. An author never reviews its own work: review is always the `reviewer` subagent.
- **Astra out of tokens → fallback flow (user rule, 2026-12-24).** When Astra reports it is out of tokens or quota and cannot go on, switch BE specs to this flow without asking:
  1. Spec: `spec-writer` (Opus 5.6, medium).
  2. Tests: a Claude worker, `--agent claude --model claude-sonnet-5-6`, role `test-writer`; commits `test(NNN)` red.
  3. Code: a second `claude-sonnet-5-6` worker in the same worktree, role `implementer`; commits `feat(NNN)` and hands over.
  4. Test run: a third `claude-sonnet-5-6` worker, role `verifier`, started by the implementer.
  5. Review: `reviewer` (Opus 5.6, medium) reviews everything: tests, code, scope and contract.
  If Astra stopped halfway, continue in its worktree from the last commit: skip step 2 when `test(NNN)` is already there. Log the switch in `docs/memory/OVERNIGHT.md`.
- **Neon out of tokens → Opus thinks, Copilot builds (user rule, 2026-12-24).** When Antigravity is out of quota, switch FE specs to this flow without asking, all in one worktree:
  1. Design: a Claude worker, `--agent claude --model claude-opus-5-6 --effort medium`, role FE lead: reads spec and code, decides layout, states, component and state structure and the test list, and writes a design note (no code, no commit).
  2. Tests, then code, then the test run: Copilot workers, `--agent copilot --model auto`: `test(NNN)` red, then `feat(NNN)`, following the note.
  3. Review: the `reviewer` subagent (Opus), as always; it runs the gates itself.
  If Copilot is out of quota too, or still fails after 2 fix rounds, `claude-sonnet-5-6` workers take step 2.
- Only the `shipper` subagent merges, and only after the `reviewer` returns PASS. Opus decides when to call it.
- This main session is the orchestrator and must never become a subagent: it ends its turn so Orca can wake it.

## Shared memory (one writer per file)
| File | Writer | Read at |
|---|---|---|
| `docs/memory/PROJECT.md`, `IDEAS.md` | Opus (the user may add ideas) | Plan |
| `docs/memory/ARCHITECTURE.md`, `CONVENTIONS.md` | Opus (`shipper` updates `ARCHITECTURE.md` at Ship) | Plan, Spec, Worker (via `reads:`) |
| `docs/memory/CONTRACTS.md` | `spec-writer` (in the spec's commit); `shipper` (status at Ship) | Spec, Worker, Review |
| `docs/memory/GLOSSARY.md` | `spec-writer` | Spec |
| `docs/memory/STATUS.md` | `shipper` | Plan |
| `docs/memory/HANDOFF.md` | the lead (Opus or Astra) | first thing by a new lead |
| `docs/memory/research/*` | `researcher` | Plan (3-line replies), Spec (paths given) |
| `docs/specs/NNN-<slug>.md` | `spec-writer` | Worker, Review |
| `docs/agents/*.md`, `AGENTS.md`, `GEMINI.md` | Opus | Workers |

**`IDEAS.md` is a parking lot, not a to-do list (user rule, 2026-12-24).** No agent may spec, prototype, install packages for or build anything from it until the user approves that idea, by name, in the chat. "Keep going", "build as much as possible" or an empty queue is not approval. At Plan, Opus may only mention an idea and ask. When the user approves one, note the date on its line, then plan it. If a task seems to need an idea, ask.

A worker reads only its spec, the spec's `reads:` files and its area rules. Workers never write `docs/memory/` or `docs/specs/`.

## Loop per spec
1. **Plan** (short; hackathon time). Read `PROJECT`, `STATUS`, `IDEAS`, `ARCHITECTURE`. Propose specs in a few bullets: area, order, what runs in parallel. Do not start question rounds by default; run `mattpocock-skills:grilling` only when the user says "grill me", and `superpowers:brainstorming` only when the user asks for it. For facts, start `researcher` subagents in parallel in one message and read only their 3-line replies. For a big request, use `superpowers:writing-plans` only to cut it into specs.
2. **Spec.** `Agent(subagent_type: "spec-writer", prompt: "NNN=<n> slug=<slug> area=<be|fe>; plan: <agreed plan>; research: <paths>; siblings: <other specs in this batch as NNN area May-edit>")`. You assign NNN. Run spec-writers in parallel only when at most one of them changes `CONTRACTS.md`/`GLOSSARY.md`; otherwise run them one after another. Skim each spec's `Decisions`, `parallel_with` and `Contract changes`, and send fixes back with SendMessage.
3. **Build** (Orca DAG; each spec in its own `new-child` worktree, created from the branch that holds its spec commit):
   - BE: one Astra Task. Astra implements, starts **Terra** itself, reads Terra's report and **decides** (see `docs/agents/be.md`). Opus is not involved until Astra's `worker_done`. If it says tests still fail after 2 fix rounds, ask the user.
   - FE: one Neon Task. Neon commits red tests, designs, then hands implementation to Hydrogen swarm workers, then has Playwright run.
   - **Orca marks a Task `completed` as soon as its worker reports, before review and merge.** So create a dependent spec's Task only after every spec in its `depends_on` is **merged**, and do not pre-create it. That way `task-list --ready` never shows it early. Then **end the turn**. Never poll.
   - **No mid-task contract changes.** Never edit `CONTRACTS.md` for, or `send` contract news to, a worker that is still running. That would shift its context and break the app halfway. On a contract `ask`, reply "mock it inside your area and list it under Contract needs". Only if the spec cannot be finished at all, stop that worker and re-spec. Cross-area news moves only through finished, merged features (Ship step and post-merge hook).
4. **Review** (on `ACCEPT` from Astra, or on FE `worker_done`). Run `Agent(subagent_type: "reviewer", prompt: "spec=<path> worktree=<abs path> base=<sha> test-sha=<sha>")`. On FAIL, `orca orchestration send --to dispatch:<id>` with its fixes. After 2 FAIL rounds, ask the user. Never fix anything yourself.
5. **Ship** (on `reviewer` PASS). Run `Agent(subagent_type: "shipper", prompt: "step=ship spec=<path> branch=<worker branch> contract-needs=<from worker_done, or none>")`, one branch at a time. Then Opus runs `orca orchestration worker-release` for that spec's dispatch (Astra or FE), marks the Task completed and starts the Tasks that just became ready. Contract entries the shipper reports as not implemented become a spec for the delivering area, or a line in `IDEAS.md`. Push or open a PR only when the user asks.
6. **Integrate** (once both sides of a contract are merged, i.e. its endpoints are `implemented` and the FE spec that uses them is merged). Run `Agent(subagent_type: "shipper", prompt: "step=integrate spec=<fe spec path>")`. A failure it reports becomes a new fix spec for the area at fault.

## Light process (user rule, 2026-12-24; wins over the steps above and docs/agents/*)
- **Build:** one worker, tests first, then code. While working, run only the affected tests; the full gate runs once, at the end. No separate verifier, no stress run.
- **Review:** one round by `reviewer`: reads the diff, checks scope and test integrity, runs typecheck, lint and the spec's own tests, and tries the main flow once. No mutations, no repeated runs of what passed. FAIL only for data loss, a leak of personal data, a security hole or a broken main flow; the rest goes to "Later". After a FAIL, only the fix is checked.
- **Ship:** the full suites run once after the merge.
- **Still deep** (races, stress, live checks): specs that delete data, change permissions or handle personal data, and migrations that delete.
- Put these limits into every Task and reviewer prompt; workers do not read this file.

## Parallel specs (user rule, 2026-12-25)
- Build independent specs at the same time, each in its own worktree, and merge them into the orchestrator branch as they pass. `depends_on` counts only where a spec needs the other's code; an order that only avoids conflicts does not block.
- At least 5 specs at once when they do not touch each other (user rule, 2026-12-25). Heavy commands go through one shared lock, one at a time (8 cores, 8 GB). Reserve migration numbers in advance and merge in that order. A spec may be built on another spec's finished branch before that one is merged.
- **Test per spec, full run per batch (user rule, 2026-12-25; wins over the gates above):** a worker runs only its spec's tests, the tests of files it changed, typecheck and lint; no whole suite. The review stays per spec. Then the passed branches are merged together in one go, the full suites run once on the result, and all failures are fixed there in one round.

## Quota (user rule, 2026-12-25; wins over the fallback flows above)
- Codex or Antigravity out (5-hour or weekly limit): Claude takes over at once, without asking, in the same worktree from the last commit. BE: `claude-sonnet-5-6` builds. FE: Opus 5.6 medium designs if there is no design note yet, `claude-sonnet-5-6` builds. Review stays with `reviewer`. New specs go back to Codex or Antigravity when their limit is reset.
- Claude out too: pause. Everything stays committed (`wip(NNN)`), and work goes on after the reset.

## Codex flow: Astra leads, Sol builds (user rule, 2026-12-25)
- Backup for all Opus work: `gpt-6.3-astra` medium plans, writes specs and design notes and reviews; `gpt-6.2-sol` medium writes tests and code and runs the tests; a new Astra session reviews. Procedure: `docs/agents/astra-lead.md`.
- When Claude runs out, or the user says so: bring `docs/memory/HANDOFF.md` up to date, commit, and stop. The user starts Astra with the command in that file. Never two leads at once.
- `docs/memory/HANDOFF.md` is the one list of what is left. Keep it current after every merge, not only at a handover.

## Now: Claude leads, Codex builds, until 27 insights (user rule, 2026-12-25 17:3x; wins over every flow above)
- Opus 5.6 medium (this session, `spec-writer`) thinks and writes the specs with the design in them. Codex `gpt-6.2-sol` medium writes tests and code, backend AND frontend, by `docs/agents/astra-lead.md` section "Sol". `reviewer` (Opus) reviews, `shipper` merges. Codex out: `claude-sonnet-5-6` goes on in the same worktree.
- **Stop at 27 insights** (048, 053, 054 merged and seen live). Then no new spec, round or worker until the user says so.
- Reached 2026-12-25 (27 of 34). The user then approved one more round: spec 061, folders inside the backend modules. After its merge: stop again.
- Astra leads again only when the user says so or Claude runs out; then the section above applies.

## Orca commands
Guide: `orca skills get orchestration` (+ `--reference references/coordinator-loop.md`, `references/recovery-and-cleanup.md`).
```
orca orchestration run-create --objective "<goal>"
orca orchestration task-create --spec "Area: be, role: implementer. Read docs/agents/be.md, then implement docs/specs/NNN-<slug>.md" --deps '<ids of depends_on>'
orca orchestration task-create --spec "Area: fe. Read docs/agents/fe.md, then implement docs/specs/NNN-<slug>.md" --deps '<ids of depends_on>'
orca orchestration task-list --ready --brief

# Astra (BE implementer and decider)
orca orchestration worker-start --environment local --task <astra> --worktree new-child --name NNN-<slug> --base-branch "$(git branch --show-current)" --agent codex --model gpt-6.3-astra --effort medium
# FE
orca orchestration worker-start --environment local --task <fe> --worktree new-child --name NNN-<slug> --base-branch "$(git branch --show-current)" --agent antigravity --model gemini-4-neon-medium
# Claude taking a role: same command with --agent claude --model claude-sonnet-5-5; the Task text adds "Read docs/agents/claude-worker.md"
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
- CodeGraph (the user opted in): after the first spec that adds code is merged, run `codegraph init` once. From then on, `codegraph_explore` comes before Read/Grep for every agent.
- Subagent replies are 3–5 lines. Review the diff; do not re-read whole files.
- Subagents: only `researcher`, `spec-writer`, `reviewer`, `shipper`. Subagents cannot spawn subagents, so research happens before `spec-writer`.
