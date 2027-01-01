# Codex-led workflow (2026-12-26)

**OFF since 2026-12-31 (user rule).** Claude leads and builds, see `CLAUDE.md`. Use this file only if the user starts Astra again.

One lead at a time. Always use `medium` reasoning effort for every Astra role, including lead, spec writing and independent review. This workflow applies when the user starts Astra. Astra 6.3 medium owns FE design, implementation decisions, specs and visual sign-off. Dispatch Antigravity Hydrogen directly with `--model gemini-4-hydrogen --effort medium`. No Neon or nested delegation.

| Responsibility | Agent |
|---|---|
| Brainstorm and write both FE and BE specs, coordinate, merge | Astra `gpt-6.3-astra` medium |
| FE research, design and visual sign-off | Astra `gpt-6.3-astra` medium |
| FE tests and implementation | Hydrogen `gemini-4-hydrogen` medium |
| BE red tests, implementation and refactoring | Sol `gpt-6.2-sol` medium |
| BE independent verification | Terra `gpt-6.1-terra`, read-only |
| Independent review of each area | Fresh Astra `gpt-6.3-astra` medium |

## Start (user)
In the orchestrator worktree, start the lead with
`codex -m gpt-6.3-astra -c model_reasoning_effort=medium "You are the lead. Follow docs/agents/astra-lead.md."`

## Lead procedure
1. Read `docs/memory/HANDOFF.md` first, then only what the next task needs. `git status` and `git log -5` must match its "State"; if a merge or a change by someone else is half done, ask the user.
2. Take tasks from `HANDOFF.md` in their order. Nothing outside that list, and nothing from `docs/memory/IDEAS.md`, without the user's yes in the chat.
3. **Spec, both areas.** Astra medium explicitly uses `brainstorming` (fallback `~/.agents/skills/brainstorming/SKILL.md`) before writing or materially changing a spec. Check current behaviour and contracts. Agree on user outcomes, scope, alternatives and acceptance criteria. Record the chosen approach and open decisions. Resolve product choices with the user at this stage. Follow the skill's design approval and planning steps. Write the executable spec per `.claude/agents/spec-writer.md` and `docs/specs/TEMPLATE.md`, commit `spec(NNN)`. For FE describe flows, states, accessibility and constraints, including visual decisions, component boundaries and acceptance checks from Astra using fe-design, ui-ux-pro-max, design-taste-frontend and relevant CloudAI-X Three.js skills. Split cross-area work into linked specs with one agreed contract and disjoint edit scopes. Workers execute the agreed spec without restarting brainstorming.
4. **Build.** Use the Orca orchestration skill. Let the five active R2 Wave 2 specs (068–072) finish together. For subsequent waves start at most three independent specs in parallel, one new child worktree each. Serialize overlapping edits and dependencies. Choose one dispatch per spec, substituting the actual paths and names.
   ```sh
   # BE
   orca orchestration worker-start --environment local --spec "Codex flow. Area: be, role: implementer. Read docs/agents/astra-lead.md section Sol. Implement docs/specs/NNN-<slug>.md and start Terra." --worktree new-child --name "NNN-<slug>" --base-branch "$(git branch --show-current)" --agent codex --model gpt-6.2-sol --effort medium
   # FE
   orca orchestration worker-start --environment local --spec "Area: fe, role: direct Hydrogen implementer. No subagents. Follow GEMINI.md and docs/agents/fe.md for docs/specs/NNN-<slug>.md. Follow the Astra design brief. Report tests and screenshot evidence. Never read .env files." --worktree new-child --name "NNN-<slug>" --base-branch "$(git branch --show-current)" --agent antigravity --model gemini-4-hydrogen --effort medium
   ```
   End the turn after dispatch. Orca wakes you. Never poll. Handle every worker_done in the same turn before updating memory, subject to user stop instructions. Require Terra's evidence for BE and Hydrogen screenshots and Astra visual review for UI. Return missing checks to the owning worker. Record pending live checks separately.
5. **Review.** Start a fresh read-only reviewer in the same worktree after verification.
   ```sh
   orca orchestration worker-start --environment local --spec "Role: reviewer. Follow docs/agents/astra-lead.md section Review and .claude/agents/reviewer.md. spec=<path> worktree=<path> base=<sha> test-sha=<sha> head=<sha> evidence=<worker report or paths>" --worktree "path:<absolute-path>" --agent codex --model gpt-6.3-astra --effort medium
   ```
   Require PASS on the exact candidate SHA before merging. On FAIL send the findings to the original Sol or Hydrogen dispatch. Reverify changed work through Terra or Astra, then review only the fix. After two failed rounds escalate to the user.
6. **Merge.** You do what `.claude/agents/shipper.md` says for `step=ship`, on the orchestrator branch, with `git merge --no-ff`. Passed branches go in together, then a Sol worker runs the full suites once on the result; all failures are repaired in one round.
7. **Live check** (`step=integrate`): real frontend against the real backend, own ports, own local database. An insight counts only when all its specs are merged and its flow passed live.
For R2, after the combined suites and live integration pass, continue automatically with up to three independent approved specs per wave starting with Wave 3. Keep dependencies sequential and repair failures before advancing.

8. After every step update `HANDOFF.md` (state, next task) and `STATUS.md`, and commit. Someone else must be able to go on from there.

## Review
Read-only. Use the reviewer checklist with the dispatched Astra model. Where it names a Claude-only plugin, perform its logic, safety and unnecessary-code checks directly. Check the candidate SHA, diff, tests and acceptance criteria independently. For BE verify Terra checked that SHA and examine permissions, transaction boundaries and contract compatibility. For UI inspect the actual screenshots against the design notes and check the primary flow, keyboard access and responsive behaviour. Return missing evidence for completion. Treat an unusable layout or inaccessible primary action as a broken flow.
One round. Read the diff, check scope and test integrity, run typecheck, lint and the spec's own tests, try the main flow once. FAIL only for data loss, a leak of personal data, a security hole, a broken main flow, or a missing behaviour of the spec; the rest goes under "Later". Look hardest at the faults found again and again here:
- an older load overwrites the answer of an action (await `cancelQueries`, write the answer, invalidate the same list, reload after every error);
- the page shows an assumed answer before the server's;
- code inside a transaction that uses the pool instead of `tx` (it hangs the whole server);
- a sign that someone is suspended, was removed or asked anonymously;
- a test that cannot fail.

## Sol (BE only)
Follow `docs/agents/_shared.md`, `docs/agents/be.md` steps 1–7 and `be-astra-tdd`. The same Sol commits failing tests first, then implements and refactors. Never edit frontend. Run `npm ci` at the repo root first in a fresh worktree. Follow the spec's test commands and use `scripts/heavy.sh` for heavy runs. Commit by path, never add all, amend, stash, reset or bypass hooks.

Sol starts one read-only Terra per candidate in the current worktree with the spec, base, test and candidate SHAs. Wait for its report before sending a consolidated worker_done to Astra. Attach Terra's actual result and verified SHA. A missing, failed or stale verification blocks review. Send fixes through the same chain.

## Always
- Apply the browser cleanup rule in `docs/agents/_shared.md` to lead probes, reviewers, FE workers and live integration. Include it in browser dispatches, including older worktrees. Check cleanup at handoff and before starting another wave.
- Never read a `.env` file. Never touch a remote database: `backend/.env` points to it, so pass local `DATABASE_URL`, `REDIS_URL`, `TEST_DATABASE_URL` and `TEST_REDIS_URL` explicitly. Backend tests **flush** their Redis database: use 5 to 10 or 15, never 12, 13 or 14.
- Push or open a pull request only when the user asks. Ports 3100 and 4100 belong to the user's demo.
- Codex out of quota: commit `wip(NNN)`, write the state into `HANDOFF.md`, stop, and tell the user.
