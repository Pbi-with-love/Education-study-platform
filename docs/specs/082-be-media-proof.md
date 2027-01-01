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
- [ ] A. Issue room JWTs with both canSubscribe=false and canPublish=false. On observed join, recheck live backend grant before UpdateParticipant. In this harness use a test grant registry. Prove permitted subscription and controlled publishing work, revoke and forcibly remove. Race late grants against removal. Never trust a client flag.
- [ ] Keep original JWT and genuine SFU refresh after permissions change in memory. Confirm both are still valid at replay, including same-second revocation. Test kick, ban and preview lock with fresh isolated receivers requesting all tracks and attempting mic, camera, screen and data. For each token record admission, inbound audio/video payload byte totals, publication results and server disconnect or refusal. Assert zero bytes from the first packet, no successful publication and forced removal or refusal. Check receiver stats and publisher/observer evidence, including short-lived tracks. Missing telemetry alone cannot prove zero. Keep a positive control receiving changing media. Never print tokens.
- [ ] B. If A leaks with refreshed rights, record it and rerun with rotation per CONTRACTS.md. Disable room auto-creation in local dev configuration, explicitly provision new rooms for authorized callers only and delete retired rooms. Replay during and after transition, verify old rooms cannot be recreated and controls resume. Check kick, ban and preview lock separately. If A fails any local revocation assertion, verify B before escalating. Only escalate the revocation strategy if neither passes.
- [ ] Keep screen isolation independent of revocation strategy. Record results for each attempted variant and assert the chosen variant strictly. Reuse this harness for 084, 085 and final live checks. Commit failing assertions before implementing the harness. No Cloud calls.

## Decisions (Astra proposal)
Characterize vendor behavior before code. Native JWT revocation is Cloud-only per https://docs.livekit.io/frontends/reference/tokens-grants/ . No second gateway, proxy or TTL workaround.

## Scope
- May edit: backend/tests/integration/media/ and backend/tests/helpers/media/ only.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Shared workspace exceptions require lead coordination below.

## Tests (written test-first by the area worker)
Commit `test(082)` red first in `backend/tests/integration/media/082.test.ts`. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Exercise the approved 082 proof in CONTRACTS.md. No live app change.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Approved installations are Homebrew livekit, backend livekit-server-sdk and frontend livekit-client. Astra coordinates both workspace manifests and root lockfile. Ask before any other install or scope change.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
Apply the approved 082 local proof in CONTRACTS.md. Escalate revocation design only if both approaches fail. Cloud checks gate release only.

## Commands
- In a clean child without dotenv files, use a dedicated local test DB. Export before running any commands
```sh
export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_082 REDIS_URL=redis://127.0.0.1:6379/5
export TEST_DATABASE_URL="$DATABASE_URL" TEST_REDIS_URL="$REDIS_URL"
```
- For SFU checks run `livekit-server --dev --bind 127.0.0.1` on free local port 7880. Never accept remote URLs or log credentials. Run shared checks with `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w @nexus/contracts && npm run typecheck -w @nexus/contracts`.
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/integration/media/082.test.ts --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`
- Run: `livekit-server --dev --bind 127.0.0.1`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Terra verdict at candidate SHA and redacted provider evidence where applicable, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
