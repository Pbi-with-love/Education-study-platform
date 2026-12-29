---
area: be
depends_on: []
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/multiplayer.md]
---

# Spec 082 — be-media-proof

## Goal
Determine whether an independent client can see a screen or reuse revoked credentials before choosing the transport topology.

## Acceptance criteria
- [ ] Run a real local dev SFU on loopback only. Record versions. Use separate receiver processes or isolated browser contexts with a stock SDK outside app code. No receiver-side UI filtering. Use synthetic distinct changing frames and audio, no real devices. Prove a seated control receives all three and Watch receives mic and camera.
- [ ] Start with one room. Try explicit subscription by screen SID, auto-subscription, late join, republish, reconnect and a publisher omitting or relaxing its ACL. Confirm denial at SFU, zero screen frames and bytes throughout including first frames. Publisher-only trust cannot pass. Record the observed failure before trying a second room. Only on demonstrated exposure, repeat with seated-only screen room and test Watch against both endpoints, including wrong-room token. Keep only the proven topology for production.
- [ ] Capture an unexpired initial and SFU-refreshed credential in memory. Remove participant, promptly replay from a fresh receiver including same-second issuance. Verify the control still works and test actual admission and inbound media separately. Record native acceptance as a failed security requirement even with zero tracks. Expiry, UI redirect and app join refusal do not count.
- [ ] Local characterization must report raw results and enforce selected screen isolation. Assert strict rejection here and reuse the independent harness in 084, 085 and final integration. Commit failing assertions first, then the standalone receiver harness in helpers. If native replay succeeds, finish recording both probes, mark BLOCKED and stop before 083 for user direction. No automatic exception. Never weaken assertions. No Cloud calls.

## Decisions (Astra proposal)
Characterize vendor behavior before code. Native JWT revocation is Cloud-only per https://docs.livekit.io/frontends/reference/tokens-grants/ . No second gateway, proxy or TTL workaround.

## Scope
- May edit: backend/tests/integration/media/ and backend/tests/helpers/media/ only.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Shared workspace exceptions require lead coordination below.

## Tests (written test-first by the area worker)
Commit `test(082)` red first in `backend/tests/integration/media/082.test.ts`. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Record proposed 083–085 wire contract in CONTRACTS.md. No live change.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Ask first via Orca for new dependencies, migrations, scope or contract changes. User permission required before installs. Lead coordinates shared schemas in packages/contracts for BE and root lockfile changes separately. No ad hoc workspace edits.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
082 blocks all later work on failed replay or isolation until user direction. No worker discretion on security failures. livekit-server was absent from PATH during planning. Ask before installing it or any SDK, including livekit-server-sdk for BE and livekit-client for the independent browser and FE. Escalate missing proof or unavailable tooling. See 082 for topology and replay gates.

## Commands
- In a clean child without dotenv files, use a dedicated local test DB. Export before running any commands
```sh
export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_082 REDIS_URL=redis://127.0.0.1:6379/5
export TEST_DATABASE_URL="$DATABASE_URL" TEST_REDIS_URL="$REDIS_URL"
```
- For SFU checks after installation approval run `livekit-server --dev --bind 127.0.0.1` on free local port 7880. Never accept remote URLs or log credentials. Run shared checks with `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w @nexus/contracts && npm run typecheck -w @nexus/contracts`.
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/integration/media/082.test.ts --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`
- Run: `livekit-server --dev --bind 127.0.0.1`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Terra verdict at candidate SHA and redacted provider evidence where applicable, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
