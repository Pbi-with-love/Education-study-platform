---
area: fe
depends_on: ["059"]
parallel_with: ["058", "048"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, frontend/docs/style-guide.md]
---

# Spec 060 — Clear names in open room chats

## Goal
Apply the 059 room event immediately so a reader sees the same authors as after a reload.

## Acceptance criteria
- [ ] Subscribe to room:authors-cleared on the active socket and unsubscribe on cleanup. Ignore stale connections and other rooms.
- [ ] Match messageIds to loaded messages and acceptedAnswer.messageId. Set senderName to Deleted user, senderUserId and senderAvatarUrl to null. Remove stale profile links. Keep text, order, question state, reactions, scroll position and unrelated authors intact.
- [ ] Repeated batches and unloaded IDs are safe. A history request started before the event cannot restore a cleared name. Scope retained IDs to the room session and reset on exit. Never identify an anonymous asker.

## Decisions
Use existing deleted-user rendering and the room state reducer. No new controls or announcements.

## Scope
- May edit frontend/src/features/room/state/, frontend/tests/room/authors-cleared.test.tsx and frontend/e2e/room-authors.spec.ts. Save evidence under artifacts/screenshots/060/.
- Must not touch shared fixtures, runner config in git, admin entry, posts, backend, dependencies or contracts.

## Tests
Commit test(060) red before implementation and freeze both test files. Cover each criterion including stale history, a second batch, a closed connection and a rendered accepted answer.

## Contract changes
None. Use 059 in CONTRACTS.md.

## Boundaries
Follow docs/agents/fe.md with Neon and Hydrogen. Ask via Orca for scope changes. Never read .env files, access demo ports, push or merge.

## Open questions
None.

## Commands
- From root run npm ci. Export `E2E_ORIGIN=http://127.0.0.1:3160` in every test shell. Use a unique playwright-cli session for 060. Keep the 058 worktree and demo untouched.
- Before 058 merges, create a temporary copy immediately before each Playwright run in frontend/ using `cp -R e2e e2e-060-tmp` with an absent destination. In the copy only run `find e2e-060-tmp -name '*.ts' -exec sed -i '' 's|http://127.0.0.1:3100|http://127.0.0.1:3160|g' {} +`. Generate the temporary config with `sed -e 's/3100/3160/g' -e 's|./e2e|./e2e-060-tmp|g' playwright.config.ts > playwright.060.config.ts`. Verify only the origin differs in copied tests. Remove the temporary copy and config after each run. Never stage them. After 058 merges, use the normal e2e folder and change only the config port.
- Test: `npm run lint -w frontend && npm run typecheck -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run build -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.060.config.ts`
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3160 --strictPort`

## Playwright
Use playwright-cli at 127.0.0.1:3160 with isolated fixtures. At 1440, 1024 and 375 show a chat and accepted answer, deliver the event, and confirm the old name and avatar disappear without reload. Verify another participant stays unchanged. Capture before and after.

## Evidence required in worker_done
Report SHAs, paths, command counts, design, swarm and test evidence, screenshots and uncovered cases.

## Failure semantics
Fail on nonzero final checks or changed red tests.
