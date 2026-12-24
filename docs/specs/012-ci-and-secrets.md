---
area: be
depends_on: []
parallel_with: [013, 014, 020]
reads: [docs/memory/CONVENTIONS.md]
---

# Spec 012: CI, secret scan and a looser local test-store guard

## Goal
Run the existing backend and frontend checks on every pull request, stop new secrets from landing, and remove the file that leaked one. Let each worktree (and CI) use its own local test database, while still refusing anything that is not a dedicated local test store.

## Acceptance criteria
**Leaked file**
- [ ] `CLAUDE_AlreadyImplement.md` is deleted. Its contents are never quoted in code, commits, logs or reports.

**Test-store guard (`backend/tests/helpers/env.ts`)**
- [ ] Exports a pure function `testStores(databaseUrl: string | undefined, redisUrl: string | undefined): { databaseUrl: string; redisUrl: string }`. It returns the database URL with `?sslmode=disable` appended and the Redis URL unchanged, or throws the current error message (`Set TEST_DATABASE_URL and TEST_REDIS_URL to the dedicated local test stores`). The message never includes the URL.
- [ ] Accepted database URL: scheme `postgres` or `postgresql`; any user, optional password; host `127.0.0.1` or `localhost`; optional port; database `education_online_test` or `education_online_test_<suffix>` with suffix `[a-z0-9_]+`.
- [ ] Accepted Redis URL: `redis://`, host `127.0.0.1` or `localhost`, optional port, database index 1 to 15, no credentials.
- [ ] Everything else throws: a missing value, a remote host, another database name, Redis index 0, 16 or none, and any query string or fragment.
- [ ] The module still exports `databaseUrl` and `redisUrl`, computed at import from `TEST_DATABASE_URL` and `TEST_REDIS_URL`, so `global-setup.ts`, `boot.ts`, `fixtures.ts` and `drop-unused-tables.test.ts` need no edit and a bad value still stops the run before any connection.

**Workflow (`.github/workflows/ci.yml`)**
- [ ] Triggers: `pull_request`, and `push` to `main`. Top-level `permissions: contents: read`. All jobs run on `ubuntu-latest`.
- [ ] It has three independent jobs. Each uses `actions/checkout@v7` with `persist-credentials: false`; `backend` and `frontend` then use `actions/setup-node@v7` with Node 24 and `cache: npm`, and run `npm ci` at the repo root.
- [ ] `backend`: services `postgres:17` and `redis:7`, both with health checks and published on 5432 and 6379. Postgres uses `POSTGRES_HOST_AUTH_METHOD: trust` and `POSTGRES_DB: education_online_test`. Job env is `TEST_DATABASE_URL: postgres://postgres@127.0.0.1:5432/education_online_test` and `TEST_REDIS_URL: redis://127.0.0.1:6379/15`. Steps: `npm run typecheck -w backend`, `npm test -w backend`.
- [ ] `frontend`: `npm run typecheck -w frontend`, `npm test -w frontend`, `npm run build -w frontend`. A comment says Playwright e2e is left out because the screenshot baselines are darwin-only.
- [ ] `secrets`: no Node and no `npm ci`. It scans the checked-out working tree with `docker run --rm -e GITLEAKS_CONFIG_TOML -v "$PWD:/repo:ro" ghcr.io/gitleaks/gitleaks:v8.30.1 dir /repo --redact -v`. A comment says why it does not scan history: an old, leaked password remains there, so a full-history scan would always fail.
- [ ] The scan step sets `GITLEAKS_CONFIG_TOML` to the config under `Scan config`. With it, the scan reports findings on the base commit and none on the final commit.

## Scan config
Gitleaks' default rules do not detect the leak that prompted this spec (checked with 8.30.1). These two extra rules do, and the rest of the tree is clean with them. Copy as is:
```toml
[extend]
useDefault = true

[[rules]]
id = "store-url-password"
description = "Database or Redis URL with a password on a non-local host"
regex = '''(?i)\b(?:postgres(?:ql)?|rediss?)://[^\s:/@]*:([^\s/]+)@[^\s/:@]+'''
keywords = ["postgres", "redis"]
[[rules.allowlists]]
regexTarget = "match"
regexes = ['''@(?:127\.0\.0\.1|localhost)$''']

[[rules]]
id = "password-in-prose"
description = "Password written in backticks in a document"
regex = '''(?i)\b(?:password|passwd|mật khẩu)\b[^`\n]{0,40}`([^`\s]{3,}[@!#$%^&*][^`\s]*)`'''
keywords = ["password", "passwd", "mật khẩu"]
```

## Decisions (Opus's call, override if wrong)
- Match the whole URL with two anchored regexes instead of parsing it. Why: `pg` lets `?host=` in the query override the URL host (checked), so a check on the parsed hostname alone could pass a remote database. A full match refuses every query string.
- Scan the working tree, not a commit range. Why: one command, with no base-SHA handling. Known limit: a secret added and removed within the same PR is not caught.
- Run gitleaks from its official container image. Why: no third-party action, licence key or download step.
- Keep the scan config inside `ci.yml`. Why: gitleaks reads `GITLEAKS_CONFIG_TOML`, so no extra root file is needed.
- Postgres `trust` auth in CI. Why: the database is thrown away after the job, and the workflow then holds no password.
- Write the workflow for the state after spec 013 (npm workspaces, one root lockfile). Before 013 merges, root `npm ci` cannot run, so local evidence uses the per-package commands below.
- Leave the mentions of the deleted file in `docs/`. Why: they record the leak and the password change still to do.

## Scope
This spec has an agreed exception to the area rule.
- May edit: `.github/workflows/ci.yml` (new), `CLAUDE_AlreadyImplement.md` (delete only), `backend/tests/helpers/env.ts`, `backend/tests/unit/testStores.test.ts` (new), and the one hardcoded database name in the existing `/health/db` HTTP test (approved mid-task: derive it from `TEST_DATABASE_URL`, separate commit). Also approved mid-task: one commit that moves the split point of the two-`@` fixture string in `testStores.test.ts`, same runtime value
- Must not touch: everything else, in particular `package.json` and lockfiles (spec 013), `backend/tests/global-setup.ts`, `backend/scripts/**` and `backend/migrations/**` (spec 014), other tests, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(012)` red first; tests are read-only after that commit. `env.ts` is implementation here and changes only in `feat(012)`.
- `backend/tests/unit/testStores.test.ts`, table-driven, importing `testStores` from `../helpers/env.ts`:
  1. Accepts: the original URL pair; `localhost`; `postgresql://`; a user with a password on `127.0.0.1`; a `_012` suffix; no port; Redis index 1 and 15. Checks both returned values.
  2. Refuses database URLs: undefined; a remote host; `127.0.0.1.evil.test`; two `@` with a remote host last; `?host=evil.test`; database `education_online`; database `education_online_testing`; an empty suffix (`education_online_test_`).
  3. Refuses Redis URLs: undefined; a remote host; index 0; index 16; no index.
  - Remote URLs in the test carry no password (except the two-`@` case, built by string concatenation), so the secret scan stays clean.
- For the red commit, run with the original URL pair, because the old guard rejects any other.
- Runner setup: none.

## Contract changes
- None.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, an existing test that fails, a scan finding on the final commit
- Never: print or quote the leaked file (use `--redact` on every scan, and do not paste its deletion diff), point tests at a remote store, rewrite git history, edit or delete tests after the red commit, write `docs/memory` or `docs/specs`, push or merge

## Open questions
- The leaked database password must be changed in Supabase by the user; deleting the file does not remove it from history. Default: the code work goes ahead without waiting.
- Should history be rewritten to drop the file? Default: no. Changing the password makes the old one useless.

## Commands
- Prereq: local Postgres and Redis running, then `createdb -h 127.0.0.1 education_online_test_012` and `npm ci` in both `backend/` and `frontend/` (at the root instead if 013 is already merged)
- Red run: `cd backend && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test TEST_REDIS_URL=redis://127.0.0.1:6379/15 npx vitest run tests/unit/testStores.test.ts`
- Test: `cd backend && npm run typecheck && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_012 TEST_REDIS_URL=redis://127.0.0.1:6379/13 npm test`
- Frontend job: `cd frontend && npm run typecheck && npm test && npm run build`
- YAML parse: `python3 -c "import yaml; print(list(yaml.safe_load(open('.github/workflows/ci.yml'))['jobs']))"`
- Scan (repo root; needs `gitleaks` 8.30.1, already installed; `git archive` keeps local env files out). Run it with `REF=<base sha>` (expect exit 1) and `REF=HEAD` (expect exit 0):
  ```bash
  export GITLEAKS_CONFIG_TOML="$(python3 -c "import yaml; print(next(s['env']['GITLEAKS_CONFIG_TOML'] for s in yaml.safe_load(open('.github/workflows/ci.yml'))['jobs']['secrets']['steps'] if 'GITLEAKS_CONFIG_TOML' in s.get('env', {})))")"
  dir=$(mktemp -d) && git archive "$REF" | tar -x -C "$dir" && (cd "$dir" && gitleaks dir . --redact -v)
  ```
- Run: none (no app change)

## Playwright
None (no UI).

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (implementer, test runner)
- Test-commit SHA with the new test failing there; full `Test` output re-run by the worker lead on `education_online_test_012` (command + pass/fail counts)
- Frontend job output, YAML parse output, and the scan's exit code and finding count for both the base and final commits
- A statement that the workflow itself has not run on GitHub Actions
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
