---
area: fe
depends_on: [045, 047, "058"]
parallel_with: ["060"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 048: Posts from discussions (frontend)

## Goal
A learner writes a post around notes they pinned, the people quoted read it before they agree, and readers mark what helped (insight S15). This also repairs "About me" (041), where nobody can agree to a quote in a post yet.

## Three rules above the rest
1. **Nobody agrees to a text they have not seen.** The `postVersion` sent is the `version` of the post shown in the dialog, never the one from the list.
2. **Readers learn nothing about quotes that are not shown:** no number, gap, placeholder or word. Only the author sees their state. No room, group or question is named.
3. **Nothing is made up.** No sample posts, no filled-up "notable", no guess why something is refused. Codes and flags decide, never `message`.

## Acceptance criteria

### Where it is
- [ ] The Community links (047) get a third entry, "Posts". The Sidebar entry is also current on `/posts*`.
- [ ] Routes, all guarded: `/posts` (`?mine=true`), `/posts/new` (`?note=<noteId>`), `/posts/:id`, `/posts/:id/edit`. F5 and Back keep the place.
- [ ] In the study feed (046) the title of a post leads to `/posts/:id`; while covered there is no link before "Show anyway". "My notes" gets the menu entry "Write a post with this", not for a declined note, a deleted contributor or a note with a `post`.
- [ ] In "My notes" a note with a `post` says "In your post "<title>"" with a link to it, and its state reads as in the table below ("Readers see this." instead of "Public"). In a group's notes nothing shows that a note is in a post.

### Posts page
- [ ] "Write a post" (the primary button), then "Notable this week", then "Newest" with "Load more" and the choice "All" or "Mine".
- [ ] A card: title, excerpt ("..." after 300 characters), author with picture (leads to the person's page), date, "Edited" if so, and "Marked helpful by 7 people" (1: "by 1 person"; 0: nothing). No views, no rank number.
- [ ] Under the heading "Notable this week": "Published in the last 7 days and marked helpful by at least 5 people whose accounts were at least 7 days old; one post per author, and none that is covered."
- [ ] If none qualifies, there is no such heading, only this line above "Newest": "No post is notable this week. It takes 5 people who mark it as helpful within 7 days." If it can't be loaded, the error stands there and "Newest" still works. With "Mine" the whole part is away.
- [ ] Empty: "No posts yet. Pin messages that helped you, then write a post around them." / Mine: "You have not written a post yet."

### One post
- [ ] Title, author, date ("Edited on <date>"), the text with its line breaks, then the quotes as `NoteCard` (041): text, "<contributor> said this on <date>", without "Pinned by". Each has "Report"; on my own words "Take back" instead.
- [ ] No quotes: nothing in their place.
- [ ] **For the author** the section is "Notes in this post" and has every note of `notes`, in the order they were said, each with its state as text, the first that applies:

| Note | Text |
|---|---|
| `contributor.userId` is `null` | "This account was deleted. Readers don't see these words." |
| `agreed` | "Readers see this." |
| `asked` | "Waiting for <contributor> to agree. Readers don't see this yet." |
| `declined` | "<contributor> does not want this to be public. Readers don't see it." |
| `none` | "You stopped showing this. Readers don't see it." |

- [ ] The author's menu: "Edit", "Delete post". Everyone else's: "Report", with the text of 047 for the board. The admin list of reports (056) names the kind "Post"; hiding one says "Its quotes are hidden with it."
- [ ] Delete asks first: "This erases the post and its helpful marks. Your notes stay in My notes, but the quotes are no longer public." Afterwards `/posts?mine=true`, replacing the page in the history.
- [ ] `isCovered`: the cover of 046 on cards and page; title, text, excerpt and quotes are not in the HTML before the click.
- [ ] `POST_NOT_FOUND` or a malformed id: "We could not find this post." with "Back to posts".

### Helpful
- [ ] A button "Helpful" with `aria-pressed` and the number, if `canMark` or `isMarked`. Else only the number, without a reason. It shows the server's answer; two clicks send one request.
- [ ] `isCounted: false`: "Thanks. Your account is less than 7 days old, so this mark is not counted." `INVALID_TARGET`: "You can't mark this post.", and it loads again. `RATE_LIMITED`: "You marked 30 posts in 24 hours. Try again later."

### Write a post
- [ ] Title (1 to 120) and text (1 to 10,000), both with a counter, and "Notes to quote": my notes with "Load more", chosen by checkbox, 1 to 10 ("3 of 10"; at 10 the others are disabled with that reason). A declined note, a deleted contributor and a note in another post ("Already in your post "<title>"") can't be chosen and say why. When editing, the notes of this post can. No notes at all: "You need at least one note. Pin a message in a room or a group chat first."
- [ ] Above the button: "Everyone signed in to Nexus can read this at once, with your name." If a chosen note is by someone else: "<names> are asked first. Their words show up when they agree." Beside the text: "Quote people through notes, not in your own text. Then they are asked." and "Plain text: it shows exactly as you type it."
- [ ] After "Publish": the post, replacing the form in the history, with the status "Published.", "Published. 1 person was asked." or "Published. 2 people were asked."
- [ ] After any refusal everything typed and chosen stays. `INVALID_STATE`: "One of these notes can't be used: the person said no or deleted their account, or the note is already in another post. Nothing was published.", and the notes load again, so the list shows which `NOTE_NOT_FOUND`: "One of these notes is no longer there. Nothing was published.", and the notes load again. `RATE_LIMITED`: "You published 5 posts in 24 hours. Try again later."

### Edit
- [ ] The same form with the current title, text and notes; attached notes come first, a declined one can stay or go. Only what changed is sent, `noteIds` only if the set changed. If every note is gone, title and text can still be saved.
- [ ] **As soon as title or text really differ** (after trim) and a note by someone else that is `agreed` stays in the post, this stands above the button: "<names> will be asked again. Their words are hidden from the post until they agree." and the button reads "Save and ask again". Otherwise "Save".
- [ ] Notes added: the text about asking first, as above. Notes taken out: "These quotes leave the post."
- [ ] Someone else's post: "Only its author can edit this post." with "Open post". `RATE_LIMITED`: "You changed posts 20 times in 24 hours. Try again later."

### Unsaved text
- [ ] Title, text and chosen note ids are kept in `sessionStorage` while typing, one entry per user and post (new, or id and `version`). After a refresh or on coming back: "We kept your unsaved text." with "Discard".
- [ ] The entry goes after saving, "Discard", logout and deleting the account. Text of notes is never in it. If storage is full or blocked, the form still works.
- [ ] Chosen ids, also the one from `?note=`, are looked up by loading further pages of my notes until they are found or the notes end. Missing ones are dropped with "1 note is no longer there."

### Agree to a quote ("About me", 041)
- [ ] An entry with `post`: "<name> wants to quote this in the post "<title>"." with "Read the post" and "No"; `agreed`: "Your words may be shown in the post "<title>"." with "Take back"; `declined`: "Read the post again". Entries without `post` stay as in 041.
- [ ] "Read the post" opens a dialog that loads the post: my words on top, then title and whole text, then: "Everyone signed in to Nexus can read your words there, with your name. If the title or text changes, you are asked again. Other quotes can come and go. You can take this back at any time." Buttons "Agree" and "No".
- [ ] "Agree" is disabled until the post is there, and while it is covered until "Show anyway". The text in the open dialog is never swapped silently: no reload on focus.
- [ ] `POST_CHANGED`: the dialog loads the post again and says at the top: "The post was changed while you were reading. This is the new text." It never agrees by itself. If the post is gone: "This post is no longer there.", and the list loads again.
- [ ] "No" and "Take back" work at once and need no post.

### Delete account (030)
- [ ] The dialog also says, for everyone: "Your posts are erased. Your words quoted in other people's posts are gone from them."

### Quality
- [ ] Changes show after the server's answer, everywhere: post, lists, feed, "My notes", "About me". Lists and pages load again on focus, but a form is never overwritten. An `id` already shown is not shown twice in one list.
- [ ] Each part has its loading state without invented content, and "Could not load this. Try again." on failure.
- [ ] All text is plain text: `<script>`, `**bold**` and links show as typed. The page title is the same for every post.
- [ ] A title of 120 and a text of 10,000 characters without spaces, 10 quotes, a 60-character name and 45 posts: nothing overflows at 375, 768 and 1440 px.
- [ ] Controls are at least 44 px high and work by keyboard; fields have labels, counters and errors tied to them; a refusal moves focus to its text; dialogs and menus give focus back; menu buttons say what they belong to; axe is clean in every state; reduced motion is respected. `architecture.test.ts`, `style-rules.test.ts` and lint pass unchanged.

## Design
```
features/posts/   PostCard, PostList, Notable, PostView, HelpfulButton, PostForm, NotePicker, useDraft.ts,
                  rules.ts (quoteState, canChoose, changesOf, namesToAsk, helpfulText), index.ts
features/notes/   AboutMe and QuoteConsentDialog (new)
pages/{Posts,Post,PostEditor}.tsx, services/postService.ts
```
- Keys start with `['posts']`: `['list', mine]`, `'notable'`, `['post', id]`. Commands on posts and consents invalidate `['posts']`, `['notes']` and `['social','feed']`. The consent dialog has a query of its own without cache (`gcTime: 0`, `staleTime: Infinity`).
- `NoteCard` gets an optional state line and can leave out "Pinned by". It still has no prop for an asker.
- `useDraft` is one hook around `sessionStorage`, key `nexus.post-draft:<userId>:<new | postId:version>`. Logout and account deletion remove all keys with this prefix.
- `features/notes` does not import `features/posts`: the dialog takes the post query from `services/postService.ts`. `features/posts` uses `NoteCard` from `features/notes`.
- Reuse: `ReportDialog`, `cover`, `confirm-dialog`, `CommunityNav`, the relative time of 040.
- Commit in this order: consent, reading, helpful and notable, writing with the draft, editing, links.

## Decisions (Opus's call, override if wrong)
- **The consent repair comes first.** Without it no quote of another person can ever appear.
- **The whole post is in the consent dialog,** not behind a link. Otherwise the version agreed to might not be the one read.
- **The warning before an edit stands above the button, which repeats it.** A second dialog would add a click without adding information.
- **"No post is notable" is one line, not an empty box.** The rule stays visible and nothing looks broken.
- **The draft is in `sessionStorage`:** it survives a refresh and goes with the tab, which fits shared computers. No server drafts (045).
- **No preview, formatting, pictures, comments, tags, search or sharing button.** Nobody asked; plain text looks the same in the form.
- **Known limit:** two tabs that edit the same post overwrite each other; the last one wins, as the API has it.

## Scope
- May edit: `frontend/src/features/posts/**` (new), `frontend/src/pages/{Posts,Post,PostEditor}.tsx` (new), `frontend/src/pages/Notes.tsx`, `frontend/src/services/{postService,noteService}.ts` (`postService` new), `frontend/src/app/**`, `frontend/src/components/layout/{Sidebar,CommunityNav}.tsx`, `frontend/src/components/ui/**` (missing variants only), `frontend/src/features/notes/**`, `frontend/src/features/social/FeedPost.tsx`, `frontend/src/features/settings/**` (the sentence, removing drafts), `frontend/src/features/admin/**` (the kind), `frontend/src/lib/errors.ts`, `frontend/src/types/ui.ts`, `artifacts/screenshots/048/**`, the tests below
- Must not touch: any `package.json` or lockfile, any baseline image, `packages/**`, `backend/**`, `docs/**`, other features and pages

## Tests (written test-first by the area worker)
Worker commits `test(048)` red first; tests are read-only after that commit. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/posts/rules.test.ts`: every row of the state table, a deleted contributor with each status; what can be chosen, with a note in this post, in another and in none; changes with only spaces added, title, text, set, nothing; names to ask for own, agreed, asked and declined notes; 0, 1 and 7 marks.
- `frontend/tests/posts/posts-page.test.tsx` (`<App/>`): notable filled, empty, failed; paging with a repeated `id`; mine; empty; covered cards.
- `frontend/tests/posts/post.test.tsx`: as reader, author and quoted person; **for readers the HTML is identical with `quotes: []` whether or not the author has pending notes**; helpful in every mix of `canMark` and `isMarked`, not counted, refused, double click; report, delete, not found, covered.
- `frontend/tests/posts/editor.test.tsx`: publish; limits; 10 notes; each refusal with everything kept; edit sends only changes; the warning comes and goes with the text; a post without notes left; a stranger; focus reload does not overwrite.
- `frontend/tests/posts/draft.test.tsx`: refresh for new and edit; another version; another user in the same tab; saved, discarded, logout, account deleted; storage that throws; no note text in storage; a chosen note on page 3 and one that is gone; `?note=`.
- `frontend/tests/posts/plain-text.test.tsx`: `<script>`, `<img onerror>`, markdown and a `javascript:` link in title, text, excerpt and quote stay text in card, page, feed and consent dialog.
- `frontend/tests/admin/post-reports.test.tsx`: the kind, its words and actions.
- `frontend/tests/notes/quote-consent.test.tsx`: agree sends the version of the loaded post, also when the list has an older one; `POST_CHANGED`, then agree to the new one; post gone, failed to load, covered; no reload on focus; no, take back, agree after all; a note without a post as before.
- `frontend/tests/notes/note-in-post.test.tsx`: "My notes" with `post` in each status, the link, the menu entry gone; the group's notes show nothing of it.
- `frontend/e2e/posts.spec.ts`: write, refresh, publish, read and agree, mark, edit, delete, by keyboard at 1440 px and at 375 px; axe and overflow at 375, 768 and 1440 on all pages, menus and dialogs, with the long data.

**Allowed edits to existing tests, all in `test(048)`**
- Helpers and fixtures: post endpoints, empty by default; `post: null` in `about-me` and in every `Note`. New data goes into `tests/helpers/posts.ts` and `e2e/helpers/posts.ts`.
- One more link in the Community row, one more entry in the menu of "My notes", the title of a post in the feed is a link, one more line in the delete dialog.
- `e2e/shots.spec.ts`: `posts`, `post`, `post-author`, `post-editor`, each also empty or long, `post-covered`, `quote-consent`.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none (`Note.post` comes with spec 045).

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; open the shots and fill in the checklist; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, a baseline that differs, a type missing in `@nexus/contracts`, another text about consent
- Never: use `dangerouslySetInnerHTML` or a markdown renderer; agree without a click on the version shown; tell readers that a quote is missing; store other people's words in the browser; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Should unsaved text also survive closing the tab? Default: no, only a refresh; on a shared computer it would stay behind.

## Commands
- At the repo root run `npm ci`. Export `E2E_ORIGIN=http://127.0.0.1:3148` in each browser test shell. Use the 058 origin helper for mocks. Generate a temporary config with `sed 's/3100/3148/g' frontend/playwright.config.ts > frontend/playwright.048.config.ts`. Remove it after verification. Leave demo ports 3100 and 4100 untouched.
- Red check: `cd frontend && npx vitest run tests/posts tests/notes`
- Test from root with `npm run lint -w frontend && npm run typecheck -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run build -w frontend && HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.048.config.ts`
- Shots from root with `SHOTS_DIR=../artifacts/screenshots/048 HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- --config playwright.048.config.ts e2e/shots.spec.ts`. Do not commit html/.
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Integration only, in a clean worktree without env files. Check ports 3000 and 4000 first. Use a fresh local education_online_test_048 database and dedicated local Redis DB 9 with all four explicit store URLs per astra-lead.md. Run `npm run db:migrate -w backend` then `HOST=127.0.0.1 PORT=4000 JWT_ACCESS_SECRET=local048a JWT_REFRESH_SECRET=local048b npm start -w backend`.

## Playwright
The worker's proof is `e2e/posts.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/048/`. Browsers A (author), B (quoted), C (reader), each its own session; A and B were in one room.
1. A new user opens Community -> Posts -> honest empty texts. Save `empty.png`.
2. A pins an own message and one by B, writes a post with both, presses F5 before publishing -> text and choice are still there. Publish -> "1 person was asked". Save `editor.png`, `post-author.png`.
3. C reads the post -> A's quote only, and nothing about another. Save `post-reader.png`. No answer C receives holds B's name or the room's.
4. B opens "About me" -> reads the post in the dialog. Meanwhile A changes the text -> B agrees -> "The post was changed while you were reading." -> agrees again -> C sees B's words. Save `consent.png`.
5. A edits the title -> the warning names B -> save -> B's words are gone for C, and B is asked again. Save `edit-warning.png`.
6. B agrees, then takes it back -> gone for C after a focus change; A reads that B does not want this.
7. C (new account) marks the post -> "not counted". A and B see no "Helpful" button. With five accounts made 8 days old by SQL marking it -> under "Notable this week". Save `notable.png`.
8. A post with `<script>alert(1)</script>` and `**bold**` -> shown as typed, no dialog.
9. D follows A, who shares "Public notes and posts" -> the title in D's feed leads to the post. A deletes it -> gone from D's feed after a focus change, and "We could not find this post." at its address.
10. Flows 2, 3, 4 and 5 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The line that sends `postVersion`, and where its value comes from
- The diff of existing test files, showing only the allowed edits
- Shot paths at the three sizes, the checklist per screen, and the honest weak points
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit = Task failed (not a deliverable).
