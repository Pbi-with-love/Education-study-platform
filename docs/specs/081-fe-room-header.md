---
area: fe
depends_on: [070, 072]
parallel_with: [079, 080]
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 081 — fe-room-header

## Goal
Keep watcher information and room controls legible together on phones.

## Acceptance criteria
- [ ] At 375×812 and 320px with long room title and topic, viewer badge and one or many watchers, preserve full watcher count text with at least 8px separation from Invite and Leave. No orphan separator when topic cannot fit. Keep full topic accessible. No horizontal overflow.
- [ ] Preserve permissions, viewer privacy, keyboard order, timer, call controls and 44px targets. Exercise zero, one and multiple watchers, active timer and resizing. Keep desktop compact.

## Decisions
Use responsive wrapping of metadata within the title column. Reproduce the Wave 3 finding in ../r2-wave3-live-check/artifacts/screenshots/integrate-r2-wave3/075-viewer-375.png.

## Scope
- May edit: frontend/src/features/room/components/RoomHeader.tsx, frontend/tests/room/r2-081.test.tsx and frontend/e2e/r2-081.spec.ts.
- Must not touch: existing tests, snapshots, dependencies or backend.

## Tests
Commit test(081) red first with new unit and E2E cases for these criteria. Freeze tests then implement with Hydrogen and commit feat(081) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3187`. Generate untracked config only: `sed 's/3100/3187/g' frontend/playwright.config.ts > frontend/playwright.081.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-081.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.081.config.ts e2e/r2-081.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3187 --strictPort`

## Playwright
Use playwright-cli session r2-081 at $E2E_ORIGIN. Verify viewer and member flows with long names and active timer, keyboard and bounding boxes. Include 072 timer regression. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/081/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Independent review regression
After be5667f add frontend/e2e/r2-081-pointer.spec.ts. At 320px separate timer and media controls. An unforced tap on Cancel Pomodoro must cancel once without unmuting or requesting media. Verify unobstructed 44px targets and prior watcher spacing. Commit the failing regression separately before the fix. Keep previous tests frozen.

Approved exception msg_6240bdd37a46 for 38a5782 line 237 only. Add exact: true to the negative Mute microphone locator in a separate commit because substring matching also selects Unmute microphone. Preserve all event, media and pointer assertions.

Approved telemetry correction msg_01a8145c4c20 after f70f15b. In a separate test commit, adjust only r2-081-pointer.spec.ts telemetry and optionally add an onClientEvent observer to frontend/e2e/helpers/fake-socket-io.ts at the parsed client event. Leave mock responses and assertions intact. Verify room:join and pomodoro:cancel reach the observer.
