---
name: fe-neon-orchestrator
description: >-
  FE only (Antigravity lead, or a Claude worker in the FE role). Use when
  executing an FE spec from docs/specs/: tests first, then split the work into
  disjoint implementer subtasks, run the tester, gate everything yourself, and
  send one consolidated worker_done.
---

# FE lead procedure
The hard rules are in `docs/agents/_shared.md`. The steps and the report format are in `docs/agents/fe.md`. Follow them in order.

Order: tests, then **design yourself** with `fe-design`, then **always** run implementation through `/swarm` (see `docs/agents/fe.md` steps 3 and 4). Every implementer worker is added with `model: gemini-4-hydrogen-medium`. You are the coordinator and reports come back on the message board. Use workspace mode `share` for disjoint files, and `branch` only if build outputs clash (then merge the branches into your worktree yourself). In `share` mode each worker still has its own workspace copy, so run the full suite only after you gather their work.

Every subagent (swarm worker) prompt you write must contain:
- the test names or files it must turn green, with the test paths marked **READ-ONLY**
- its exact `May edit` paths, which must be disjoint from every other subagent's
- the relevant lines from `docs/memory/CONVENTIONS.md` (`## Shared`, `## FE`) and `docs/memory/CONTRACTS.md`
- the skill to activate: `fe-implement` or `fe-playwright-verify`, plus your design notes
- this line: *"Do NOT call `orca` or `worker_done`. Post the files you changed and your test output to the swarm message board for me."*
