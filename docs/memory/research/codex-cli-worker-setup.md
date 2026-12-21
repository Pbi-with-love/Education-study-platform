# Codex CLI worker setup (installed 0.169.0)

Question: (1) project instruction file and nested overrides; (2) project skills path and per-agent scoping; (3) subagents in one session and config; (4) current model ids ("Sol", "Terra") for `codex --model`.

Findings:
1. AGENTS.md is the instruction file. Repo copy at repo root or nested dirs, global at `~/.codex/AGENTS.md`; "files closer to the working directory take precedence". Whether nested files merge or replace parents is NOT stated. Source: https://learn.chatgpt.com/docs/customization/overview (mirror of developers.openai.com/codex/concepts/customization)
2. Repo skills live in `.agents/skills`; global in `~/.agents/skills`. `.codex/skills` is not mentioned. Per-agent skill scoping/disabling is not documented on that page. Source: same URL.
3. Subagents exist ("create different agents with different roles"), linked to https://learn.chatgpt.com/docs/agent-configuration/subagents.md. Config keys and paths were not verified; a third-party guide claims `[agents]` in `config.toml` and `.codex/agents/*.toml` (unverified). Source: https://developers.openai.com/codex/subagents.md (redirects)
4. "Sol" and "Terra" names: "GPT-6.2 Sol" is cited in the 0.170.0 release notes; `gpt-6-sol` / `gpt-6-luna` cited for 0.157.0; GPT-6.1 Sol cited as default since 0.159.1. No "Terra" or "GPT-5.6" found. Source: https://learn.chatgpt.com/docs/changelog (search results, secondary mirror)

Recommendation: keep shared rules in root AGENTS.md, skills in `.agents/skills`, and confirm exact model ids with `/model` in the installed 0.169.0 CLI before hardcoding them.

Not verified: Terra model existence and id; exact `--model` strings; subagent config schema; whether two agents can scope `.agents/skills` apart; AGENTS.md merge semantics. Official models and changelog pages were stale or redirected; sources are a learn.chatgpt.com mirror plus third-party guides.
