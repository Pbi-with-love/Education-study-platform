---
area: be
depends_on: ["087","088B"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/experience.md]
---

# Spec 089 — Shared hall wire schemas

## Goal
Give both clients and backend one validated vocabulary before any route starts emitting new data.

## Acceptance criteria
- [ ] Export strict hall preferences, appearance, Friends, hall seating, entry status and cancellation schemas and inferred types from @nexus/contracts. Validate catalog v1 fully including conditional Academy cut, duplicate accessories, optional defaults and invalid values. Reject client authority fields.
- [ ] Extend visible create/join and socket join with optional requestId, reject nil/max IDs and keep silent preflight unchanged. Cover legacy payloads, previewEnabled, entry metadata, leave results, nullable seating and entryRequestId. Preserve source compatibility until producers migrate via additive optional fields or separate extended schemas.
- [ ] Model hall:sync, hall:invalidate and room:seating with strict scope lists, bounded revisions, timestamps, seat and anchor keys, nullable overflow and redaction. Include ALREADY_SEATED, ENTRY_NOT_FOUND and HALL_UNAVAILABLE. Validate all scope permutations, malformed projections, 24 vs 25 room IDs and private name omissions.
- [ ] Test representative old 083 and 087 payloads and new success, denial and null examples. Preserve existing authentication and media schemas. Do not import frontend catalog code or create new dependencies.

## Decisions
Apply the reviewed R3 step 3 contract at 20644079 and plan v2. Keep one backend, the authenticated socket pipeline and existing module ownership. No new cache or gateway.

## Scope
- May edit: packages/contracts/src/{http,socket,errors,index,hall}.ts, packages/contracts/tests/hall-089.test.ts.
- Keep unrelated modules, preview files, dependency manifests and lockfiles unchanged.

## Tests
Commit test(089) red first at the listed test paths. Exercise each criterion through public boundaries, including negative cases. Freeze tests, implement the smallest green change and rerun affected regressions. Use fixtures only and run downstream typechecks.

## Contract changes
Define all step 3 wire schemas and types only. No route registration. See docs/memory/CONTRACTS.md under R3 step 3 for exact shapes, errors and compatibility.

## Boundaries
Follow CONVENTIONS. Ask lead before changing schema outside scope, dependencies or frozen tests. Never push, merge, edit memory or specs, read .env or access Cloud or remote databases.

## Open questions
None blocking this slice.

## Commands
Run one at a time under `HEAVY_ALONE=1 bash scripts/heavy.sh` with explicit local configuration.
- `npm test -w @nexus/contracts -- tests/hall-089.test.ts --maxWorkers=1`
- `npm run typecheck -w @nexus/contracts` and `npm run lint -w @nexus/contracts`
- `npm test -w @nexus/contracts`, `npm run typecheck -w backend`, `npm run typecheck -w frontend`

## Evidence and failure semantics
Report base, frozen test and candidate SHAs, commands, counts, cleanup, Terra verification on the candidate and outstanding checks in worker_done. A failing check, changed frozen test or missing evidence blocks PASS.
