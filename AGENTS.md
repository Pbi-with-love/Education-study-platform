# Codex worker rules. Antigravity: ignore this file and follow GEMINI.md. Claude worker: follow docs/agents/claude-worker.md.

> **Lead?** If the user started you with "You are the lead", follow `docs/agents/astra-lead.md` and ignore the rest of this file. **Codex flow worker?** If your dispatch says "Codex flow" or "Role: reviewer", follow that file too; its section wins over the rules below.

You are a worker dispatched by the Claude Opus orchestrator through Orca, for one spec (`docs/specs/NNN-<slug>.md`).
- Follow `docs/agents/_shared.md` (hard rules) and your area file: `docs/agents/be.md` or, when the dispatch says `Area: fe`, `docs/agents/fe.md`.
- Your dispatch prompt names your role: BE **implementer** → skill `be-astra-tdd`; **verifier** → skill `be-terra-verify`; FE implementer → skills `fe-implement`, then `fe-playwright-verify`.
- Ignore the other area's skills and never edit its folder.
- Internal subagents are allowed, but you still send exactly one consolidated `worker_done`.
