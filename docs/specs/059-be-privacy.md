---
area: be
depends_on: ["026b", "036", "042", "055"]
parallel_with: ["058", "048", "053", "054"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 059 — Group notes, removed followers and room authors

## Goal
Keep privacy choices stable across membership changes and let open room chats clear stale names.

## Acceptance criteria
- [ ] Leaving a group or being removed clears the departing pinner's group sharing in the same transaction. Cover group chat and group room notes. Rejoining never republishes them. Explicit sharing works again. Preserve other members, other groups, private copies, public consent and posts. A failed departure changes nothing.
- [ ] GET /api/social/removed returns the same removed person, fields, order, since and pagination before, during and after suspension. No suspension signal. Preserve deletion, allow-again and existing following/followers filtering.
- [ ] After a committed account deletion, sockets in each affected room receive room:authors-cleared for retained visible messages by that account. Include answers. No event for an unrelated room, group chat, anonymous question alone, failed deletion or rollback. Two tabs deleting one account do not duplicate events. Preserve the existing disconnect and host transfer.
- [ ] Test that payloads contain only the contracted keys and that reloading yields deleted-user fields while preserving message text. No private identity or anonymous asker correlation.

## Decisions
- Use the existing post-commit release hook in discussion and the transaction client. Send room-local message IDs in batches of at most 100. The Neon follow-up will clear sender fields in loaded chat and accepted answers. No UI work here.
- Limit the suspension exception to the owner's removed list.

## Scope
- May edit backend/src/modules/{groups,discussion,social,identity}/, backend/src/main/container.ts and the backend tests below. The only shared change allowed is the server event signature in packages/contracts/src/socket.ts.
- Must not touch frontend, docs, schema, dependencies, other events or unrelated tests.

## Tests (test first)
Legacy exception outside the frozen test paths: in backend/tests/integration/http/social-account.test.ts change only the suspension case name and its last assertion. Require exactly c in b's removed list while c is suspended. Preserve the empty list after account deletion. Commit separately.
Commit failing test(059) first. Freeze those tests. Use backend/tests/integration/http/{notes,follow,social-privacy}.test.ts and backend/tests/integration/socket/delete-account.test.ts. Include positive controls and a bounded socket acknowledgement barrier for absence checks.

## Contract changes
See CONTRACTS.md for room:authors-cleared, note membership and GET /api/social/removed.

## Boundaries
- Always follow docs/agents/astra-lead.md Sol rules and conventions. Use tx throughout each transaction.
- Ask via Orca before scope, dependencies or contract changes.
- Never read .env files, access remote stores, use demo ports, push, merge or edit red tests.

## Open questions
None.

## Commands
- From the new worktree root run npm ci. Use a clean worktree without env files. Create the local database once with `createdb -h 127.0.0.1 -U camlynh education_online_test_059`. Start a dedicated Redis once on a free port with `redis-server --bind 127.0.0.1 --port 6459 --save '' --appendonly no --daemonize yes --pidfile /tmp/ghostshark-059-redis.pid`. Keep both for review.
- Export in every shell before tests or run: `export DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_059 TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_059 REDIS_URL=redis://127.0.0.1:6459/9 TEST_REDIS_URL=redis://127.0.0.1:6459/9`.
- Test: `bash scripts/heavy.sh npm test -w backend -- tests/integration/http/notes.test.ts tests/integration/http/follow.test.ts tests/integration/http/social-privacy.test.ts tests/integration/socket/delete-account.test.ts tests/unit/architecture.test.ts --maxWorkers=2`
- Checks: `npm run typecheck -w backend && npm run lint -w backend && npm run typecheck -w @nexus/contracts && npm run lint -w @nexus/contracts`. Include related tests of changed files per Sol rules.
- Run: `HOST=127.0.0.1 PORT=4159 JWT_ACCESS_SECRET=local059a JWT_REFRESH_SECRET=local059b npm start -w backend`

## Evidence required in worker_done
Base, red and green SHAs, paths, commands and counts, event evidence, uncovered cases, contract needs, local stores and issues.

## Failure semantics
Fail on a nonzero final check or changes to red tests.
