---
area: be
depends_on: [051]
parallel_with: [037, 038, 039, 040, 041, 046, 047, 048]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/019b-achievements-and-feed.md]
---

# Spec 052: Links to share an achievement (backend)

## Goal
A learner makes a link that shows one badge, or a few badges and numbers they ticked, to anyone who has it, without an account (insights E20, S9). They can take it back at any time.

## Words used here
- **Share link:** a random code of mine with a fixed choice of what it shows.
- **Visitor:** whoever opens it; signed in or not makes no difference.

## Three rules above the rest
1. **Nothing is public until its owner makes a link,** and a link shows only what they ticked for it.
2. **A link is a picture of one day.** Its numbers and its choice never change, so nobody can watch from outside when someone studies.
3. **Never in it, ticked or not:** rooms, sessions, groups, topics, goals, questions, other people, dates of badges, items, username, picture, email, user id, or a way to the person page.

## Acceptance criteria

**Migration `backend/migrations/0025_share-links.sql`** (the next free number if 0025 is taken)
- [ ] `share_links`: `code` VARCHAR(22) primary key; `user_id` NOT NULL → users, cascade; `show_name` BOOLEAN NOT NULL; `badge_codes` TEXT[] NOT NULL; `study_minutes`, `focus_minutes`, `streak_days` INTEGER, NULL when not ticked; `created_at` NOT NULL. Index on `(user_id, created_at DESC)`.

**Making and taking back** (shapes in `CONTRACTS.md`)
- [ ] `POST /api/users/shares { showName, badges, studyMinutes, focusMinutes, streakDays }`: `badges` are codes, without repeats; the others are booleans. The server reads the numbers itself: all-time study and focus minutes and the current streak, as in `GET /api/users/metrics` at that moment. The client never sends a number.
- [ ] 400 `INVALID_INPUT`, and nothing is made: no badge and no number ticked (a name alone is no achievement), an unknown badge or one I have not earned, a missing or further field.
- [ ] The code is 16 random bytes from `node:crypto`, as base64url.
- [ ] At most 10 links per user, then 409 `SHARE_LIMIT`, also for two requests at once.
- [ ] `GET /api/users/shares`: my links, newest first, each with its code and exactly the `share` a visitor gets.
- [ ] `DELETE /api/users/shares/:code` erases the row. The answer is 200 also for a repeated, unknown or foreign code; a foreign link stays.

**Opening: `GET /api/shares/:code`, without an account**
- [ ] 200 with `name` (the display name of today, or `null`), `badges` (name, description, rarity, in the order ticked), the three numbers or `null`, and `asOf`, the UTC date it was made. No further field.
- [ ] `name` is `null` if not ticked, and also if there is no display name. The username never takes its place: registering without a display name stores the username as the display name, so an equal name also gives `null`.
- [ ] Unknown, malformed, taken back, or its owner's account deleted: the same 404 `SHARE_NOT_FOUND` with the same body.
- [ ] A token or cookie sent along is ignored and changes nothing. No cookie is set. Nothing is written: no counter of visits, and the owner is not told.
- [ ] Every answer, errors included, has `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer`. So taking back works with the next request.
- [ ] At most 60 requests per IP and minute, 404s included, then 429 `RATE_LIMITED`; checked before the database is asked.
- [ ] The log line holds the route pattern (026b), never the code or the IP.

**Account (026b)**
- [ ] Deleting the account erases all links; each gives the 404 at once. In the export, `progress` gains `shares`: every link with its code, choice, numbers and time.

**Compatibility**
- [ ] `progress:rebuild` does not touch links. Every other route still needs Bearer as before. Today's frontend works without a change and `frontend/` typechecks.

## Design
- All in `progress` (`shares.ts`; SQL in the repository). Two routers: the owner's under `/api/users`, and a public one that `main/app.ts` mounts at `/api/shares` without `authenticate`. It holds this one route and no other.
- One function `publicShare(row)` builds the body for visitor and owner. It picks fields by name; no row is spread into an answer. A strict Zod schema of the body lives in `packages/contracts`.
- Numbers come from the reads behind `GET /metrics`; the display name from `identity.publicProfiles`. If that falls back to the username, `identity` is not changed: compare and return `null`.
- The limit of 10: take the user's advisory lock of 019 in the transaction, count, insert.
- The limit per IP uses `slidingWindow` and `req.ip`. Mark it `shortcut: set Express "trust proxy" when deployed behind a proxy`, as in 015b; until then everyone behind the proxy shares one counter.

## Decisions (Opus's call, override if wrong)
- **One kind of link for both:** a single badge is a summary with one tick.
- **Numbers are frozen.** A live number would tell a stranger every day whether someone studied, private rooms included. For newer numbers, make a new link.
- **The name is live:** after a change of name, the old one should not stay public.
- **No picture and no link to the person page.** The picture comes from an outside service that gets a seed of the user, and the person page needs an account.
- **No end date.** People put such links into a CV. The list shows them all, and ten are easy to look through.
- **The code is stored readable,** so that the owner can copy it again. It opens nothing but what is meant to be shown.
- **404, not "taken back":** a visitor should not learn that there was something.
- **No visit counter.** Nobody asked, and it would log strangers.
- **Known limits:** a screenshot or a copy cannot be taken back, and the UI must say so. A display name is free text and there is nobody to report it to; the page shows it as plain text. The three headers cover the API; the page itself needs its own `noindex` (frontend spec). Preview cards in chat apps need HTML made by a server and are left out.

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/progress/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, every other module, `frontend/**`, `docs/**`; LinkedIn, PDF, the desk (051)

## Tests (written test-first by the area worker)
Worker commits `test(052)` red first; tests are read-only after that commit. Time is moved with SQL or the passed-in clock.

New:
- `backend/tests/integration/http/shares.test.ts`: one badge; everything ticked, with exact numbers from a live flow; each tick alone; every 400; the 11th link, and two requests at once with nine; list equals what a visitor gets; delete, repeat, foreign code; more study and a new badge leave the link as it was; new display name, none; rebuild; export; 401 on the three owner routes.
- `backend/tests/integration/http/public-share.test.ts`:
  - signed out, with the owner's token, with a broken token and with a cookie: same bytes, no `Set-Cookie`;
  - unknown, too short, too long, taken back and deleted account: same status and bytes;
  - the three headers on 200, 404 and 429; the 61st request, and another IP;
  - **a scan:** the owner has rooms, a group, goals, questions, a desk, followers and unique strings for each; with everything ticked, no such string, no id, no username, email or picture is in the answer, and each field that is not ticked is `null`;
  - every table is the same before and after a visit; no log line holds the code;
  - all other `/api` routes still answer 401 without a token as before.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `share_links` belongs to `progress`.
- The export test: `shares` in `progress`; `packages/contracts/tests/schemas.test.ts`: rows for the new body.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Share links" under Release R3: `Share`, `SHARE_NOT_FOUND`, `SHARE_LIMIT`, four endpoints, one of them public.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command and the rebuild.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further field in the public answer, any second public route
- Never: log a code, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should a link end by itself, for example after a year? Default: no, it stays until it is taken back or the account is deleted.
- The minutes include private rooms, as on the dashboard. Default: yes, as one total, and the UI says so at the tick.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_052`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_052 TEST_REDIS_URL=redis://127.0.0.1:6379/8 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_052?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/8 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `curl -i` of a link without a token: found, and after taking it back
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
