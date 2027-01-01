---
area: be
depends_on: ["082", "083", "084a"]
parallel_with: ["085a"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/multiplayer.md]
---

# Spec 084B (ID 084) — be-media-access

## Goal
Compose the verified 084A provider with 083 room authorization. Issue receive-only grants on explicit request and remove access at the server throughout the room lifecycle.

## Acceptance criteria
- [ ] Implement 084 contract and pipeline validation. In a separate media module inject a provider interface. Keep SDK grants, rooms, participant removal and reconciliation in its adapter. Confirm active socket, account, role, access revision and session under lock before and after external operations. Reject HTTP-only, stale, suspended, wrong tab, forged fields and invalid grants. One media tab per account. No auto takeover.
- [ ] Use fresh opaque participant and room identifiers. Initial JWT 60 s, exact room, canSubscribe=false and canPublish=false, hidden Watch, explicitly deny publish, data, metadata changes, admin and recording. No user names, tokens or secrets in broadcasts, logs or storage. Implement only topology proved in 082. Never grant Watch screen-room credentials.
- [ ] On leave call, socket loss, Deep focus leave command, tab transfer, role change, kick, ban, suspension, account deletion, membership loss, seat exit, session end or close invalidate affected grants immediately. Preview lock/private change targets watchers only. Cover both rooms where applicable, including in-flight grants. Persist pending work with committed access changes using opaque IDs surviving account deletion. Deny new access, remove participant immediately, delete ended rooms, verify via SFU. Retry idempotently after timeout or restart. While uncertain signal pending, quarantine affected media, never release capacity or claim removal. Preserve chat, seat and timer on media faults.
- [ ] Implement the proven 082 strategy. Check current grant on SFU join before UpdateParticipant allows subscription. Match participant instance and compensate late grants. If B was necessary, implement private media:rejoin, server-only room creation, epoch rotation and deletion as contracted.
- [ ] Use 082 synthetic publisher until 085. Replay original and SFU-refreshed JWTs on each revoked grant with independent receivers. Require 0 inbound audio/video bytes, no successful publication and server disconnect or refusal. Verify continued control traffic. Local JWT admission alone is allowed. Before release, separately verify Cloud revoke_token_ts beyond prior nbf, same-second and refreshed replay plus retest after ten minutes. Do not call Cloud during development.

## Decisions (Astra proposal)
No new cache or secondary gateway. Keep one backend. Do not equate RemoveParticipant success with invalidation of JWTs.

## Scope
- May edit: backend/src/modules/media/ except policies/source-slots.ts, access lifecycle hooks via owning modules, backend/src/{main,platform}/ wiring, backend/migrations/0031_media.sql and corresponding backend tests excluding tests/unit/085a.test.ts. This integration does not consume any source-slot policy. Only 085B wires that policy.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Sol owns corresponding packages/contracts/src and contract tests under the BE exception in CONVENTIONS.md. Coordinate via lead before editing them.

## Tests (written test-first by the area worker)
Commit `test(084)` red first in `backend/tests/integration/media/084.test.ts`. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Implement join, leave and revocation from 082.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Approved installations are Homebrew livekit, backend livekit-server-sdk and frontend livekit-client. Astra coordinates both workspace manifests and root lockfile. Ask before any other install or scope change.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
Apply the approved 082 local proof in CONTRACTS.md. Escalate revocation design only if both approaches fail. Cloud checks gate release only.

## Commands
- In a clean child without dotenv files, use a dedicated local test DB. Export before running any commands
```sh
export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_084 REDIS_URL=redis://127.0.0.1:6379/7
export TEST_DATABASE_URL="$DATABASE_URL" TEST_REDIS_URL="$REDIS_URL"
```
- For SFU checks run `livekit-server --dev --bind 127.0.0.1` on free local port 7880. Never accept remote URLs or log credentials. Run shared checks with `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w @nexus/contracts && npm run typecheck -w @nexus/contracts`.
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/integration/media/084.test.ts --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`
- Run: `HOST=127.0.0.1 PORT=4184 JWT_ACCESS_SECRET=local-test-access JWT_REFRESH_SECRET=local-test-refresh npm start -w backend`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Terra verdict at candidate SHA and redacted provider evidence where applicable, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
