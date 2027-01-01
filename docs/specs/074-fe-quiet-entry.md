---
area: fe
depends_on: [058]
parallel_with: [073, 075]
reads: [docs/memory/R2-STUDY-SPACE.md, docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 074 — fe-quiet-entry

## Goal
Let a learner join as a participating member with both devices off for this visit, even if saved defaults are on.

## Acceptance criteria
- [ ] Offer an explicit one-step camera-off and mic-off member action on RoomPreview when either device is selected. Explain that membership is visible and preferences stay unchanged. When both are already off, avoid duplicate actions. Distinguish Watch silently and preserve the ordinary Join room flow.
- [ ] Call the existing onJoin(roomId, false, false) once. Verify the join intent, no device acquisition for this action, and no preference writes. Preserve invite handling, room identity, ordinary switches and Watch permissions. Never call onWatch or change the room mode.
- [ ] Respect join.allowed, refusal messages, busy and admin restrictions. Prevent repeat submits while joining, indicate which action is pending, recover on failure and use current room data after a preview refresh. Test keyboard operation and readable phone controls.
- [ ] Keep touch targets accessible, focus visible, keyboard order predictable and all actions reachable without horizontal overflow at 375, 1024 and 1440. Use the existing design system.

## Decisions
This is the personal quiet-entry slice of room modes. A per-visit action avoids changing saved settings or enforcing silence for peers. Keep timer and chat behaviour intact.

## Scope
- May edit: frontend/src/features/room/components/RoomPreview.tsx, frontend/tests/room/r2-074.test.tsx and frontend/e2e/r2-074.spec.ts.
- Must not touch: sibling paths, existing tests, lockfiles, shared configs, backend or contracts.

## Tests
Commit test(074) red first in frontend/tests/room/r2-074.test.tsx and frontend/e2e/r2-074.spec.ts covering the criteria. Record the expected failures. Freeze tests then implement with Hydrogen, verify and commit feat(074) separately.

## Contract changes
None.

## Boundaries
Follow docs/agents/_shared.md and docs/agents/fe.md. Ask via Orca for scope changes. Never read .env files, touch a remote DB, use demo ports, push or merge. Use a clean new worktree, npm ci at root once. Never copy env files. No new dependencies.

## Open questions
None blocking.

## Commands
- From root in every shell: `export E2E_ORIGIN=http://127.0.0.1:3174`. Generate untracked config only: `sed 's/3100/3174/g' frontend/playwright.config.ts > frontend/playwright.074.config.ts`. Check port first. Use isolated mocked fixtures. Stop manual Vite before Playwright suite.
- Test: `bash scripts/heavy.sh npm test -w frontend -- tests/room/r2-074.test.tsx --maxWorkers=2 && bash scripts/heavy.sh npm run typecheck -w frontend && bash scripts/heavy.sh npm run lint -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.074.config.ts e2e/r2-074.spec.ts`
- Neon full unit gate: `HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- --maxWorkers=2`. Full combined e2e and build after integration.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3174 --strictPort`

## Playwright
Use playwright-cli session r2-074 at $E2E_ORIGIN. Start with both devices remembered on. Join with devices off, check media and member status, leave and confirm preferences. Exercise normal join, denied join, retry and Watch silently. Neon checks screenshots at 1440, 1024 and 375 in artifacts/screenshots/074/ (evidence only, untracked). Report design decisions per skill. Close all owned browser sessions even on failure, verify cleanup before reporting.

## Evidence required in worker_done
One consolidated report with base, red and candidate SHAs, changed paths, verification evidence per worker, exact commands and counts, contract needs, screenshot paths where applicable and gaps.

## Failure semantics
A nonzero final check or edited red tests fails the task. Report missing evidence explicitly.

## Approved test fixture correction
After a9f6e75 only, correct the preview stub at line 274 to match the exact ?inviteCode=secret-code-74 query used by getRoomPreview. Separate test-only commit. Preserve all assertions and freeze corrected tests.

## Pending entry regression
After 9cbbcc6 add only frontend/tests/room/r2-074-pending.test.tsx in a separate failing test commit. Freeze existing tests. Disable both switches while joining, preserving denial rules. Verify pending status, unchanged preferences, no duplicate submit and recovery after failure. Run the new file with the original tests. At 375px delay the join response with only camera selected, verify keyboard behaviour and open Chat after success to confirm member access.
