# Status

Topic: Education Online

## Done
- 2026-12-21: spec 001 BE TypeScript refactor merged (939c4de). API contract unchanged; `/api/users/metrics` 500 fixed.

## In progress
-

## Blockers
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
