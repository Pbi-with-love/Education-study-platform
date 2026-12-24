---
area: be
depends_on: [013]
parallel_with: [020, 021]
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 014: Versioned migrations and live-state guards

## Goal
Replace the re-runnable `backend/schema.sql` with versioned SQL migrations run by node-pg-migrate. Make the database itself guarantee one open session per room and one open attendance row per user in a session.

## Acceptance criteria

**Migrations**
- [ ] `backend/migrations/0001_baseline.sql` has the same statements as today's `backend/schema.sql`, minus its `BEGIN;` and `COMMIT;` (node-pg-migrate wraps the run in a transaction). Every `IF NOT EXISTS`, `CREATE OR REPLACE` and `DROP TRIGGER IF EXISTS` stays, so it is a no-op on a database that already has the schema.
- [ ] `backend/migrations/0002_live-state-guards.sql` first locks `room_sessions`, `session_participants` and `room_messages` (`LOCK TABLE`), then does these steps in this order:
  1. **Duplicate open sessions.** Per room, keep the oldest open one (`started_at`, then `id`). For the others, set `ended_at` to the latest `COALESCE(left_at, joined_at)` of their participants, and never earlier than `started_at`.
  2. **Open participant rows that must close.** These are rows whose session has ended, and rows that are not the oldest open one (`joined_at`, then `id`) for the same session and user. Set `left_at = joined_at`.
  3. **D1:** unique index `uq_room_sessions_open` on `room_sessions (room_id) WHERE ended_at IS NULL`.
  4. **D2:** unique index `uq_session_participants_open` on `session_participants (session_id, user_id) WHERE left_at IS NULL`.
  5. **`session_participants.last_seen_at TIMESTAMPTZ`:** add it nullable, backfill `COALESCE(left_at, joined_at)`, then set `DEFAULT now()` and `NOT NULL`.
  6. **D5:** fill `room_messages.room_id` from the message's session where it is NULL, delete only rows that still have no room, then `SET NOT NULL`.
- [ ] A new empty database and a database built from the old `schema.sql` both reach the same schema with the same single command. Running it again exits 0 and changes nothing.

**Scripts and clean-up**
- [ ] `backend/package.json` has `"db:migrate": "node-pg-migrate up -s public -s extensions --ignore-pattern '\\..*|.*\\.md' --no-verbose"`. `db:apply` and `db:drop-unused` are gone.
- [ ] Deleted: `backend/schema.sql`, `backend/scripts/apply-schema.ts`, `backend/scripts/drop-unused-tables.sql`, `backend/tests/integration/db/drop-unused-tables.test.ts`.
- [ ] `README.md` (project tree line and the `db:apply` line) and the status note at the top of `docs/database-design.md` point to `backend/migrations/` and `npm run db:migrate`. No other line in those files changes.
- [ ] `grep -rnE "schema\.sql|db:apply|drop-unused|apply-schema" README.md backend docs/database-design.md --exclude-dir=node_modules` finds nothing except mentions of the legacy fixture in `backend/tests/` and the adoption note in `backend/migrations/README.md`.
- [ ] `npm run db:seed` still works, run twice, on a migrated database (the existing `seed.test.ts` passes unchanged; `seed.ts` needs no edit).

**Application code**
- [ ] Two parallel joins by the same new member both return 200 with the same `sessionId`. The room has one `room_members` row and one open `session_participants` row for that user.
- [ ] Two parallel joins by different users, in an active room with no open session, both return 200 with the same `sessionId`. The room has exactly one open session.
- [ ] HTTP and socket behaviour is otherwise unchanged. Every other existing test passes unedited.

**User guide**
- [ ] `backend/migrations/README.md` contains everything listed under "Remote guide" below.

## Decisions (Opus's call, override if wrong)
- **Adoption: the baseline stays idempotent; no `--fake`.** One command is right for both new and existing databases. `--fake` on the wrong database would mark a schema as present when it is not. Tried on 2026-12-24 with node-pg-migrate 9.0.1 and Postgres 17: the fresh and adopted `pg_dump --schema-only` outputs were identical.
- **CLI flags.** The tool sets `search_path` to `public` only, and Supabase keeps `uuid-ossp` and `citext` in the `extensions` schema, hence `-s public -s extensions` (a missing schema is harmless locally). The tool loads every file in the folder as a migration, hence the pattern that skips dotfiles and `README.md`.
- **Closed duplicates get `left_at = joined_at`** (zero minutes). The real leave time is unknown, `now()` would add weeks of fake study time, and the kept oldest row already covers the period.
- **Step 2 covers every ended session**, not only those ended in step 1. An open row in an ended session is always wrong, and today it adds study minutes forever.
- **Forward only:** no down section in the SQL files, so `down` is refused. Undo with a new migration or the backup.
- **Join uses `ON CONFLICT DO NOTHING`, then reads.** `openSession` and `insertViewer` name the partial index predicate in their conflict target. If the read after a conflict finds no open session, the room was closed at that moment: throw the existing 409 `This room is closed.`
- **`room_members` has the same race** (check, then insert, on a unique key), and it makes a parallel join fail with 500 before the session code runs. Replace `member` / `updateMember` / `insertMember` with one upsert that keeps today's effect: set `role`, `member_status = 'active'` and `last_joined_at`. Today a host who re-joins becomes `member`; keep that here, roles belong to a later spec.
- **`last_seen_at` is only a column here.** The heartbeat and the sweeper that use it come with the presence spec.
- **No new module folders.** Edit `roomService.ts` and `roomRepository.ts` in place; the move to `modules/` belongs to the specs that rework them.

## Scope
- May edit: `backend/migrations/**`, `backend/package.json` (`scripts` only), `backend/schema.sql` (delete), `backend/scripts/apply-schema.ts` and `backend/scripts/drop-unused-tables.sql` (delete), `backend/src/services/roomService.ts`, `backend/src/repositories/roomRepository.ts`, `backend/tests/global-setup.ts`, `backend/tests/helpers/migrate.ts` (new), `backend/tests/fixtures/**` (new), the test files listed below, and only the lines named above in `README.md` and `docs/database-design.md`
- Must not touch: any `package-lock.json`, dependencies, `backend/tests/helpers/env.ts`, `backend/scripts/seed.ts`, `.github/**`, `packages/**`, `frontend/**`, `docs/memory/**`, other specs

## Tests (written test-first by the area worker)
Worker commits `test(NNN)` red first; tests are read-only after that commit. The whole suite is red at that commit, because the global setup calls `db:migrate`, which does not exist yet.
- `backend/tests/fixtures/legacy-schema.sql`: an unedited copy of today's `schema.sql`.
- `backend/tests/helpers/migrate.ts`: `migrate(databaseUrl)` runs `npm run db:migrate` in `backend/` with `DATABASE_URL` set explicitly, and throws with the command's output on a non-zero exit. The tests therefore run the same command as the user.
- `backend/tests/global-setup.ts`: use `migrate()` instead of reading `schema.sql`. **Exclude `pgmigrations` from the `TRUNCATE`**; otherwise the next run replays 0002 and fails.
- `backend/tests/integration/db/drop-unused-tables.test.ts`: delete it in the red commit (its script is removed).
- `backend/tests/integration/db/migrations.test.ts`: creates and drops its own databases, named after the test database plus a suffix (`<test db>_fresh`, `<test db>_adopted`), so every name starts with `education_online_test_`. Use `DROP DATABASE IF EXISTS ... WITH (FORCE)` before and after.
  - Fresh and adopted databases are equal in columns (`information_schema.columns`), indexes (`pg_indexes`), constraints (`pg_constraint` with `pg_get_constraintdef`), and triggers. Both list exactly the files in `migrations/` in `pgmigrations`.
  - The adopted database is filled before migrating with: two open sessions in one room, a duplicate open participant row, an open participant in the newer session, a message with only a session, and a message with neither room nor session. Assert the exact result of steps 1, 2, 5 and 6, and that a normal room, message and closed participant row are unchanged.
  - A second open session, a second open participant row and a message without a room are rejected (`23505`, `23505`, `23502`). A new session after the first one ended, and a re-join after leaving, are accepted.
  - A second `migrate()` succeeds and leaves `pgmigrations` unchanged.
- `backend/tests/integration/http/join-race.test.ts`: the two parallel-join criteria. Make the race certain instead of hoping for it: from a separate client, open a transaction and `LOCK TABLE <table> IN SHARE ROW EXCLUSIVE MODE` (reads pass, inserts wait), start both joins, poll `pg_locks` until two requests wait on that table, then commit. Lock `room_members` for the same-user case and `room_sessions` for the two-user case (end the room's session with SQL first).
- Runner setup: none.

## Remote guide (content of `backend/migrations/README.md`)
Agents never run this against a remote database. Write it for the user, in this order:
1. **Which connection.** Use the Supabase direct connection or the **session** pooler (port 5432). Do not use the transaction pooler (port 6543): the migration takes a session-level advisory lock, which that pooler does not keep.
2. **SSL.** End the URL with `?sslmode=no-verify`, which matches how the app connects today. With `sslmode=require`, `pg` 8 verifies the certificate and can refuse the connection.
3. **Set the URL without leaving the password in shell history** (from `backend/`): `read -rs DATABASE_URL && export DATABASE_URL`. A variable set in the shell wins over `backend/.env`; without it the command uses `backend/.env`.
4. **Back up:** `pg_dump "<same URL with sslmode=require>" -Fc -f backup-before-014.dump` (libpq does not know `no-verify`). Keep the file out of git.
5. **See what 0002 will change:** read-only `SELECT count(*)` queries for extra open sessions, open participant rows that will be closed, messages that will get a room, and messages that will be deleted.
6. **Stop the backend, run `npm run db:migrate`, then start the new version.** The same command does the first adoption and every later upgrade. If it fails, everything rolls back.
7. **Check:** `SELECT name, run_on FROM pgmigrations ORDER BY id;`, then `unset DATABASE_URL`.

Also state the rules for adding a migration: next number as `NNNN_<slug>.sql`, no `BEGIN`/`COMMIT`, never edit a merged file, forward only.

## Contract changes
- none

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command: these scripts fall back to `backend/.env`, which may point at the remote database.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond 0002, edits outside scope, a test or contract that looks wrong, `node-pg-migrate` missing after `npm install`
- Never: connect to a remote database, read or print `backend/.env`, create or drop a database whose name does not start with `education_online_test_`, add tables for later specs, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Messages with neither a room nor a session are deleted for good. Default: delete, since no query can show them; the guide counts them first and takes a backup.
- If the remote schema was changed by hand, the baseline does not detect the difference (`IF NOT EXISTS` skips existing tables). Default: accept it; 0002 fails and rolls back if something it needs is missing.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_014`
- Test: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_014 TEST_REDIS_URL=redis://127.0.0.1:6379/15 npm test && npm run typecheck`
- Run: `cd backend && DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_014?sslmode=disable' npm run db:migrate`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Output of the `grep` criterion and of `db:migrate` run twice on the local test database
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
