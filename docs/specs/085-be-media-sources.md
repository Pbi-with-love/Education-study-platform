---
area: be
depends_on: ["084", "085a"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/design/r3/README.md, docs/design/r3/multiplayer.md]
---

# Spec 085B (ID 085) — be-media-sources

## Goal
Replace peer signaling with authoritative publication limits and reconciled room state.

## Acceptance criteria
- [ ] Implement 085 commands using the reviewed 085A policy with 084B access checks. Keep policy evaluation and reservation atomic. Before granting publication, lock by session and count pending, active and revoking slots. Race five cameras and two screens. Exactly four cameras and one screen at most, independent of microphones. Watch always READ_ONLY. Enforce at SFU via explicit allowed source sets, no screen audio or data. Check direct unauthorized publishing and duplicate tracks from independent clients. Reject unsafe behavior even if application flags disagree.
- [ ] Expire unstarted reservations at 15 s with injected clock. Apply external results only for matching grant, epoch and revision. Compensate stale permission successes. On stop, denial, browser end, disconnect, partial grant reduction or timeout verify actual removal before reuse, including old JWT replay. Disable publish when empty. Reconcile from provider lists at startup, periodically and after anomalies. Authenticate any webhook on raw bytes, deduplicate and handle missing or reordered notifications. Never change study attendance from SFU events.
- [ ] Rerun 082 against real source permissions including refreshed publisher credentials. For revoked grants both original and refreshed replays must receive 0 audio/video bytes, publish nothing and be disconnected or refused. On partial downgrade the live connection must not regain the removed right, and legitimate remaining sources still work. An older credential replayed after a partial downgrade is limited by the accepted exposure in Decisions.
- [ ] Derive media:state and snapshot flags from verified tracks. Test filters and stale events. Remove signaling.socket.ts relays, registration and client-authored participant mutations. Raw forged room:join flags, participant events and all six legacy signaling events cannot change state or reach peers. No fallback. If needed for intermediate typechecks, keep legacy TypeScript declarations only. Astra owns their removal in packages/contracts at 087 integration, with contract tests and review.

- [ ] Add distinct regression cases for Deep focus using media:leave while retaining the seat, and a seated caller leaving while another seat keeps the session open. Verify the departing user loses media and the remaining user keeps study state. Verify revoking a live microphone, camera and screen individually stops each stream at every receiving client.
- [ ] After publication is server-managed, remove publisher hiding from backend/tests/helpers/media/live-provider.ts and rerun 084-live.test.ts with the actual managed publisher. Preserve assertions. Track unresolved live cases in HANDOFF through final integration.
- [ ] 084B already retired runtime signaling. Migrate the obsolete positive relay expectation in signaling.test.ts in the red commit, preserving isolation assertions. No legacy runtime registrations. Verify frontend typecheck during transition.

## Decisions (Astra proposal)
Provider grants limit declared sources. They cannot identify screen content intentionally sent as camera pixels. Test source isolation, not image classification.

### Accepted exposure after a partial downgrade (user decision, 2026-12-30, option B)
- Applies only while the caller keeps an active grant and loses one source: turning a source off, an unstarted reservation expiring, or a preview lock that keeps the screen connection.
- LiveKit cannot cancel one issued credential. A caller who deliberately replays an older one from a second client can publish the withdrawn source until the backend checks the room: on the LiveKit webhook, or at the latest at the next media job (every 1 s). Seated callers can see or hear it. Watch can receive microphone or camera, never screen. Source limits can be exceeded for that moment.
- Then the backend must end that caller's grant and delete the affected room, so the credential cannot be used again. Remaining callers get media:rejoin. Seats, timer and chat are unaffected.
- Live tests allow at most 2 s. Measured 0.1 to 0.8 s locally with the job alone. With the webhook the replay was refused before it finished connecting in 14 of 14 local runs. That is not a guarantee. A slow provider or media job can extend it. Do not raise the limit without the user.
- Not accepted: any exposure after kick, ban, leaving the call or any other full revocation. These stay at 0 bytes and no publication. Preview lock still removes all Watch access at once.
- Rejected option A, a new room for every withdrawn source, because every ordinary camera-off would reconnect the whole table.

## Scope
- May edit: backend/src/modules/{media,sessions}/, backend/src/main/ registration and corresponding backend tests.
- Must not touch: other areas, preview, external design workspace, R2 backlog, 3D or scaling infrastructure. Sol owns corresponding packages/contracts/src and contract tests under the BE exception in CONVENTIONS.md. Coordinate via lead before editing them.

## Tests (written test-first by the area worker)
Commit `test(085)` red first in `backend/tests/integration/media/085.test.ts`. Include affected regression fixtures and contract cases in red. Freeze tests thereafter. Use existing runners. No skipped required evidence.

## Contract changes
Implement media:source, media:source-status and media:state per CONTRACTS 084–085. Map AV and screen identities separately. Keep screen data out of Watch projections.

## Boundaries
- Always use CodeGraph first if indexed, Ponytail, local loopback only, check ports first, one heavy job at a time. Follow astra-lead.md and area conventions.
- Approved installations are Homebrew livekit, backend livekit-server-sdk and frontend livekit-client. Astra coordinates both workspace manifests and root lockfile. Ask before any other install or scope change.
- Never read .env, use Cloud or remote DB, edit tests after red, change memory/specs, push, merge or commit secrets.

## Open questions
Apply the approved 082 local proof in CONTRACTS.md. Escalate revocation design only if both approaches fail. Cloud checks gate release only.

## Commands
- In a clean child without dotenv files, use a dedicated local test DB. Export before running any commands
```sh
export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_085 REDIS_URL=redis://127.0.0.1:6379/8
export TEST_DATABASE_URL="$DATABASE_URL" TEST_REDIS_URL="$REDIS_URL"
```
- For SFU checks run `livekit-server --dev --bind 127.0.0.1` on free local port 7880. Never accept remote URLs or log credentials. Run shared checks with `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w @nexus/contracts && npm run typecheck -w @nexus/contracts`.
- Test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/integration/media/085.test.ts --maxWorkers=1 && HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`
- Run: `HOST=127.0.0.1 PORT=4184 JWT_ACCESS_SECRET=local-test-access JWT_REFRESH_SECRET=local-test-refresh npm start -w backend`

## Evidence required in worker_done (one consolidated report)
Report files, base, red and candidate SHAs, per-worker results and lead rerun commands/counts, Terra verdict at candidate SHA and redacted provider evidence where applicable, cleanup, outstanding limits and assumptions.

## Failure semantics
Nonzero exit, changed frozen tests, missing proof or privacy failure blocks acceptance. No deployment of intermediate commits.
