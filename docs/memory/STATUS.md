# Status

Topic: Education Online

## Done
- 2026-12-21: spec 001 BE TypeScript refactor merged (939c4de). API contract unchanged; `/api/users/metrics` 500 fixed.
- 2026-12-21: spec 002 FE TypeScript refactor merged (3c0b986). Live-BE check pending for the integrate step.

## In progress
-

## Blockers
- Spec 002 reviewer risk: StudyRoom emits room:join before hook listeners bind (safe today because the socket is always disconnected before join; bind-before-emit if that changes).
- Spec 002 preserved quirks: temp msg- reaction ids, hidden StudyRoom mount, localhost:4000 default, darwin-only Playwright baselines.
- Known bugs preserved by spec 001 (not fixed):
  - anonymous question sender leak (removed by 004)
  - reactions on temp chat ids fail silently
  - async socket handlers lack try/catch
  - HTTP close does not notify sockets
  - socket close leaves left_at unset
  - PUT /profile cannot clear fields
  - forced pool SSL
  - deprecated maxAge on cookie clear
  - db:seed fails (achievement condition_type 'messages' violates CHECK)

## Factory
- 2026-12-13: factory roles: BE Codex Astra (decides) + Terra (tests), FE Neon (design) + Hydrogen (UI), Opus plan/spec/review, Sonnet ship/integrate. Not yet smoke-tested.
