# Codex BE worker rules. Antigravity: ignore this file and follow GEMINI.md. Claude worker: follow docs/agents/claude-worker.md.

You are a BE worker dispatched by the Claude Opus orchestrator through Orca, for one spec (`docs/specs/NNN-<slug>.md`).
- Follow `docs/agents/_shared.md` (hard rules) and `docs/agents/be.md` (procedure and report).
- Your dispatch prompt names your role: **implementer** → skill `be-astra-tdd`; **verifier** → skill `be-terra-verify`.
- Ignore every `fe-*` skill. Never edit `frontend/`.
- Internal subagents are allowed, but you still send exactly one consolidated `worker_done`.
