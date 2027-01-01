---
area: fe
depends_on: []
parallel_with: [062, 064, 065, 066]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 063 — fe-study-presence

## Goal
Separate availability from optional activity in the room. Make joining frictionless for learners of any subject.

## Acceptance criteria
- [ ] Provide Focusing, Available, Need help, Taking a break and Away, independently editable activity with Reading, Practicing, Memorizing, Writing, Listening, Researching, Coding and custom text. Explain room visibility before sharing. Allow clearing. No forced prompt.
- [ ] Follow 062/063 contract. Render confirmed presence in participant list and tiles, with accurate connected counts. Handle fallback, snapshots, other tabs, retry/rejoin, failure and switching rooms without stale text or optimistic success. Validate custom text and prevent duplicate submits.
- [ ] Replace developer-centric landing and auth examples with accurate subject-neutral examples. Preserve keyboard controls, readable labels, mobile layout and aria-pressed semantics.

## Decisions
Use the existing session lifecycle and UI patterns. Keep changes incremental and backwards compatible. No schema migration or new dependency.
Use structural optional fields compatible with the documented shape on the pre-062 branch. No unsafe casts, runtime schema forks or shared package edits. Mock server events now. Live integration follows 062.

## Scope
- May edit: frontend/src/features/room/{constants.ts,types.ts,state/,components/{ActiveRoomView,ParticipantsSidebar,VideoGrid,VideoTile}.tsx,components/presence/}, frontend/src/pages/StudyRoom.tsx, frontend/src/features/{auth/StudyRoomIllustration,landing/LandingFeatures}.tsx. Only in red commit update obsolete status expectations in frontend/tests/{ui/menu-tabs-tooltip,room/review-round-1,room/room-rhythm}.test.tsx and frontend/e2e/{interaction,redesign-room}.spec.ts retaining equivalent coverage, frontend/tests/room/r2-063.test.tsx and frontend/e2e/r2-063.spec.ts.
- Approved test scope extension after red 821b49d, before feat, separate commit only — frontend/tests/room/room-provider.test.tsx:180 may change /Stuck/i to /Need help/i. Preserve the legacy stuck payload and all other assertions. Verify this one-line diff separately, then freeze the corrected baseline.
- Approved regression extension after 7fc096c — add frontend/e2e/r2-063-rejoin.spec.ts for two-tab activity clearing and solo recovery. Wait for actual rejoin and acknowledgement. Keep previous tests unchanged. Run alongside e2e/r2-063.spec.ts.
- Must not touch: sibling specs, other areas, shared config, lockfiles, existing snapshots or unrelated tests.

## Tests
Commit test(063) red first covering each criterion in frontend/tests/room/r2-063.test.tsx and frontend/e2e/r2-063.spec.ts. Record expected failures. Preserve all tests from then on. Implement, verify and commit feat(063) separately.

## Contract changes
Use R2 062/063 in docs/memory/CONTRACTS.md.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3163`. Generate untracked config only: `sed 's/3100/3163/g' frontend/playwright.config.ts > frontend/playwright.063.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-063.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.063.config.ts e2e/r2-063.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3163 --strictPort`

## Playwright
Use playwright-cli session r2-063 at $E2E_ORIGIN. Join with legacy snapshot, change availability and activity, apply a remote update, clear activity, simulate failure and rejoin. Check participant tiles and mobile controls. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/063/ (evidence only, untracked). Report design decisions per skill.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.
