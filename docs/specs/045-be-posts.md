---
area: be
depends_on: [036, 042, 044]
parallel_with: [037, 038, 039, 040, 041]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, docs/specs/036-be-notes.md, docs/specs/044-be-question-board.md]
---

# Spec 045: Posts from discussions (backend)

## Goal
A learner turns a discussion into a post: a title and their own text, with the notes they pinned as quotes. Readers mark a post as helpful, and the posts most marked this week are shown (insight S15).

## What 036 does not have
A public note is one message by one person, without a title, a text around it or a page. A discussion has several messages. So a post is a thin row on top of notes: `posts` holds only the author's own words, and every quote stays a note of 036, with its consent.

## Words used here
- **Post:** title and text by its **author**, readable by everyone signed in from the moment it is made.
- **Quote:** a note of the author's that is attached to a post. It holds no copy of the message.
- **Shown quote:** its message is live and still has a sender, and its status is `agreed`.
- **Mark:** one reader's "helpful" on one post.

## Three rules above the rest
1. **Nobody's words without their agreement to this post as it reads now.** An agreement given for the note alone does not carry over, and changing the title or text asks again.
2. **Taking back works at once,** in every list, page and feed.
3. **A post never names or hints at a room, a group or a question,** private or not, and never says that a quote is missing.

## Acceptance criteria

**Migration `backend/migrations/0021_posts.sql`** (the next free number if 0021 is taken)
- [ ] `posts`: `id` UUID key; `author_user_id` NOT NULL → users, cascade; `title` VARCHAR(120), `body` VARCHAR(10000), `version` INTEGER default 1, `published_at`, all NOT NULL; `edited_at` and `hidden_at` nullable. Indexes on `(published_at DESC, id DESC)` and `(author_user_id, published_at DESC, id DESC)`.
- [ ] `notes.post_id` → `posts`, nullable, set null; partial index where it is not null.
- [ ] `post_marks`: `post_id` and `user_id`, both cascade; `is_counted` BOOLEAN NOT NULL; `created_at` NOT NULL. Primary key `(post_id, user_id)`; index on `(user_id)`.
- [ ] `reports`: the target type `post`, under the same constraints as the board targets of 044.

**Making a post: `POST /api/posts { title, body, noteIds }`**
- [ ] `title` 1 to 120 and `body` 1 to 10,000 characters after trim; `noteIds` 1 to 10 different ids. Text is plain, like messages: stored and returned exactly as sent (trimmed), HTML and markdown included, never interpreted.
- [ ] Each note must be mine and its message live, else 404 `NOTE_NOT_FOUND`. A note whose status is `declined`, whose contributor has no account any more, or that is in another post is 409 `INVALID_STATE`. After any refusal nothing has changed.
- [ ] Quotes of my own messages become `agreed`. All others become `asked`, also from `agreed`, and each contributor is asked. The post is public at once; those quotes appear when their contributor agrees.
- [ ] At most 5 posts per user in 24 hours, then 429 `RATE_LIMITED`.

**Changing it: `PATCH /api/posts/:id { title?, body?, noteIds? }`**, the author only
- [ ] A title or text that really differs raises `version` by one, sets `edited_at`, and turns every `agreed` quote of someone else's message into `asked`, asking its contributor again. The same text again changes nothing.
- [ ] `noteIds` is the full new set, 1 to 10. A note already in the post may stay in any state. An added one follows the rules of making a post. A removed one leaves the post and becomes `none`, but `declined` stays. Changing only the set raises no version.
- [ ] At most 20 changes per user in 24 hours, then 429.

**Deleting it: `DELETE /api/posts/:id`**, the author only. Post and marks are erased; the notes stay as for "removed" above.
- [ ] For `PATCH` and `DELETE`, someone else gets 403 `NOT_YOUR_POST`; an unknown post is 404 `POST_NOT_FOUND`.

**Consent (036, extended)**
- [ ] `PUT /api/notes/:noteId/consent { agree: true, postVersion }`: for a note in a post, `postVersion` must be the current version, else 409 `POST_CHANGED` and nothing changes. So nobody agrees to a text they have not seen. `agree: false` never needs it. Notes without a post behave as in 036.
- [ ] `GET /api/notes/about-me` gives each entry `post: { id, title, version } | null`.
- [ ] `Note` gains `post: { id, title } | null`, set only when the caller is the pinner, by the same check that hides `publicStatus` (036). In a group's notes everyone else gets `null`, the contributor too, so nobody there learns that a note is attached or waiting. `PublicNote` has no such field; the contributor learns of the post only from `about-me`.
- [ ] Being asked uses the type `note_public_asked`, at most once per note, post and version. An edit while a question is still open asks no second time.
- [ ] `PATCH /api/notes/:noteId { public }` works on a quote as in 036: `false` takes it out of sight, `true` asks again for the current version.
- [ ] While a note is in a post, it is not in `GET /api/notes/public` and not an item of its own in the feed. Sharing it with a group is not affected.

**Reading** (shapes in `CONTRACTS.md`)
- [ ] `GET /api/posts?mine=true&before=`: newest first, 20 per page, as `PostCard`: the first 300 characters of the text, cut off, not summarised. Paging as in 042.
- [ ] `GET /api/posts/:id`: the whole text and the shown quotes as `PublicNote`, in the order in which the messages were written.
- [ ] Only the author gets `notes`: every attached note whose message is live, with its status. For everyone else it is `null`.
- [ ] The number of queries does not grow with the page or the quotes.

**Helpful: `PUT` and `DELETE /api/posts/:id/helpful`**
- [ ] One per person and post; repeating either is 200 and changes nothing. The author, and anyone whose message is attached at that moment, gets 403 `INVALID_TARGET`; `canMark` tells them beforehand.
- [ ] A mark counts if the account was at least 7 days old when it was given. `helpfulCount` is the number of marks that count; the answer to `PUT` says whether mine does. No response says who marked a post.
- [ ] At most 30 new marks per user in 24 hours, then 429.

**Notable this week: `GET /api/posts/notable`**
- [ ] Posts published in the last 7 days with at least 5 marks that count and no cover; most marks first, then newest; at most one per author; at most 5.
- [ ] If none qualifies, the list is empty. Nothing is filled up, no threshold is lowered.

**Reports**
- [ ] `POST /api/reports { postId, reason }`, by anyone signed in, with everything 044 says of board targets: the copy (title and text of the author, no quotes), the 200 on a repeat, `INVALID_TARGET` for my own, three counting reports make `isCovered`, no list of a room or group, admins read them through 055. Unknown: 404 `POST_NOT_FOUND`.
- [ ] A post hidden by an admin (055) is 404 `POST_NOT_FOUND` for everyone, its author too, and in no list, not in "notable" and not in the feed; its quotes are shown nowhere, and `about-me` leaves them out. Only `DELETE` by its author still works. Restored, it is back as it was, with its marks and agreements. Nobody is told.
- [ ] A shown quote can still be reported on its own with `{ noteId }` (036).

**Feed (042)**
- [ ] No new kind and no new switch. An item of kind `notes` has either `note` or `post` (a `PostCard`), the other is `null`. A post's time is `published_at`; an edit or a later agreement does not move it. `since` applies as for notes.

**Account (026b)**
- [ ] Deleting the author's account erases their posts with their notes. A contributor's: their quotes are gone from every post at once. A reader's: their marks are gone.
- [ ] The export part `discussion` gains my posts (title, text, dates) and the dates of my marks. Nothing by others.

**Compatibility**
- [ ] Today's frontend works without a change and `frontend/` typechecks.

## Design
- **`discussion` owns `posts` and `post_marks`:** `posts.ts` (`createPostService`), rules in `policy.ts` (`canMark`, `pickNotable`), routes under `/api/posts`, mounted with one `authenticate` in `main/app.ts`. `notable` comes before `/:id`.
- **036's one visibility condition stays the only one** and is used for quotes with `post_id = $post`. "Public on its own" adds `post_id IS NULL`.
- Locks, always in this order: the post row, then its notes `ORDER BY id`. `PATCH` and `DELETE` take the post `FOR UPDATE`, consent and `{ public }` take it `FOR SHARE`, then look again whether the note still belongs to it; if not, `POST_CHANGED`. Making a post locks its notes only.
- Asking writes `note.public_asked` in the same transaction, with `postId` and `version` added to the payload for quotes. The source key in `notifications` is as in 036 without a post, else `note:<noteId>:<postId>:<version>`.
- `Note` is built in one function that takes the caller, for every place that returns it: `POST` and `GET /api/notes`, `PATCH /api/notes/:noteId`, `GET /api/groups/:groupId/notes`, and `notes` of a `Post`. Titles come with the same query, not one per note.
- `isCovered`, `reportCounts` and the report port come from 044 and are extended by the target type, not copied. The 7-day rule becomes one pure function exported by `identity`, used for reports and marks.
- `publicNotesBy` (042) returns both sorts in one list; the feed `id` is made from the note's or the post's id.
- Notable: one query for posts of the last 7 days with 5 or more counting marks, best 100; then `pickNotable` removes covered ones and seconds of an author. Computed on each request, nothing stored.
- Limits use the sliding-window helper of 015, cursors the pattern of 042.

## Decisions (Opus's call, override if wrong)
- **A thin `posts` table, not more columns on `notes`.** With title and text on a note, a post could quote only one message, and the author's words would hang on the contributor's agreement. This way there is still one place for other people's words and one consent rule.
- **An edit asks again.** Otherwise someone could agree to a friendly text and end up quoted under a mean one. Cost: after fixing a typo, other people's quotes are away until they agree again. The UI says so before saving.
- **No drafts on the server.** A post is public when it is made; the UI keeps the text until then.
- **Plain text.** Messages are plain, nothing needs a sanitiser, and no uploads or remote images can come in.
- **At least one note.** Without one it is a blog, not a discussion turned into a post. If all quotes go later, the author's text stays.
- **Five marks, not three.** A usual group of 3 to 6 people, without author and contributors, cannot lift its own post. One place per author and the age of 7 days limit the rest.
- **No views, trending formula, comments, tags, search or notification for marks.** Nobody asked, and "marked helpful by 7 people this week" is a rule one can explain in a sentence.
- **Known limits:** an author can retype someone's words into their own text; only a report helps. A larger group with old accounts can still push a post. Marks and a cover stay after an edit. Someone quoted after marking keeps their mark.

## Scope
Files are named by module and kind, because 014b defines the exact paths.
- May edit: the new migration, `packages/contracts/src/**`, `packages/contracts/tests/schemas.test.ts`, `backend/src/modules/{discussion,notifications}/**`, reports in `backend/src/modules/rooms/**`, the new target type in `backend/src/modules/admin/**`, the 7-day function in `backend/src/modules/identity/**`, the `notes` source in `backend/src/modules/social/**`, `backend/src/main/**`, `backend/tests/**` as listed
- Also allowed, only if 041 is merged first: add the new `post` field to typed `Note` fixtures under `frontend/tests/**` and `frontend/e2e/**` so the frontend typecheck passes. Nothing else in `frontend/`.
- Must not touch: any `package.json` or lockfile, merged migrations, `backend/src/platform/**`, `backend/src/modules/{groups,sessions,progress}/**`, `frontend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(045)` red first; tests are read-only after that commit. Time is moved with SQL, jobs run with `runJob`.

New:
- `backend/tests/unit/post-policy.test.ts`: `canMark`; `pickNotable` with ties, covered posts, two by one author, six candidates, none.
- `backend/tests/integration/http/posts.test.ts`: make, read, change, delete; every refusal, with nothing changed after it; limits of length and number; `<script>` and markdown come back as sent; the sixth post and the 21st change; paging over 45 with equal times; `mine`; same number of queries for 2 and 20; a stranger; 401 on every endpoint.
- `backend/tests/integration/http/post-consent.test.ts`: own, asked, agreed and declined notes; an earlier agreement for the note alone does not carry over; agree, take back, edit, agree with the old and the new version; an edit against an agreement and a deletion against an agreement, both orders, with a held row lock; note removed, note deleted, message deleted, contributor deleted: after each, the words are in no post, list or feed; notifications once per version; the public list never has a quote.
- `backend/tests/integration/http/post-privacy.test.ts`: a post with quotes from a private room, a group chat and an answer to an anonymous question. A scan of every response to others for ids, titles and slugs of rooms and groups, for the question and for its asker: no hit. A post with a pending or declined quote is equal, for others, to the same post without it, `canMark` of that contributor aside. `Note.post`: a note shared with a group and attached to a post (pending, agreed, declined) has it for the pinner in every endpoint that returns `Note`; the contributor and another member get exactly what they get for the same note without a post. It is `null` again after the note is removed or the post deleted.
- `backend/tests/integration/http/post-notable.test.ts`: 4 and 5 marks; an account of 6 days, also when it is older later; author and contributor; mark, repeat, undo; the 31st mark; 7 days and a minute; covered by the third report; reports from young accounts; hidden; empty.
- `backend/tests/integration/http/post-hidden.test.ts`: an admin hides and restores a reported post; every endpoint, list and the feed in between, as author, contributor and stranger; the author deletes it while hidden, and restoring is then 404.
- `backend/tests/integration/http/post-account.test.ts`: deletion of author, contributor and reader with the scan of all columns (026b); export.

Edits to existing tests, all in the red commit, nothing beyond this list:
- `architecture.test.ts`: the two tables belong to `discussion`.
- 036's tests: exact `about-me` entries and exact `Note`s gain `post: null`.
- 042's feed tests: exact `notes` items gain `post: null`; new cases for a post and for its quotes, which are no items.
- The export test gains posts; `packages/contracts/tests/schemas.test.ts`: rows for the new bodies.
- Runner setup: none.

## Contract changes
In `docs/memory/CONTRACTS.md` (this commit): "Posts" under Release R3 with shapes, eight endpoints, `POST_NOT_FOUND`, `NOT_YOUR_POST`, `POST_CHANGED`; `postId` in `POST /api/reports`; `post` in `Note` (pinner only), in `about-me` and in feed items; `postVersion` in the consent.

## Boundaries
- Always: run tests before reporting, follow `docs/memory/CONVENTIONS.md`, smallest diff that passes. Pass `DATABASE_URL` explicitly, pointing at `127.0.0.1`, for every `db:*` command.
- Ask first (via `orca orchestration ask`): new dependencies, schema changes beyond this migration, edits outside scope, a test or contract that looks wrong, any second condition that decides whether someone's words are shown
- Never: copy a message's text into another table (the report's own copy aside), tell others that a quote is missing, add sample posts or marks, connect to a remote database, edit or delete tests after the red commit, write docs/memory or docs/specs, commit secrets, push or merge

## Open questions
- Should an edit of title or text ask the quoted people again? Default: yes, and their words are away until they agree.
- Is "at least 5 readers from accounts older than 7 days, one post per author" right for "notable"? Default: yes; in a small community the list will often be empty.

## Commands
From the repo root, after `npm install`:
- Setup once: `createdb -h 127.0.0.1 -U camlynh education_online_test_045`
- Test: `npm run typecheck && npm run lint -w backend && npm run lint -w @nexus/contracts && TEST_DATABASE_URL=postgres://camlynh@127.0.0.1:5432/education_online_test_045 TEST_REDIS_URL=redis://127.0.0.1:6379/1 npm test`
- Run (local test stores, never `backend/.env`): `lsof -nP -iTCP:4000 -sTCP:LISTEN; DATABASE_URL='postgres://camlynh@127.0.0.1:5432/education_online_test_045?sslmode=disable' REDIS_URL=redis://127.0.0.1:6379/1 JWT_ACCESS_SECRET=a JWT_REFRESH_SECRET=b HOST=127.0.0.1 PORT=4000 npm start -w backend`

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- The one condition that decides whether a quote is shown, and every place that uses it
- One post as JSON, as its author and as a stranger get it, with a pending quote
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
