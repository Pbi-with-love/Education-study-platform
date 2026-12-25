---
area: fe
depends_on: ["045", "047", "058"]
parallel_with: ["053", "054"]
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, frontend/docs/style-guide.md]
---

# Spec 048: Posts from discussions (frontend)

## Goal
A learner writes a post around notes they pinned, the people quoted read it before they agree, and readers mark what helped (insight S15). This also repairs "About me" (041), where every "Agree" to a quote in a post is refused today: the frontend sends no `postVersion`.

Checked against the code of 2026-12-25 (after 058 and 060). All dependencies are merged.

## Three rules above the rest
1. **Nobody agrees to a text they have not seen.** The `postVersion` sent is the `version` of the post shown in the dialog, never the one from the list.
2. **Readers learn nothing about quotes that are not shown:** no number, gap, placeholder or word. Only the author sees their state. No room, group or question is named on a post or in the consent dialog.
3. **Nothing is made up.** No sample posts, no filled-up "notable", no guess why something is refused. Codes and flags decide, never `message`.

## Pieces, in this order
Each piece is a red `test(048)` commit, then a `feat(048)` commit; its tests are frozen from then on. After each piece its own tests, typecheck and lint pass.

### 1. Agree to a quote ("About me")
- [ ] An entry with `post` differs from 041 only in this; entries without `post` stay exactly as they are.

| `publicStatus` | Line on the card | Buttons |
|---|---|---|
| `asked` | `<name> wants to quote this in the post "<title>".` | "Read the post", "No" |
| `agreed` | `Your words may be shown in the post "<title>".` | "Take back" |
| `declined` | `<name> wants to quote this in the post "<title>".` | "Read the post again" |

- [ ] "Read the post" opens a dialog "Make your words public?" that loads `GET /api/posts/:id`: my words on top, then title and whole text, then "Everyone signed in to Nexus can read your words there, with your name. If the title or text changes, you are asked again. Other quotes can come and go. You can take this back at any time." Buttons "Cancel" and "Agree".
- [ ] "Agree" sends `{ agree: true, postVersion }` from the loaded post. It is disabled while the post loads, reloads or failed to load, and while a covered post is not opened with "Show anyway".
- [ ] The text in the open dialog never changes silently: no reload on focus, reconnect or by another command.
- [ ] `POST_CHANGED`: the dialog loads the post again and says at the top "The post was changed while you were reading. This is the new text." A covered text is covered again. It never agrees by itself.
- [ ] `POST_NOT_FOUND` or `NOTE_NOT_FOUND`: the dialog closes, the list loads again, and above it stands "This post is no longer there." or the text of 041.
- [ ] "No" and "Take back" work at once and need no post.
- [ ] `POST_CHANGED` for an entry shown without a `post` (it was put into one meanwhile): the dialog closes, the list loads again, and the card says "This is now meant for a post. Read the post first."

### 2. Write and read a post
- [ ] Routes inside `RequireAuth`: `/posts/new` (`?note=<noteId>`) and `/posts/:id`; "Community" in the rail is current on `/posts*` (`getScreenFromPath` returns `'people'`; `Sidebar` needs no change).
- [ ] **My notes:** the menu entry "Write a post with this" opens `/posts/new?note=<id>`; not for a declined note, a deleted contributor or a note with a `post`. A note with a `post` has the line `In your post "<title>"` with a link to it, and its state reads as in the table below. A group's notes show nothing of a post.
- [ ] **Form:** title (1 to 120) and text (1 to 10,000), counted in code points after trim, each with a counter; "Notes to quote": my notes with "Load more", chosen by checkbox, 1 to 10 ("3 of 10"; at 10 the others are disabled with "You can quote 10 notes."). No `maxLength`: a long paste is kept and the counter turns into the error.
- [ ] Not to be chosen, with the reason in the row: declined (`<name> does not want this to be public.`), deleted contributor ("This account was deleted."), in another post (`Already in your post "<title>"`). A chosen note that becomes one of these can still be unticked.
- [ ] No notes at all: "You need at least one note. Pin a message in a room or a group chat first."
- [ ] Beside the text: "Quote people through notes, not in your own text. Then they are asked." and "Plain text: it shows exactly as you type it."
- [ ] Above the button: "Everyone signed in to Nexus can read this at once, with your name." If a chosen note is by someone else, also `<names> is/are asked first. Their words show up when they agree.`
- [ ] A chosen id that is not on a loaded page (from `?note=` or the kept text of piece 5) is looked for by loading further pages; "Publish" waits. If the notes end without it, it is dropped with "1 note is no longer there." If a page fails, "Try again" stands there and nothing is dropped.
- [ ] "Publish": two clicks send one request. Then `/posts/:id` replaces the form in the history, with the toast "Published.", "Published. 1 person was asked." or "Published. 2 people were asked." (different people whose note in the answer is `asked`).
- [ ] After any refusal everything typed and chosen stays, and my notes load again. `INVALID_STATE`: "One of these notes can't be used: the person said no or deleted their account, or the note is already in another post. Nothing was published." `NOTE_NOT_FOUND`: "One of these notes is no longer there. Nothing was published." `RATE_LIMITED`: "You published 5 posts in 24 hours. Try again later."
- [ ] **Post page:** author with picture (leads to the person's page), date, "Edited on <date>" if so, title, text with its line breaks, then "Quotes": each `quotes` item as `PublicNoteCard` without "Pinned by", with its menu ("Report", or "Take back" on my own words). No quotes: no heading, nothing in their place.
- [ ] For the author (`notes` is not `null`) the part is "Notes in this post" instead: every item of `notes` in the order received, without a menu, with the first line that applies:

| Note | Text |
|---|---|
| `contributor.userId` is `null` | "This account was deleted. Readers don't see these words." |
| `agreed` | "Readers see this." |
| `asked` | `Waiting for <name> to agree. Readers don't see this yet.` |
| `declined` | `<name> does not want this to be public. Readers don't see it.` |
| `none` | "You stopped showing this. Readers don't see it." |

- [ ] `isCovered`: `Cover` ("Reported by several people.", "Show anyway") around title, text and quotes; none of them is in the HTML before the click.
- [ ] `POST_NOT_FOUND`, also on a later reload, or an id that is no UUID: "We could not find this post." with "Back to posts". No old text stays.

### 3. Find posts and mark them
- [ ] `CommunityNav` gets the third link "Posts". Route `/posts` (`?mine=true`): "Write a post" (the primary button), "Notable this week", "Newest" with the tabs "All" and "Mine" and "Load more". With "Mine" the notable part is away.
- [ ] A card: author with picture, date, "Edited" if so, title (link to the post), excerpt ("..." when it has 300 characters), "Marked helpful by 7 people" (1: "Marked helpful by 1 person"; 0: nothing). No views, no rank number. While covered: no title, excerpt or link.
- [ ] Under "Notable this week": "Published in the last 7 days and marked helpful by at least 5 people. One post per author." If none qualifies: no heading, only "No post is notable this week. It takes 5 people who mark it as helpful within 7 days." If it fails to load, "Newest" still works.
- [ ] Empty: "No posts yet. Pin messages that helped you, then write a post around them." Mine: "You have not written a post yet."
- [ ] In the study feed (046) the title of a post leads to `/posts/:id`, not while covered.
- [ ] **Helpful**, on the post page: a button "Helpful" with `aria-pressed` if `canMark` or `isMarked`, with the sentence of the card beside it. Else only the sentence, without a reason. It changes after the server's answer; two clicks send one request.
- [ ] `isCounted: false`: "Thanks. Your account is less than 7 days old, so this mark is not counted." `INVALID_TARGET`: "You can't mark this post." `RATE_LIMITED`: "You marked 30 posts in 24 hours. Try again later." The post loads again after each error.

### 4. Edit, delete, report
- [ ] Menu "Options for this post": the author has "Edit" and "Delete post", everyone else "Report" (`ReportDialog` with `{ postId, reason }` and `BOARD_REPORT_PRIVACY_TEXT`; the preview of a covered post is "Reported by several people.").
- [ ] Delete asks first: "This erases the post and its helpful marks. Your notes stay in My notes, but the quotes are no longer public." Then `/posts?mine=true` replaces the page, with the toast "Post deleted."
- [ ] `/posts/:id/edit`: the same form with title, text and the attached notes first; a declined one can stay or go. Only what changed after trim is sent, `noteIds` (the full set) only if the set changed. Nothing changed: the button is disabled. If all attached notes are gone and none is chosen, title and text can still be saved, without `noteIds`.
- [ ] When title or text really differ and an `agreed` note by someone else stays: `<names> will be asked again. Their words are hidden from the post until they agree.` above the button, which then reads "Save and ask again"; otherwise "Save". Notes added: the line about asking first. Notes taken out: "Quotes you take out leave the post."
- [ ] After saving: the post, replacing the form, with the toast "Saved." Refusals as in piece 2, ending in "Nothing was saved."; `RATE_LIMITED`: "You changed posts 20 times in 24 hours. Try again later."; `POST_NOT_FOUND`: the not-found page.
- [ ] Someone else's post: "Only its author can edit this post." with "Open post".
- [ ] The dialog for deleting the account also says "Your posts are erased. Your words quoted in other people's posts are gone from them."

### 5. Unsaved text, and the proof in the browser
- [ ] On `/posts/new`, title, text and chosen note ids are kept in `sessionStorage` while typing, one entry per user. After a refresh or on coming back: "We kept your unsaved text." with "Discard". A `?note=` is added to the chosen ones, then removed from the address.
- [ ] The entry goes after publishing, "Discard", logout (also from the suspended screen) and deleting the account; not when the session expires. The text of notes is never in it. If storage throws, the form still works.
- [ ] `e2e/posts.spec.ts` passes, and the screenshots are looked at and corrected.

### Quality, in every piece
- [ ] Lists and the post load again on focus; a form is never overwritten. An `id` is not shown twice in one list.
- [ ] Everything written by people is plain text: `<script>`, `**bold**` and links show as typed.
- [ ] A title of 120 and a text of 10,000 characters without spaces, 10 quotes, a 60-character name and 45 posts: nothing overflows at 375, 1024 and 1440 px.
- [ ] Controls are at least 44 px high and work by keyboard; counters and errors are tied to their fields with `aria-describedby`; axe is clean; `architecture.test.ts` and `style-rules.test.ts` pass unchanged.

## Design note
Same look as Board (047) and Notes (041); every class below is already in use there.

**Layout.** All pages: `<Page>`, content `max-w-3xl`, one column at 1440, 1024 and 375; only wrapping differs.
- Posts: `CommunityNav`, `PageHeader` ("Posts", "What people learned, with the words that helped them.") with the link "Write a post" as action in the look of `Button` `default` (`bg-primary text-primary-ink`, `min-h-11 rounded-xl px-4 font-bold`, hover and active tokens); then sections `space-y-8`, headings `h3 text-xl font-display font-bold`. The tabs (`TabsList`, `w-full sm:max-w-xs`) stand under "Newest". At 375 the action goes under the title, as `PageHeader` does already.
- Card: `Card` with `space-y-3`: `PersonAvatar` and `PersonLink` with date `text-xs text-fg-subtle` beside them, teaser, helpful line `text-xs text-fg-muted`. Not clickable as a whole.
- Post: link "Back to posts" (as "Back to board"), one `Card` with author row and `ActionsMenu` on the right, `h2` title `text-2xl font-display`, text `text-base max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]`, below it the helpful row. Quotes are cards under it, not inside it.
- Form: one `Card`: title, text (`rows={12}`), notes as a `fieldset` with rows `divide-y divide-line` in a box `max-h-96 overflow-y-auto`; row = `label` with a 20 px checkbox (as `BoardFilters`), the words (`line-clamp-4`), "<name>, <date>", the reason. Then notices, error, button. At 375 the button is `w-full sm:w-auto`.
- Consent dialog: `DialogContent` with `sm:max-w-2xl`; my words in a `bg-surface-2 rounded-xl p-3` box, the post under it; the dialog scrolls as a whole, the buttons are at its end.

**States.** Loading: centred `Loader2` with "Loading posts.", "Loading post." or "Loading notes." Failed with nothing shown: `LoadFailed` with "Could not load this. Try again." Failed reload with content: the content stays, with the alert row of `BoardList` above it. Failed next page: `LoadFailed` in place of "Load more". Empty: one sentence in a `Card`. Sending: button disabled with "Publishing...", "Saving...", "Deleting..."; form fields disabled. Covered: `Cover`. Gone: not-found card.

**Focus.** Tab order is reading order; menu before text, as on the board.
- Publish and save navigate with `state: { focus: true }`: focus on the article (`tabIndex={-1}`). Delete does the same: focus on the list region.
- A refusal: focus on its `role="alert"` (`tabIndex={-1}`). Dialogs and menus: back to what opened them.
- Take back on the post page: focus on the article, status "You took your words back." Agree: as in 041 (the list region, since the button is gone). "Discard": the title field. "Helpful" that disappears after unmarking: the article.

**Races and what wins.** Every command: guard with a ref, `await cancelQueries({ queryKey: ['posts'] })` after the answer, write the server's answer, invalidate `['posts']`; after an error invalidate too. As `useBoardQuestion`.
- Older load against a mark, edit or take back: the command's answer. A post that became 404 on focus: not found wins over the kept data.
- Form against reload: the title and text the form opened with are the base for "changed"; the names in the warning come from the newest `notes`.
- Agree against an edit: the server says `POST_CHANGED`; the reader reads again. A reload that fails keeps "Agree" disabled although old text is there.
- Leaving while "Publish" runs: no navigation afterwards, but the kept text is removed and the toast shows.

**Structure.** `.tsx` files in `features/` outside `state/` may not import `services/` or React Query (`architecture.test.ts`, rule h).
- `services/postService.ts`: calls, `reportPost`, keys `['posts','list',{mine}]`, `['posts','notable']`, `['posts','post',id]`.
- `features/posts/`: `PostTeaser.tsx` (`features/social/FeedPost.tsx` moved here with `git mv`, plus the link; `FeedItem` imports it from `../posts`), `PostList.tsx`, `PostView.tsx`, `PostForm.tsx`, `NotePicker.tsx`, `rules.ts`, `draft.ts`, `state/{usePostLists,usePost,useNoteChoice}.ts`, `index.ts`. It must not import `features/social` (cycle), and `features/notes` must not import `features/posts`.
- `features/notes/`: `QuoteConsentDialog.tsx`, `state/useQuotePost.ts` (key `['quote-consent', id]`, outside `['posts']` so that no invalidation reaches it; `gcTime: 0`, `staleTime: Infinity`, no refetch on focus or reconnect), `quoteStateText` in `rules.ts` for My notes and the post page. `NoteCard.contextLine` becomes `ReactNode` with `min-w-0 [overflow-wrap:anywhere]`; `PublicNoteCard` gets `showPinner = true`.
- `respondConsent(noteId, agree, postVersion?)`; `invalidateNoteLists` also invalidates `['posts']`.
- Reused: `uniqueById`, `isValidUuid`, `BOARD_REPORT_PRIVACY_TEXT` and, newly exported, `useFocusRefetch` from `features/board`; `ActionsMenu`, `ReportDialog` (new `postId`, `onSubmitPost`) from `features/chat`; `PersonAvatar` from `features/groups`; `formatRelativeTime` from `features/notifications` (cards); `formatDateLabel` from `lib/date.ts` (post page, picker); `LoadFailed` from `features/progress`; `ConfirmDialog`; `Cover` (new optional `onShow`). Names are joined with `Intl.ListFormat('en-GB')`.

| Case | Test |
|---|---|
| version from the dialog, changed, gone, failed, covered, late `post` | `tests/notes/quote-consent.test.tsx` |
| state texts, who can be chosen, what changed, names, counts | `tests/posts/rules.test.ts` |
| write, refusals, lookup of notes, edit, warning, stranger | `tests/posts/editor.test.tsx` |
| reader, author, quoted person, helpful, menu, delete, races | `tests/posts/post.test.tsx` |
| lists, notable, paging, empty, failed, feed link | `tests/posts/posts-page.test.tsx` |
| unsaved text | `tests/posts/draft.test.tsx` |
| whole flow, axe, overflow, keyboard, three sizes | `e2e/posts.spec.ts` |

## Decisions (Opus's call, override if wrong)
- **The consent repair comes first.** Without it no quote of another person can ever appear.
- **The whole post is in the consent dialog,** not behind a link, so the version agreed to is the one read. Its buttons are "Cancel" and "Agree" like today's dialog; "No" stays on the card.
- **The warning before an edit stands above the button, which repeats it.** A second dialog adds a click, not information.
- **Error texts of posts live in `features/posts/rules.ts`** as overrides of `errorText`, like `noteErrorText`. So `lib/errors.ts`, which 053 and 054 change, stays alone.
- **Cut, because S15 works without it:** keeping unsaved text while editing (the saved post is still there); the words "Its quotes are hidden with it" in the admin dialog (058 already names the kind "Post"); shots in `e2e/shots.spec.ts` (`posts.spec.ts` takes them); invalidating the study feed (it holds only posts of others and loads when opened); menus on the author's own list of notes ("Edit" takes notes out); no preview, formatting, pictures, comments, tags, search or sharing button.
- **Known limit:** two tabs that edit the same post overwrite each other; the last one wins, as the API has it.

## Scope
- May edit under `frontend/`: `src/features/posts/**` (new), `src/features/notes/**`, `src/pages/{Posts,Post,PostEditor}.tsx` (new), `src/services/{postService,noteService}.ts` (`postService` new), `src/app/{router,layout,session}.tsx`, `src/components/layout/CommunityNav.tsx`, `src/components/ui/cover.tsx`, `src/features/social/{FeedPost,FeedItem}.tsx`, `src/features/board/index.ts` (one export), `src/features/chat/ReportDialog.tsx`, `src/features/settings/DeleteAccountDialog.tsx` (one sentence), the tests below; `artifacts/screenshots/048/**`
- Must not touch: any `package.json` or lockfile, any baseline image, runner configuration in git, `packages/**`, `backend/**`, `docs/**`, `src/lib/errors.ts`, `src/types/ui.ts`, `src/features/social/index.ts`, other features and pages

### Parallel work
- **053: yes, at the same time in its own worktree.** No source file is in both. 053 works in `features/social` too, but not in `FeedPost.tsx` or `FeedItem.tsx`.
- **054: yes, too,** as its spec stands now: it changes `src/App.tsx` and `features/social/rules.ts`, neither of which is in this scope. If it comes back to `src/app/router.tsx` or `DeleteAccountDialog.tsx`, whoever merges second resolves single added lines; so keep the changes there that small.
- Tests: new data goes only into the new helpers below; do not touch `tests/helpers/{app,social,groups,fetch-stub}.ts*`, `e2e/helpers/{mock-api,social}.ts` or `e2e/shots.spec.ts`.

## Tests
Tests first, per piece. Vitest renders `<App/>` through `installAppStub()` and `renderAt()` from `tests/helpers/app.tsx`; post routes are set with `stub.setRoute`. No real waiting. Ids of posts are UUIDs.

**New**
- `tests/helpers/posts.ts`: `makePost`, `makePostCard`, `makeNote`. `e2e/helpers/posts.ts`: `installPostsMock(page, state)`, routes set after `installMockApi`, with `E2E_ORIGIN` from `e2e/helpers/origin.ts` in the CORS headers.
- `tests/notes/quote-consent.test.tsx`: the version sent is the loaded one although the list has an older one; `POST_CHANGED`, then agree to the new one; the reload fails; gone; covered; focus and a command elsewhere cause no reload; no, take back, "Read the post again"; an entry without a post sends exactly `{ agree: true }`; an entry that got a post meanwhile.
- `tests/notes/note-in-post.test.tsx`: My notes with a `post` in each state, the link, the menu entry there and gone; a group's notes show nothing of it.
- `tests/posts/rules.test.ts`: every row of the state table, a deleted contributor with each status; what can be chosen; changes with only spaces added, title, text, set, nothing; names for own, agreed, asked and declined notes; 0, 1 and 7 marks; code points with emoji.
- `tests/posts/editor.test.tsx`: publish and its toasts; limits; the 11th note; each refusal with everything kept; double click; `?note=` on page 3, gone, and with a failing page; edit sends only changes; the warning comes and goes; no notes left; a stranger; focus does not overwrite.
- `tests/posts/post.test.tsx`: reader, author, quoted person; **for a reader the HTML with `quotes: []` has no word about quotes**; plain text (`<script>`, `<img onerror>`, markdown, `javascript:`) in title, text and quote; helpful in every mix of `canMark` and `isMarked`, not counted, refused, double click, an older load that answers late; take back; report body; delete; not found, malformed, gone on focus; covered.
- `tests/posts/posts-page.test.tsx`: notable filled, empty, failed; paging with a repeated `id`; mine; empty; covered cards; title in the feed as a link, not while covered.
- `tests/posts/draft.test.tsx`: refresh; another user in the same tab; gone after publish, "Discard", logout, account deleted; kept when the session expires; storage that throws; no text of a note in storage.
- `e2e/posts.spec.ts`: agree; write, refresh, publish, mark, edit, delete, by keyboard at 1440 px and at 375 px; axe and overflow at 375, 1024 and 1440 on all pages, menus and dialogs, with the long data; screenshots of every page and dialog at the three sizes, plus `notes?tab=about-me`.

**Existing tests that go out of date: approved, no need to ask**
- `tests/notes/rules.test.ts`, "noteActions": the expected labels gain "Write a post with this" directly before "Delete note" where the note has no post, is not declined and its contributor exists.
- `tests/board/navigation.test.tsx`: a third link "Posts" in the Community row.
- `tests/social/feed.test.tsx`: the title of a post is a link.
- `tests/app/settings.test.tsx`: one more sentence in the dialog.
- `e2e/{notes,people,board}.spec.ts`: only what the same four changes force. List every changed line in the report. Any other existing test that fails is a fault of the code, or a question.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract need for the backend (not for this worker):** the consent carries `postVersion` but no post id. If a note moves to another post with the same version while the dialog is open, "Agree" counts for a post the person did not read. A `postId` in `PUT /api/notes/:noteId/consent` would close it.

## Boundaries
- Always: follow `docs/agents/astra-lead.md`, section "Sol"; the design is above, do not design again; branch on `code`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside the scope, any other change to an existing test, a type missing in `@nexus/contracts`, another text about consent
- Never: `dangerouslySetInnerHTML` or a markdown renderer; agree without a click on the version shown; tell readers that a quote is missing; store other people's words in the browser; edit tests after their red commit; write `docs/`; commit secrets; push or merge

## Open questions
- Should unsaved text also survive closing the tab? Default: no, only a refresh; on a shared computer it would stay behind.

## Commands
- Once, from the root: `npm ci`, then `sed 's/3100/3148/g' frontend/playwright.config.ts > frontend/playwright.048.config.ts` (untracked; remove it at the end). Leave ports 3100 and 4100 alone.
- Per piece: `cd frontend && bash ../scripts/heavy.sh npx vitest run --maxWorkers=2 <the test files of the piece>`
- Test, at the end, from the root:
  - `npm run typecheck -w frontend && npm run lint -w frontend`
  - `cd frontend && bash ../scripts/heavy.sh npx vitest run --maxWorkers=2 tests/posts tests/notes tests/board tests/social/feed.test.tsx tests/social/leftovers.test.tsx tests/app/settings.test.tsx tests/app/routing.test.tsx tests/app/suspended.test.tsx tests/room/report-anonymity.test.tsx tests/unit/architecture.test.ts tests/ui/style-rules.test.ts`
  - `cd frontend && E2E_ORIGIN=http://127.0.0.1:3148 HEAVY_ALONE=1 bash ../scripts/heavy.sh npx playwright test --config playwright.048.config.ts e2e/posts.spec.ts e2e/notes.spec.ts e2e/people.spec.ts e2e/board.spec.ts`
- No whole suite and no build; they run once after the merge.
- Run: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4999 npx vite --host 127.0.0.1 --port 3148 --strictPort`

## Playwright
The worker's proof is `e2e/posts.spec.ts` with mocks. After the merge the **live check** (not this worker) runs these against the real backend, with its own ports and local database; A (author), B (quoted) and C (reader) were in one room:
1. A new user opens Community, then Posts -> honest empty texts.
2. A pins an own message and one by B, writes a post with both, presses F5 before publishing -> text and choice are still there. Publish -> "1 person was asked."
3. C reads the post -> A's quote only and nothing about another. No answer C receives holds B's name or the room's.
4. B opens "About me" and reads the post in the dialog. Meanwhile A changes the text -> B agrees -> "The post was changed while you were reading." -> agrees again -> C sees B's words.
5. A edits the title -> the warning names B -> save -> B's words are gone for C, and B is asked again. B agrees, then takes it back -> gone for C after a focus change.
6. C (new account) marks the post -> "not counted". Five accounts made 8 days old by SQL mark it -> under "Notable this week".
7. A deletes the post -> "We could not find this post." at its address.

## Evidence required in worker_done (one consolidated report)
- SHA of every red and feature commit; files changed
- Commands with pass and fail counts, lint and typecheck included
- The line that sends `postVersion`, and where its value comes from
- The diff of existing test files, showing only the approved edits
- Screenshot paths at 1440, 1024 and 375, and the honest weak points
- Every case without a test, departures, contract needs, assumptions

## Failure semantics
Non-zero test exit or a test changed after its red commit = Task failed (not a deliverable).
