---
area: be
depends_on: []
parallel_with: ["083"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 084A — be-livekit-provider

## Goal
Implement the isolated LiveKit provider for a single explicitly provisioned media room. Callers decide authorization and topology later in 084B.

## Acceptance criteria
- [ ] Define a small provider interface for creating a room, issuing a join credential, applying receive and source permissions, listing participants and tracks, removing a participant and deleting the room. Keep SDK types and errors private to the adapter. Inject configuration and service client. Do not initialize on import.
- [ ] Use the installed server SDK with synthetic local keys. Sign for exactly one opaque room and participant for at most 60 seconds. Return expiry matching the signed grant. Deny initial subscribe, publish, data, self metadata updates, recording and admin. Watch is hidden and never eligible for screen room or publication. Reject missing identifiers or configuration. Never log credentials, participant names or secrets.
- [ ] Exercise SDK verification of freshly issued test grants. Stub management calls. Check exact room, identity and permission mapping, empty sources disable publish, microphone and camera only in the main room, screen_share only in seated screen room, no screen audio. Translate failures without leaking SDK data or claiming successful removal on timeout.
- [ ] No imports from rooms, sessions, sockets, source-slot policy or other specs. No live connections, credentials from users, app startup wiring or persistence. This standalone provider makes no decision about reauthorization or room rotation.

## Decisions
Use the approved lead baseline and the existing dependencies. This unit is inert until the integration spec. Its internal types stay within media.

## Scope
- May edit only backend/src/modules/media/services/provider.ts, backend/src/modules/media/services/livekit.ts, backend/src/modules/media/index.ts and backend/tests/unit/084a.test.ts.
- Keep shared contracts, migrations, other modules, manifests, frontend and preview untouched.

## Tests
Commit test(084a) red first with the listed cases. Freeze assertions. Implement the smallest passing change. Terra verifies the exact SHA independently before fresh Astra review.

## Contract changes
None. Follow the R3 step 2 contract. Unit results alone cannot satisfy 082 or certify an integrated call.

## Boundaries
Follow astra-lead.md, CodeGraph if indexed and Ponytail. No new dependencies, .env, Cloud, remote DB, push or merge. Ask before changing scope. Use the same Git common directory as the other worker for the heavy command lock.

## Commands
The existing Vitest global setup requires disposable stores even for unit tests. Use a dedicated loopback PostgreSQL database education_online_test_084a at 127.0.0.1:5432 as camlynh and isolated Redis 127.0.0.1:16384/7 after PONG. Set DATABASE_URL and TEST_DATABASE_URL to that database and REDIS_URL and TEST_REDIS_URL to that Redis. Close owned services after testing.
- Run and test: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w backend -- tests/unit/084a.test.ts tests/unit/architecture.test.ts --maxWorkers=1`
- Check: `HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w backend` then `HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w backend`. Serialize installation with the same wrapper. No application server needed.

## Open questions
Report integration needs to Astra. Do not implement adjacent specs.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, file scope, commands and counts, Terra verdict and SHA, cleanup and outstanding issues.

## Failure semantics
A failed command, changed frozen assertion, missing Terra proof or cross-scope edit blocks acceptance.
