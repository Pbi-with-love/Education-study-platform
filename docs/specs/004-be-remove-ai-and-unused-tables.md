---
area: be
depends_on: [001]
parallel_with: [005]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/GLOSSARY.md, docs/specs/001-be-typescript-refactor.md]
---

# Spec 004: Remove AI, anonymous questions, unused tables and Prisma from the backend

## Goal
Runs on the TypeScript backend from spec 001 (paths below are post-refactor). Delete every AI feature, the anonymous questions feature, the 21 tables no code uses and the unused Prisma setup. The user will redesign these later. Everything else (chat, reactions, rooms, presence, pomodoro, signaling, HTTP API, knowledge feed) behaves exactly as before.

## Acceptance criteria
- [ ] AI is gone: `backend/src/ai/` is deleted, no `AiClient` or `ai` dependency reaches any factory, `config.geminiApiKey` is removed, and `@google/generative-ai` is uninstalled. Gone with it: `ai:room:ask`, `ai:private:ask`, the 4 s cold-start warm-up on the first join, the welcome message on later joins, the 10-minute inactivity hint, the debate challenge on chat, the room and user AI history clearing, and the recent-messages buffer and the message counter that only fed the AI.
- [ ] The anonymous questions feature is gone: no `question:ask` or `question:upvote` handler, no `src/socket/handlers/questions.ts`, no `questions` state in `RoomStore`, and no `questions` field in `room:joined`. This also removes the known `senderUserId` leak.
- [ ] Black-box behaviour (socket tests): emitting `ai:room:ask` (as host), `ai:private:ask`, `question:ask` or `question:upvote` gets no event back within 1 s. `room:joined` keys are exactly `roomId, sessionId, participants, selfSocketId, phase, pomodoroState, isLurker`, for a normal join and for a lurker. `chat:send` still emits `chat:new` with the same shape. No `ai:room:new` reaches anyone within 5 s after a first join or a second join, or after 5 chat messages in `DISCUSSION` with `Math.random` stubbed to `0`.
- [ ] No AI timers: during a join plus 5 chat messages, a `vi.spyOn(globalThis, 'setTimeout')` (calling through) records no call with a delay of `4000`, `1500` or `600000`. This test is red on the 001 code.
- [ ] `backend/schema.sql` no longer creates any of the 21 tables (list under Decisions), nor their indexes, triggers or the two `ALTER TABLE direct_conversation_members` statements. The 17 remaining tables, their indexes and triggers, and the `room_messages.message_type` CHECK (which still allows `'ai'` for old rows) are unchanged.
- [ ] `backend/scripts/drop-unused-tables.sql` is a single transaction that runs `DROP TABLE IF EXISTS <the 21 tables> CASCADE;`. `npm run db:drop-unused` runs it through the existing schema applier. A test runs the script twice on the test DB, and both runs exit 0. Then `information_schema.tables` holds none of the 21 tables, and it still holds all 17 kept tables after `schema.sql` is applied again.
- [ ] `backend/prisma/` and `backend/prisma.config.ts` are deleted, `@prisma/client` and `prisma` are uninstalled, and `DIRECT_URL` is removed from `backend/.env.example` (only Prisma used it).
- [ ] Grep checks, each of which prints nothing:
  - `grep -rniE "gemini|generative-ai|AiClient|ai:room|ai:private|question:|warmup|inactivity|debate|prisma" backend/src backend/scripts backend/package.json backend/package-lock.json`
  - `grep -rnwE "whiteboards|whiteboard_events|user_weekly_summaries|user_contributions|user_connections|topic_relations|shared_notes|shared_note_revisions|room_invites|room_daily_metrics|pomodoro_participants|notifications|event_logs|direct_messages|direct_conversations|direct_conversation_members|auth_accounts|ai_user_insights|ai_stuck_signals|ai_room_summaries|ai_interactions" backend/src backend/scripts backend/schema.sql | grep -v drop-unused-tables.sql`
  - `grep -rn "setTimeout" backend/src | grep -vi pomodoro`
- [ ] Every 001 test not listed under "Deleted tests" passes and is not modified. The only exception is the unit-test edit allowed under Decisions. `npm run typecheck` exits 0.

## Decisions (Opus's call, override if wrong)
- The 21 tables to remove: `whiteboards, whiteboard_events, user_weekly_summaries, user_contributions, user_connections, topic_relations, shared_notes, shared_note_revisions, room_invites, room_daily_metrics, pomodoro_participants, notifications, event_logs, direct_messages, direct_conversations, direct_conversation_members, auth_accounts, ai_user_insights, ai_stuck_signals, ai_room_summaries, ai_interactions`. No kept table has an FK to any of them (checked), so `CASCADE` drops only their own constraints, indexes and triggers.
- The drop script is separate from `schema.sql`. Reason: `schema.sql` describes the target state and stays non-destructive. Dropping tables is a one-off that someone must choose to run. No migration framework.
- `scripts/apply-schema.ts` takes an optional file path argument (default `schema.sql`), and `"db:drop-unused": "node scripts/apply-schema.ts scripts/drop-unused-tables.sql"`. Reason: this reuses the existing applier, so no new runner is needed and no `psql` dependency.
- The knowledge feed query and response are unchanged. Old `'ai'` rows still show up in it, with `senderName` defaulting to `'AI Assistant'`. Reason: the plan says no other behaviour change.
- The deleted tests (feat commit, allowed because the feature is gone): `tests/integration/socket/ai.test.ts` and `tests/integration/socket/questions.test.ts`. Inside other 001 test files, only the `it` blocks that assert removed behaviour are deleted whole: the warm-up and welcome `ai:room:new` on join, `room:joined.questions`, the debate challenge on chat, and the unit tests for "question upvote toggle" and the "chat AI-trigger rule". Never edit an assertion in a test that is kept. `worker_done` lists every deleted file and `it` title.
- One allowed unit-test edit: if a kept unit test passes `ai`/a fake `AiClient` into a factory whose signature no longer has it (TypeScript excess-property error), remove only that argument. List each such edit.
- `tests/helpers/gemini-fetch.ts` and the `GEMINI_API_KEY=test-key` line in `boot.ts` stay. Reason: helpers are read-only, an unused env var is harmless, and the fail-closed stub also proves that no Google call happens.
- The 004 tests live in new files only (listed below), so no 001 file has to change to host them.
- `room:joined` drops the `questions` key entirely rather than sending `[]`. Reason: the feature is gone, and FE spec 005 removes the consumer in parallel.
- Docs outside BE that Opus updates later (not the worker): `docs/database-design.md` (mark the 21 tables "removed 2026-12-21, to be redesigned"), `docs/memory/ARCHITECTURE.md` (Gemini, Prisma), `docs/memory/CONVENTIONS.md` BE lines that mention the AI client and the Gemini fake, `docs/db-review.md` D7/D8 (D7 is done, D8 is superseded).

## Scope
- May edit: `backend/src/**`, `backend/scripts/**`, `backend/tests/unit/**` (deletions and the one allowed edit only), `backend/tests/integration/**` (new 004 files, plus deletions as listed), `backend/schema.sql`, `backend/package.json`, `backend/package-lock.json`, `backend/.env.example`; delete `backend/prisma/**`, `backend/prisma.config.ts`
- Must not touch: `backend/tests/helpers/**`, `backend/tests/global-setup.ts`, `backend/vitest.config.ts`, `backend/.env`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(004)` red first; tests are read-only after that commit.
- `backend/tests/integration/socket/no-ai.test.ts`: the removed events get no response; no `ai:room:new` after a first join, a second join, or 5 DISCUSSION chats with `Math.random` → 0 (wait 5 s of real time); the `setTimeout` spy check; `chat:new` shape unchanged.
- `backend/tests/integration/socket/room-joined-shape.test.ts`: exact `room:joined` key set, for a normal join and for a lurker.
- `backend/tests/integration/db/drop-unused-tables.test.ts`: spawn `node scripts/apply-schema.ts scripts/drop-unused-tables.sql` twice with `DATABASE_URL=<TEST_DATABASE_URL>?sslmode=disable`, both exit 0; none of the 21 tables exist; apply `schema.sql` again, and still none of the 21 exist while all 17 kept tables do.
- Runner setup: none (it is all in place from 001).

## Contract changes
- `docs/memory/CONTRACTS.md` Baseline API: `room:join` and `chat:send` no longer list AI emits. The `question:*` and `ai:*` events, the `question:new`, `question:upvoted`, `ai:room:new` and `ai:private:new` payloads, the `AiRoomMessage` shape and `room:joined.questions` are moved to a "Removed (spec 004)" section with status `removed (spec 004)`. The knowledge feed entry is unchanged.

## Boundaries
- Always: run `npm test` and `npm run typecheck` before reporting, follow `docs/memory/CONVENTIONS.md`, keep every other SQL statement, message string and emit target identical, smallest diff that passes. Tests only ever touch `TEST_DATABASE_URL` and `TEST_REDIS_URL`.
- Ask first (via `orca orchestration ask`): any dependency added, any schema change beyond removing the 21 tables, edits outside scope, a 001 test that fails for a reason other than a removed feature.
- Never: run the drop script against the `.env` database, change chat, reactions or the knowledge feed, edit a kept 001 test (beyond the one allowed unit edit), edit or delete tests after the `test(004)` commit, write `docs/memory` or `docs/specs`, commit secrets, push or merge.

## Open questions
- Should old `'ai'` rows stay in the knowledge feed? Default: yes, unchanged (the plan says the feed query stays). The user may want them filtered out later.
- Existing dev and production DBs keep the 21 tables until someone runs `npm run db:drop-unused`. Default: the user runs it by hand, and the worker never runs it outside the test DB.

## Commands
- Prereq: spec 001 is merged; Postgres and Redis are running locally; `cd backend && npm install`
- Test: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test && npm run typecheck`
- Run: `cd backend && lsof -nP -iTCP:4000 -sTCP:LISTEN; HOST=127.0.0.1 PORT=4000 npm start` then `curl -s http://127.0.0.1:4000/health`

## Playwright
None (no UI).

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; the test output re-run by the worker lead (command + pass/fail counts)
- Output of the grep checks, `npm run typecheck`, and `npm start` + `/health`
- The list of deleted test files and `it` titles, plus any allowed unit-test edits
- Open issues / assumptions

## Failure semantics
A non-zero test exit, or a test changed after the red commit, means the task failed (not a deliverable).
