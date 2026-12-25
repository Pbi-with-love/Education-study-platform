---
area: be
depends_on: []
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/ARCHITECTURE.md]
---

# Spec 061: Folders inside the backend modules

## Goal
Whoever opens a module sees at once what each file does. Files move into folders by layer and four long files are split. No behaviour, API, SQL text, event, log line or database change. Approved by the user on 2026-12-25.

## Acceptance criteria
- [ ] Every file of `backend/src/modules/<module>/` is `index.ts` or lies directly in `routes/`, `services/`, `repositories/`, `policies/` or `cache/`; no empty folder, no deeper folder.
- [ ] `git log --follow` works for moved files: moves are a commit of their own with only import paths changed.
- [ ] No module file is longer than 400 lines.
- [ ] Every function of a split file keeps its name, signature, body, comments and SQL; callers outside the split file change only import paths.
- [ ] Each module's `index.ts` exports the same names as before.
- [ ] The architecture test keeps every rule and every planted case of today, for the new tree, and refuses a file in the wrong place.
- [ ] Typecheck, lint and the whole backend suite pass; assertions in other tests are unchanged.

## Decisions (Opus's call, override if wrong)
- File names stay (`service.ts`, `http.ts`, `repository.ts`, `policy.ts`), only folders are new: the user approved this tree, and a rename on top would hide the move.
- `cache/` exists only in `identity`: no other module uses Redis.
- No barrel files in the folders, no aliases: `index.ts` of the module stays the only door.

## Where each file goes
| Folder | Files |
|---|---|
| `routes/` | every `http.ts`, `socket.ts`, `progress/shares.http.ts`, `sessions/signaling.socket.ts` |
| `repositories/` | every `repository.ts` and the parts split from it |
| `policies/` | every `policy.ts`; pure rules without imports of a service or repository: `sessions/tiles.ts`, `progress/achievements.ts`, `progress/desk.ts` |
| `cache/` | `identity/tokens.ts`, `identity/loginLimit.ts` |
| `services/` | everything else, also `sessions/events.ts`, `sessions/pomodoro.ts`, `notifications/handlers.ts`, `discussion/groupChat.ts`, `identity/passwords.ts` with `identity/passwordWorker.ts` (its `new URL('./passwordWorker.ts', import.meta.url)` needs both in one folder) |

## Splits
Repositories: `repository.ts` keeps `create<Name>Repository` and its type, and composes the parts as `discussion` already does (`...noteMethods(db)`). A method that calls another through a closure or `this` keeps working: pass what it needs, never copy a query. Two parts must not define the same key (a later spread would silently win): check it.
- `discussion/repositories/`: `messages.ts`, `questions.ts`, `board.ts`, `notes.ts`, `posts.ts`. What concerns several of them (`forgetAuthor`, `ownData`, `reportedContent`, content locks, `contentStates`) stays in `repository.ts`.
- `sessions/repositories/`: `attendance.ts` (sessions and stays), `pomodoro.ts`, `goals.ts`, `studyStats.ts`. The shared SQL builders `times`, `minutes`, `midnight`, `togetherPairs` go where they are used; if two parts need one, `studyStats.ts` exports it.
- `rooms/repositories/`: `rooms.ts`, `members.ts`, `invites.ts`, `topics.ts`, `reports.ts` (with the exported `reportsAbout`, `adminReports`, `reportForUpdate`, `handleReport`).
- `rooms/services/`: `entry.ts` (`entrant`, `decideEntry`, `checkEntry`, `admitMember`, `silentAccess`, `authorize`, `readAccess`, `recheckSocketMember`, `requireSocketMember`, and the error helpers they use), `members.ts` (invites, `getAccess`, `changeMember`), `groupRooms.ts` (`showGroupRoom`, `openGroupRoom`, `groupRoom`); `service.ts` keeps lobby, create, close, preview and the small reads, builds the others from the same dependencies and returns the same object with the same keys. No import cycle: what two of them need goes to the lower one.

A name or a border above may change when the code asks for it; say so in `worker_done`. A long function is not cut.

## Scope
- May edit: `backend/src/modules/**`, `backend/src/main/**` and `backend/scripts/**` (import paths only), `backend/tests/**` (import paths and path strings only, apart from `backend/tests/unit/architecture.test.ts`)
- Must not touch: `backend/migrations/**`, `backend/src/platform/**`, `packages/**`, `frontend/**`, `docs/**`

## Tests
1. `test(061)`, red: `architecture.test.ts` for the new tree.
   - layer: `express`, `pg`, `socket.io` only in `routes/`, `repositories/` and `index.ts`, as today.
   - owner: a table is named only in `modules/<owner>/repositories/`; query: `.query(` only in `repositories/` or `platform`.
   - door, direction, main-only, cycle, root, platform, dynamic: unchanged.
   - new rule `place`: a module file that is not `index.ts` or directly in one of the five folders is an error; `cache/` only in `identity`; in `routes/` only `http.ts`, `socket.ts`, `*.http.ts`, `*.socket.ts`; a file in `policies/` imports nothing from `services/`, `repositories/`, `routes/` or `cache/`; a file in `repositories/` nothing from `services/` or `routes/` (first check the code of today: if a type import breaks this, leave that part out and report it).
   - every planted case stays, with its path in the new tree, so that it still fails for its own reason; add planted cases for `place`.
2. `refactor(061)`: moves with `git mv` and import paths, in `src`, `tests` and `scripts`. Look for path strings too: `import()` in tests, the script text in `tests/unit/passwords.test.ts`, `vi.mock`, `readFileSync`.
3. One `refactor(061)` commit per split file.

## Contract changes
- none

## Boundaries
- Always: `docs/agents/_shared.md`, `docs/memory/CONVENTIONS.md`, commits by path names
- Ask first: a test that needs more than a path change, anything that would change behaviour, edits outside scope
- Never: weaken or delete a test or rule, change SQL or messages, reformat moved code, tidy up on the way, push, merge, stash, amend, `--no-verify`, read a `.env` file

## Commands
- `createdb education_online_test_061`; `TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_061 TEST_REDIS_URL=redis://127.0.0.1:6379/2`
- After every commit: backend typecheck, lint, `npx vitest run tests/unit --maxWorkers=2` in `backend/`
- Once at the end: the whole backend suite through `HEAVY_ALONE=1 scripts/heavy.sh` (this spec moves every file, so the per-spec limit does not apply)

## Evidence required in worker_done (one consolidated report)
- SHAs; commands with counts; baseline 1373 backend tests, new count and why it differs
- Proof that the splits only moved code: for each split file, the sorted lines of the old file against the new ones, and every line that differs
- Departures from this spec, what is left

## Failure semantics
A non-zero test exit, a changed assertion or a changed SQL text = Task failed.
