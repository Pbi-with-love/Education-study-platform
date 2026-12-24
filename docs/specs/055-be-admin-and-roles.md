---
area: be
depends_on: [026b]
parallel_with: [027, 027b, 028, 029, 030, 031d, 037]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/026-be-onboarding-and-safety.md, docs/specs/026b-be-privacy-and-logging.md]
---

# Spec 055: Roles, admins, handling reports and the admin log (backend)

## Goal
Nexus gets admins who read every report, act on it and leave a trace of each action. Roles live in three separate scopes: the system, a room, a group. Suspending people and watching private rooms follow in 055b.

## Roles and where each fact lives

| Scope | Roles | The one home | Policy function |
|---|---|---|---|
| system | `user`, `admin` | `users.role` | `modules/admin/policy.ts` (new) |
| room | host, moderator, member | host: `study_rooms.host_user_id`; the others: `room_members.role` | `rooms/policy.ts` and `canDelete` (016b, 026), unchanged |
| group | owner, moderator, member | owner: `study_groups.owner_user_id`; the others: `group_members.role` | `groups/policy.ts` (032) |

- `room_members.role = 'host'` is a kept copy for showing people. Every decision about the host reads `study_rooms.host_user_id`.
- A role in one scope gives nothing in another. An admin who is not the host has no host rights in a room.
- What a role may do is fixed in code. There are no tables of roles or permissions.

```mermaid
erDiagram
    users ||--o{ study_rooms : "hosts (host_user_id, null when deleted)"
    users ||--o{ room_members : "is in"
    study_rooms ||--o{ room_members : "has"
    users ||--o{ study_groups : "owns (owner_user_id)"
    users ||--o{ group_members : "is in"
    study_groups ||--o{ group_members : "has"
    study_groups |o--o{ study_rooms : "group_id (033)"
    study_rooms |o--o{ reports : "place"
    study_groups |o--o{ reports : "place (034)"
    users |o--o{ reports : "reporter, reported, handled_by"
    users |o--o{ admin_actions : "actor, target_user"
    reports |o--o{ admin_actions : "belongs to"
    users {
        uuid id PK
        varchar role "user | admin"
        varchar status "active | suspended | ..."
        timestamptz suspended_until "055b, null = until lifted"
    }
    study_rooms {
        uuid id PK
        uuid host_user_id FK "home of: host"
        varchar visibility
        varchar status
    }
    room_members {
        uuid room_id FK
        uuid user_id FK
        varchar role "moderator | member; host = copy"
        varchar member_status "active | left | banned"
    }
    study_groups {
        uuid id PK
        uuid owner_user_id FK "home of: owner"
    }
    group_members {
        uuid group_id PK
        uuid user_id PK
        varchar role "moderator | member (032)"
    }
    reports {
        uuid id PK
        uuid room_id FK
        uuid group_id FK "034"
        uuid reporter_user_id FK "never shown"
        uuid reported_user_id FK "never shown if is_anonymous"
        varchar target_type
        uuid target_id
        varchar status "open | resolved | dismissed"
        uuid handled_by FK
        timestamptz handled_at
        varchar note
    }
    admin_actions {
        uuid id PK
        uuid actor_user_id FK "null: deleted, or command line"
        varchar action
        varchar target_type
        uuid target_id "not for users"
        uuid target_user_id FK
        uuid report_id FK
        varchar reason
        timestamptz expires_at "055b"
        timestamptz created_at
    }
```

## Acceptance criteria

**Migration `backend/migrations/0014_admin-and-roles.sql`** (the next free number if 0014 is taken)
- [ ] `users.role` VARCHAR(20) NOT NULL default `user`, one of `user`, `admin`; and a check that an admin's `status` is `active`.
- [ ] `reports`: `status` VARCHAR(20) NOT NULL default `open`, one of `open`, `resolved`, `dismissed`; `handled_by` → users, set null; `handled_at`; `note` VARCHAR(500); a check that `handled_at` is null exactly when `open`; index on `(status, created_at DESC, id DESC)`.
- [ ] `room_messages.hidden_at` and `questions.hidden_at`, nullable, each with a check that a hidden row also has `deleted_at`.
- [ ] `admin_actions`: `id` UUID key; `actor_user_id` and `target_user_id` → users, set null; `action` VARCHAR(40) and `target_type` VARCHAR(20) NOT NULL; `target_id` UUID; `report_id` → reports, set null; `reason` VARCHAR(500) NOT NULL; `created_at` NOT NULL. Index on `(created_at DESC, id DESC)`.

**Who is an admin**
- [ ] Every path under `/api/admin` is 403 `NOT_ADMIN` for everyone who is not an admin at that moment, before any look at body, id or path. Without a login it is 401.
- [ ] The role is read from the database on each request, never from the token. A command checks it again inside its transaction, so a role taken away in the meantime refuses it.
- [ ] Register, login, refresh and `GET /api/auth/me` answer `user.role`. No other answer or event contains a system role or shows that someone is an admin.
- [ ] `npm run admin:grant -w backend -- <email>` makes an account an admin and writes a log line without an actor, with the reason `Granted on the server`. It needs `DATABASE_URL` in the environment, refuses without it, and never reads a `.env` file. It prints host and database name first. Already an admin: exit 0, nothing written. Unknown email or an account that is not active: exit 1, nothing written.

**What an admin may do** (one pure function; answers, errors and shapes in `CONTRACTS.md`, "Administration")

| Command | Refused when | Log action |
|---|---|---|
| list reports, users, rooms, log | | none |
| resolve or dismiss a report, with a note | handled already `REPORT_HANDLED`; about the caller `REPORT_NOT_FOUND` | `report.resolve`, `report.dismiss` |
| hide or restore the reported text | about the caller `REPORT_NOT_FOUND`; text gone `MESSAGE_NOT_FOUND`, `QUESTION_NOT_FOUND`; report about a person 400 | `content.hide`, `content.restore` |
| close a room | `ROOM_NOT_FOUND`, `ROOM_CLOSED` | `room.close` |
| make someone an admin | `USER_NOT_FOUND`; account not active `INVALID_STATE` | `role.grant` |
| take the role away, also one's own | the only admin `LAST_ADMIN` | `role.revoke` |

- [ ] Each command needs a reason of 1 to 500 characters, and writes its log line in the same transaction. If the log line cannot be written, nothing else is.
- [ ] A refused command changes nothing, the log included. A command that finds its result already there is 200 and writes no log line (a handled report is the exception: `REPORT_HANDLED`).
- [ ] There is no endpoint to edit a text, to act as someone else, or to read an email, password hash or token.

**Reports**
- [ ] All reports of all rooms, by status, newest first, 20 per page. The number of queries does not grow with the page.
- [ ] The reporter is in no answer. For an anonymous question `reportedUser` is null, and list, commands and log line are the same whoever asked it. `reported_user_id` is read only for the "about the caller" check, and never sent for an anonymous question.
- [ ] Reports about the caller are left out, as are log lines that belong to them.
- [ ] `contentState`: `visible`, `hidden`, or `gone` for a text that was deleted or erased, without telling which.
- [ ] The lists of hosts and moderators (026) stay as they are and say nothing about status or admins.

**Hide and restore**
- [ ] Hiding does what `message:delete` and `question:delete` (026) do, events included, and also sets `hidden_at`. The room may be closed. So the text is gone from everything that leaves out deleted texts.
- [ ] Restoring clears both columns and sends no event. A question comes back with its text, but without votes, accepted answer and links to its answers.
- [ ] If someone who may delete the text does so while it is hidden, it is really deleted: ack ok, no event, and it cannot be restored.

**Close a room**
- [ ] Same steps as the host's close, once in the code. `room:closed` then has `closedByUserId: null` and the message `An admin has closed this room.`

**Account (026b)**
- [ ] The only admin cannot delete the account: 409 `LAST_ADMIN`, after the password check.
- [ ] After an admin's account is deleted, their log lines and handled reports stay without a name. After a target's account is deleted, the log lines about them stay without `target_user_id`.
- [ ] Erasing already deleted texts (026b) skips hidden ones; they stay without their author, like all others. Otherwise a text vanishing together with an account would tell admins who asked an anonymous question.
- [ ] The export: `role` in `identity`; a new key `moderation` with `actions` (action and date of the caller's own admin commands, no targets, no reasons). It never says who handled a report, or that there was one about the caller.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks. If `closedByUserId: null` breaks its typecheck, `ask`.

## Design
- **New module `admin`, last in the order,** imported only by `main`: `http.ts`, `service.ts`, `policy.ts`, `repository.ts` (owns `admin_actions`), `index.ts`. It starts the transaction, checks, calls one exported function of the owning module with the open transaction, and writes the log line. The table's repository has only insert and reads.
- `policy.ts`: pure `adminDenial(command, { callerRole, isSelf, targetRole, targetStatus, activeAdmins })`.
- Exports to add, each on the given transaction. Those with effects return a function that runs after the commit, like the `releasers` of 026b:
  - `identity`: `lockAdmins(tx)`, `systemRole(userId, tx)` (with `FOR SHARE`), `setSystemRole`, `countAdmins`, `findUsers`;
  - `rooms`: `adminReports`, `reportForUpdate`, `handleReport`, `allRooms`, `closeByAdmin`;
  - `discussion`: `hideContent`, `restoreContent`, `contentStates(targets)` in one batch.
- **Locks.** Granting, revoking and deleting an account (026b, for everybody) first take one advisory transaction lock (`lockAdmins`), then read. So two of them never decide on the same old number of admins. Every other command takes the caller's user row `FOR SHARE`; a revocation waits for it or is seen by it. A report is locked `FOR UPDATE` before it is changed.
- `CurrentUser` gets `role`, read by the query that authenticates a request. `socket.data.user` is a copy from the handshake, so nothing may decide on its role.
- The gate is one middleware in front of the whole `/api/admin` router, behind `authenticate`.
- The script calls the same grant function as the endpoint, with no caller. It builds its pool from `process.env.DATABASE_URL` and does not import `platform/config.ts`, which loads `.env`.
- `contentStates` for later targets (034, 044, 045) and the place of a report are extended by those specs.

## Decisions (Opus's call, override if wrong)
- **Role scopes, `user` and `admin` only, rights fixed in code:** the user's decisions, 2026-12-24.
- **Split from 055b.** Roles, reports and log are one worker's job; suspension and watching rooms change login, sockets and the entry policy.
- **A module of its own that owns the log.** Its commands reach into three modules, and by the rules in `ARCHITECTURE.md` the use case that spans modules sits above them.
- **Hidden is "deleted" plus a mark.** Every query that leaves out deleted texts is right without a change. Price: a restored question has lost its votes and links, because 026 removes them.
- **No suspension through an anonymous report.** It cannot be honest: the author would vanish from the room at that moment, and would appear in the list of suspended people. For anonymous texts an admin can hide the text or close the room.
- **Admins do not see reports about themselves.** Known limit: with only one admin, nobody but the room's moderators reads them.
- **Two columns for the target.** A real foreign key for people means that deleting an account cannot leave its id behind (026b scans for it).
- **Handled is final.** Reopening was not asked for; a second report can be sent.
- **Finding people by name, not by email.** Admins do not need the address.
- **The log is append-only because no code can change it,** not by a trigger: account deletion must be able to set names to null.
- **The script stays usable after the first admin.** It is the way back if the only admin loses access.

## Where this meets earlier specs
| Spec | Conflict | What holds |
|---|---|---|
| 026 | "There is no admin role", 'no "handled" mark' | replaced here; the lists of the room stay |
| 026 | a deleted text is unreadable for everyone for good | a hidden one can come back |
| 026b | already deleted texts are erased with the account | not hidden ones |
| 026b | `DELETE /api/users/me` always works with the right password | not for the only admin |
| 016b | a moderator may remove another moderator | stays so in rooms; in groups not (032) |
| 025 | silent entry | no conflict here; see 055b |

## Scope
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/admin/**` (new), only what is named above in `backend/src/modules/{identity,rooms,sessions,discussion}/**`, `backend/src/main/**`, `backend/scripts/grant-admin.ts` (new), one line `admin:grant` under `scripts` in `backend/package.json`, `backend/tests/**` as listed
- Must not touch: dependencies and lockfiles, merged migrations, `backend/src/platform/**` except `currentUser.ts` and the codes in `appError.ts`, `backend/src/modules/progress/**`, `frontend/**`, `docs/**`; suspension and watching rooms (055b), groups (032)

## Tests (written test-first by the area worker)
Worker commits `test(055)` red first; tests are read-only after that commit. Time is moved with SQL.

New:
- `backend/tests/unit/admin-policy.test.ts`: a table of every command for `user` and `admin`, on oneself, a user, an admin and a suspended account, with 1 and 2 admins.
- `backend/tests/integration/http/admin-access.test.ts`: every endpoint, and an unknown path, as nobody, user, host, moderator and admin, also with a bad body and id; an admin whose role is taken away with an old token is refused on the very next request; one whose role is taken away while the command waits on a held row lock is refused too.
- `backend/tests/integration/http/admin-refusals.test.ts`: for each refusal in the table, all rows of all tables are equal before and after, `admin_actions` included. With a temporary trigger that rejects the log line, every command leaves everything as it was and sends nothing.
- `backend/tests/integration/http/admin-reports.test.ts`: every status and target; paging over 45 with equal times; a room host without moderators; a report about the caller, in list, by id and in the log; resolve and dismiss; hide and restore for message, answer, accepted answer and question, in open and closed rooms, in every place where 026 checks that a text is gone; the author deletes it while hidden; same number of queries for 2 and 20.
- `backend/tests/integration/http/admin-anonymity.test.ts`, with the scan and swap methods of 024: an anonymous question is reported, listed, hidden, restored, resolved, and its asker's account is deleted, once while visible and once while hidden. Nothing the admin gets holds anything of the asker or a reporter; with asker and another member swapped, all of it is equal.
- `backend/tests/integration/http/admin-races.test.ts`, with held locks: two admins give up the role at once, one of them deletes the account instead, they revoke each other: one admin always remains and nothing is a 500; two admins handle one report: one 200, one `REPORT_HANDLED`, one log line; hide against the author's delete.
- `backend/tests/integration/http/admin-invisible.test.ts`: an admin joins rooms, chats and hosts. Of everything others receive (events, snapshot, profile, lobby, `access`) and the admin's own ordinary answers, only the four session answers contain a system role.
- `backend/tests/integration/http/admin-account.test.ts`: export and deletion of an admin, of a target and of the only admin, with the scan of all columns (026b).
- `backend/tests/integration/db/grant-admin.test.ts`: runs the command: unknown email, first, again, suspended, without `DATABASE_URL` while a `.env` lies in the working directory (use a temporary directory).
- `backend/tests/integration/socket/admin-close.test.ts`: everyone gets `room:closed` as described; the host's own close is unchanged.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: `admin` last in `order`, owner of `admin_actions`.
- Exact `user` objects of the four session answers gain `role: 'user'`.
- The export test gains `role` and `moderation`.
- `packages/contracts/tests/schemas.test.ts`: rows for the new bodies and queries.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Administration" with shapes, codes and endpoints; `SessionUser`; `room:closed` by an admin; `LAST_ADMIN` on `DELETE /api/users/me`; the key `moderation` in the export.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command and for `admin:grant`.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any further place that would read the author of an anonymous question
- Never: send or log a reporter or the author of an anonymous question, log a reason or note, add a default admin or a web way to the first one, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Who reads a report about the only admin? Default: the room's moderators, if there are any; make two people admins.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_055`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_055 TEST_REDIS_URL=redis://127.0.0.1:6379/11 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_055?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/11 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`
- First admin: `DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_055?sslmode=disable' npm run admin:grant -w backend -- someone@example.test`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- `grep -rnE "reported_user_id|reporter_user_id" backend/src`, with one line per hit saying why it cannot reach a client
- Every place that reads `users.role`
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
