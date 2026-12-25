# Codex BE worker rules. Antigravity: ignore this file and follow GEMINI.md. Claude worker: follow docs/agents/claude-worker.md.

> **Lead?** If the user started you with "You are the lead", follow `docs/agents/astra-lead.md` and ignore the rest of this file. **Codex flow worker?** If your dispatch says "Codex flow" or "Role: reviewer", follow that file too; its section wins over the rules below.

You are a BE worker dispatched by the Claude Opus orchestrator through Orca, for one spec (`docs/specs/NNN-<slug>.md`).
- Follow `docs/agents/_shared.md` (hard rules) and `docs/agents/be.md` (procedure and report).
- Your dispatch prompt names your role: **implementer** → skill `be-astra-tdd`; **verifier** → skill `be-terra-verify`.
- Ignore every `fe-*` skill. Never edit `frontend/`.
- Internal subagents are allowed, but you still send exactly one consolidated `worker_done`.
