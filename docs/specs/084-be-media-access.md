---
area: be
depends_on: ["083"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/multiplayer.md]
---

# Spec 084 — be-media-access

## Goal
Issue receive-only grants on explicit request and remove access at the server throughout the room lifecycle.

## Acceptance criteria
- [ ] Implement 084 contract and pipeline validation. In a separate media module inject a provider interface. Keep SDK grants, rooms, participant removal and reconciliation in its adapter. Confirm active socket, account, role, access revision and session under lock before and after external operations. Reject HTTP-only, stale, suspended, wrong tab, forged fields and invalid grants. One media tab per account. No auto takeover.
- [ ] Use fresh opaque participant and room identifiers. Initial JWT 60 s, exact room, subscribe only, hidden Watch, explicitly deny publish, data, metadata changes, admin and recording. No user names, tokens or secrets in broadcasts, logs or storage. Implement only topology proved in 082. Never grant Watch screen-room credentials.
- [ ] On leave call, socket loss, Deep focus leave command, tab transfer, role change, kick, ban, suspension, account deletion, membership loss, seat exit, session end or close invalidate affected grants immediately. Preview lock/private change targets watchers only. Cover both rooms where applicable, including in-flight grants. Persist pending work with committed access changes using opaque IDs surviving account deletion. Deny new access, remove participant immediately, delete ended rooms, verify via SFU. Retry idempotently after timeout or restart. While uncertain signal pending, quarantine affected media, never release capacity or claim removal. Preserve chat, seat and timer on media faults.
- [ ] Use 082 synthetic publisher as a control until 085. Repeat 082 strict replay against actual grants on every revocation path, including refreshed credentials and reconnect. Record raw rejection and continued control traffic. Cloud-only follow-up with authorization requires explicit revoke_token_ts beyond prior nbf, fresh same-second and refreshed replay plus retest after ten minutes. Local acceptance is BLOCKED, never PASS. Stop for owner decision if proof fails.

## Decisions (Astra proposal)
No new cache or secondary gateway. Keep one backend. Do not equate RemoveParticipant success with invalidation of JWTs.

## Scope
- May edit: backend/src/modules/media/, access lifecycle hooks via owning modules, backend/src/{main,platform}/ wiring, backend/migrations/0031_media.sql and corresponding backend tests.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Sol owns corresponding packages/contracts/src and contract tests under the BE exception in CONVENTIONS.md. Coordinate via lead before editing them.

## Tests (written test-first by the area worker)
Commit `test(084)` red first in `backend/tests/integration/media/084.test.ts`. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Implement join, leave and revocation from 082.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Ask first via Orca for new dependencies, migrations, scope or contract changes. User permission required before installs. Lead coordinates shared schemas in packages/contracts for BE and root lockfile changes separately. No ad hoc workspace edits.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
082 blocks all later work on failed replay or isolation until user direction. No worker discretion on security failures. Escalate missing proof or unavailable tooling. See 082 for topology and replay gates.

## Commands
- In a clean child without dotenv files, use a dedicated local test DB. Export before running any commands
```sh
export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_084 REDIS_URL=redis://127.0.0.1:6379/7
export TEST_DATABASE_URL="$DATABASE_URL" TEST_REDIS_URL="$REDIS_URL"
```
- For SFU checks after installation approval run `livekit-server --dev --bind 127.0.0.1` on free local port 7880. Never accept remote URLs or log credentials. Run shared checks with `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w @nexus/contracts && npm run typecheck -w @nexus/contracts`.
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/integration/media/084.test.ts --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`
- Run: `HOST=127.0.0.1 PORT=4184 JWT_ACCESS_SECRET=local-test-access JWT_REFRESH_SECRET=local-test-refresh npm start -w backend`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Terra verdict at candidate SHA and redacted provider evidence where applicable, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
