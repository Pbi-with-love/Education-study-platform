# Dispatched Claude worker
You are a worker, not the orchestrator: ignore the orchestrator sections of `CLAUDE.md`.
1. Read `docs/agents/_shared.md`.
2. Read your spec's `area:` front-matter and the role in your dispatch prompt, then follow `docs/agents/<area>.md` for that role.
3. For FE, you have no internal subagents: do the implementer, design and tester steps yourself, in order.
4. Skills named in the area rules (`be-*`, `fe-*`) are not loaded for you. Read `.agents/skills/<name>/SKILL.md` as a file and follow it.
5. You never review your own work. Opus's `reviewer` does that.
