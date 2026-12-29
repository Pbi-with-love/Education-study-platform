---
area: be
depends_on: ["082"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/multiplayer.md]
---

# Spec 083 — be-watch

## Goal
Make ordinary Watch visible only to the host by name and enforce preview changes across all tabs.

## Acceptance criteria
- [ ] Implement 083 contract including shared schemas, persisted enabled-by-default flag and revision in a new rooms migration. Reuse entry policy on HTTP, socket, reconnect and changes. Preserve existing invite, group and audited admin rules. Disabled Watch fails closed even during join. Host controls only, reject controller-only or forged updates. Cover re-enable without automatic re-entry.
- [ ] Serialize competing Sit and Watch across tabs per account in this backend. Reject different room or role until leave (INVALID_STATE). Count same-role tabs once until last exit. Keep unlimited duration, no seat, study credit or publish. Keep room timer independent.
- [ ] Test host arrival after watchers, reconnect, role loss, name updates, duplicate tabs, unauthorized listeners inspecting raw events and snapshots. On lock or private change remove ordinary watchers, preserve seated users. Provide committed lifecycle hook for 084 and prevent admission races with revision checks.

## Decisions (Astra proposal)
Default enabled preserves entry behavior. Private preview content with an invite does not grant Watch media.

## Scope
- May edit: backend/src/modules/{rooms,sessions}/, backend/src/main/ wiring, backend/migrations/0030_watch.sql and corresponding backend tests.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Sol owns corresponding packages/contracts/src and contract tests under the BE exception in CONVENTIONS.md. Coordinate via lead before editing them.

## Tests (written test-first by the area worker)
Commit `test(083)` red first in `backend/tests/integration/media/083.test.ts`. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Implement Watch section of 082 contract.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Ask first via Orca for new dependencies, migrations, scope or contract changes. User permission required before installs. Lead coordinates shared schemas in packages/contracts for BE and root lockfile changes separately. No ad hoc workspace edits.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
082 blocks all later work on failed replay or isolation until user direction. No worker discretion on security failures. Escalate missing proof or unavailable tooling. See 082 for topology and replay gates.

## Commands
- In a clean child without dotenv files, use a dedicated local test DB. Export before running any commands
```sh
export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_083 REDIS_URL=redis://127.0.0.1:6379/6
export TEST_DATABASE_URL="$DATABASE_URL" TEST_REDIS_URL="$REDIS_URL"
```
- For SFU checks after installation approval run `livekit-server --dev --bind 127.0.0.1` on free local port 7880. Never accept remote URLs or log credentials. Run shared checks with `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w @nexus/contracts && npm run typecheck -w @nexus/contracts`.
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/integration/media/083.test.ts --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`
- Run: `HOST=127.0.0.1 PORT=4184 JWT_ACCESS_SECRET=local-test-access JWT_REFRESH_SECRET=local-test-refresh npm start -w backend`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Terra verdict at candidate SHA and redacted provider evidence where applicable, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
