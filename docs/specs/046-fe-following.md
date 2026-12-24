---
area: fe
depends_on: [041, 043, 045]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 046: People: following, study feed and suggestions (frontend)

## Goal
A learner decides what to share, follows others, reads what they really did, and gets a few suggestions of people who study the same (insights S1, S4, S2). At every switch it is plain who can see what.

## Two rules above the rest
1. **Nothing is made up or hinted at.** No example people, no "online now", no guess why someone cannot be followed, is gone or is not suggested, and no word that something is missing or hidden.
2. **Codes decide.** Every refusal and empty state follows from `code`, `reason` or a flag of the contract, never from `message`.

## Acceptance criteria

### Where it is
- [ ] One new entry in the Sidebar, "People", leading to `/people`. On mobile it is reached from Profile, like "Notes" (041). The bottom bar stays as it is.
- [ ] `/people` has four tabs, in the URL (`?tab=`): "Feed" (first), "Suggested", "Following", "Followers".
- [ ] `/people/:userId` is the page of one person. Both routes are guarded; F5 and Back keep the place.
- [ ] The Sidebar has nine entries now: at 1440x600 each can still be reached, by mouse and by keyboard.
- [ ] **A name leads to that person's page** in: the lists and the feed here, notes (contributor and pinner), the members of a group. In a room, the menu of a person (029) gets "View page"; opening it does not end the stay. A deleted user is plain text.

### What I share (a section of `/settings`)
- [ ] Heading "What I share", reachable as `/settings#sharing`. Above the switches: "Everything is off until you switch it on. Anyone with a Nexus account can follow you without asking. Followers see what you switch on, with your name, from now on and not from before." and "Switch something off and nobody can load it any more. Your followers stay." and "While something is on, everyone with an account can also see how many followers you have and how many people you follow."

| Kind | Label | Line below |
|---|---|---|
| `sessions` | Study sessions | Your study and focus minutes and the topic, after a session in a public room has ended. Never which room. |
| `goals` | Goals reached | How many goals you reached in a session in a public room. Never what they say. |
| `achievements` | Achievements | Name, rarity and date. Some also count study in private rooms, so the date can show that you studied that day. |
| `notes` | Public notes and posts | Notes you pinned that are public, and your posts. Everyone signed in can read these anyway; this also puts them in your followers' feed. |

- [ ] Below them a fifth switch, "Suggest me to others": "Other people who switched this on can see your name and what you have in common: topics you chose, your study level, and the part of the day you both usually study. The part of the day comes only from public rooms, from now on. You get suggestions too." and "It works while you share at least one thing above, because otherwise nobody could follow you."
- [ ] A switch is busy until the answer and shows the server's value. A refusal puts it back, with the reason. Before the first answer no switch shows a position. Two quick clicks send one request.

### Feed
- [ ] Newest first, "Load more", each with name, picture, and time ("5 min ago", full date as `title`):

| Item | Text |
|---|---|
| `sessions` | "<name> studied for 52 min, 25 min of it focused." Without the second part at 0. Below: "Topic: <topic>", if there is one |
| `goals` | "<name> reached 1 goal in a session." / "... 3 goals ..." |
| `achievements` | "<name> earned <achievement>." and the rarity as a badge |
| `notes` with `note` | "<name> pinned a note." and the public note of 041, with its menu |
| `notes` with `post` | "<name> published a post.", title and excerpt as plain text, "..." after 300 characters. With `isCovered`: "Reported by several people." and "Show anyway"; title and excerpt are not in the page before that click |

- [ ] An unknown kind is left out. An `id` already shown is not shown twice. The feed loads again when the page or window gets the focus, so an item taken back goes.
- [ ] Empty: "Nothing here yet. What the people you follow share shows up here. Open a name in a room, a group or a public note to follow someone." The same text whether I follow nobody or they share nothing.

### Page of a person
- [ ] Picture, name, `@username`; "Follows you" if so; "N followers" and "N following" only if `counts` is not `null`, else nothing in their place.
- [ ] One state for the main action, the first that applies:

| Flags | Shows |
|---|---|
| `isMe` | "This is your page. Everyone with an account can open it. They see your name, username and picture, and the two numbers while you share something." with "Copy link" and "What I share" |
| `isFollowing` | "You follow <name>." with "Unfollow" and "Open feed" |
| `canFollow` | "Follow" (the primary button) |
| else | "You can't follow this person right now." and no button |

- [ ] A menu, not for myself: "Remove from my followers" if they follow me; "Don't let them follow me" if they do not; with `isRemoved` instead the line "You don't let <name> follow you." with "Allow again".
- [ ] `USER_NOT_FOUND` or a malformed id: "We could not find this person." with "Back to People".

### Following and followers
- [ ] Both lists: picture, name, `@username`, "since <date>", newest first, "Load more". Following: "Unfollow", at once, without a question. Followers: "Remove".
- [ ] Remove, and "Don't let them follow me", ask first: "<name> can't follow you until you allow it again, and no longer gets what you share in their feed. They are not told. Public notes and posts stay readable for everyone."
- [ ] Above the followers: "Only you see this list. Nexus does not notify you about new followers." Below it, only if there is someone: "People who can't follow you", with "Allow again" and "They may follow you again, but don't yet."
- [ ] Empty: "You follow nobody yet." / "Nobody follows you yet." If I share nothing, the second adds "People can follow you once you share something." with "What I share".

### Suggested
- [ ] Each person with picture, name, `@username` and why, as sentences from `topics`, `level` and `dayPart`, only for what is not `null`: "You both study Graphs and SQL." "You are both at intermediate level." "You both usually study in the evening." (in the morning, in the afternoon, at night). Nothing else: no score, percentage or rank.
- [ ] "Follow" and "Not for me". The second asks first: "<name> is never suggested to you again. They are not told. This cannot be undone." After either, the person goes and the place stays empty.
- [ ] Below the list: "New suggestions from <date>." from `nextAt`; no refresh button.
- [ ] Without people, by `reason`:

| `reason` | Text | Way on |
|---|---|---|
| `off` | "Suggestions are off. Switch them on to find people who study the same." | "What I share" |
| `not_sharing` | "Share at least one thing first. Otherwise nobody you are suggested to could follow you." | "What I share" |
| `no_topics` | "Choose what you study first. Suggestions are people with the same topics." | "Choose topics" (in Settings) |
| `none` | "Nobody to suggest right now." and the `nextAt` line, if set | none |

### Refusals and fresh data
- [ ] `CANNOT_FOLLOW`: "You can't follow this person right now." `FOLLOW_LIMIT`: "You follow 500 people, the most possible. Unfollow someone first." `RATE_LIMITED`: "You tried to follow many people. Wait 10 minutes and try again." They show at the button; the state is loaded again after the first.
- [ ] A change shows after the server's answer, everywhere: page, lists, feed and suggestions. Two clicks send one request.
- [ ] When a row goes, focus moves to the next row, or to the tab's panel if there is none, and a polite status says what happened ("You don't follow <name> any more.").

### Quality
- [ ] Every part has its own loading state without invented content, and "Could not load this. Try again." on failure. One failing list does not hide another.
- [ ] A 60-character name without spaces, a 300-character excerpt without spaces, 45 people and 60 feed items: nothing overflows at 375, 768 and 1440 px, tabs included. A cut name has the full one in `title`.
- [ ] Controls are at least 44 px high and work by keyboard; buttons in rows have the name in their accessible name ("Unfollow <name>"); dialogs and menus give focus back; axe is clean in every state; reduced motion is respected. `architecture.test.ts`, `style-rules.test.ts` and lint pass unchanged.
- [ ] Style guide: rows use the `soft` button for "Follow", `secondary` for the rest; section icons in accent; at most one filled primary per screen; no card in a card.

## Design
```
features/social/   Feed, FeedItem, FeedPost, PersonHeader, PersonRow, FollowLists, Suggestions, SharingSettings,
                   rules.ts (personAction, menuFor, feedText, reasonTexts, emptySuggestions), index.ts
pages/People.tsx, pages/Person.tsx, services/socialService.ts (calls and query options)
```
- Keys all start with `['social']`: `'feed'`, `'following'`, `'followers'`, `'removed'`, `'sharing'`, `'buddies'`, `['person', id]`. Every command invalidates `['social']`. The four lists with a cursor are infinite queries: pass `nextCursor` on as `before`, never read it.
- Reuse, through the `index.ts` of its feature: `NoteCard` (041), `formatMinutes` (030), the relative time and the switch row (040). From `components/ui`: tabs, confirm dialog, copy link.
- Links to people are plain router links to `/people/<userId>`. No feature imports `features/social`; only pages do, so there is no cycle.
- `on` for the fifth switch comes from `GET /api/social/buddies`; there is no other read.
- The cover is `components/ui/cover.tsx` (text, button, children after the click), because the board and posts need the same one next.
- Commit in this order: sharing, person page and links, lists, feed, suggestions.

## Decisions (Opus's call, override if wrong)
- **Suggestions are in this spec, not in 047.** They are one list and one switch on top of the same rows, actions and service.
- **One "People" entry with tabs.** Four entries would not fit the rail, and the parts are used together.
- **Switches in Settings only.** One place says who sees what; the tabs lead there.
- **No people search.** The API has none. People meet in rooms, groups and public notes, get suggested, or send their own link.
- **"Don't let them follow me" in advance,** because anyone can follow without asking and the API allows it.
- **Removing asks first, unfollowing does not.** The first has effects the person cannot see; the second is one click to repeat, unless the other stopped sharing.
- **A post has no link yet.** Its page comes with the posts screens, which then edit `FeedPost` alone.
- **"Invite to my group" is not on a suggestion.** The `@username` is shown, and 038's dialog takes it.
- **One empty text for the feed.** Telling the cases apart needs another request and could hint that someone switched off.

## Scope
- May edit: `frontend/src/features/social/**` (new), `frontend/src/pages/{People,Person}.tsx` (new), `frontend/src/pages/{Settings,Profile}.tsx` (the section; the link), `frontend/src/services/socialService.ts` (new), `frontend/src/app/**`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/components/ui/**` (`cover.tsx`, missing variants), `frontend/src/features/{notes,groups}/**` (names as links, exports), `frontend/src/features/room/**` (one menu entry), `frontend/src/features/{progress,notifications,settings}/index.ts` (exports only), `frontend/src/lib/errors.ts`, `frontend/src/types/ui.ts`, `frontend/docs/style-guide.md` (one line for the cover), `artifacts/screenshots/046/**`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, other features and pages

## Tests (written test-first by the area worker)
Worker commits `test(046)` red first; tests are read-only after that commit, except the baselines below. Fake timers, no real waiting in Vitest.

**New**
- `frontend/tests/social/rules.test.ts`: every row of the tables above; `personAction` and `menuFor` for all mixes of flags; one, two and three topics; each day part; 0 focus minutes; 1 and 3 goals; unknown kind.
- `frontend/tests/social/sharing.test.tsx` (`<App/>`): all off at first; each switch on, off, refused, double click; no position while loading or after a failure; the sentences; `/settings#sharing`.
- `frontend/tests/social/person.test.tsx`: each state; follow, unfollow, remove, in advance, allow again; every code; `counts: null` leaves no trace; **the page of someone who removed me and of someone who shares nothing is the same HTML**, given the same name.
- `frontend/tests/social/people-lists.test.tsx`: both lists and the removed people filled, empty, failing alone, 45 entries over pages; focus and status after a row goes.
- `frontend/tests/social/feed.test.tsx`: every kind; paging with a repeated `id` and an item that vanished; focus reloads; the covered post is not in the HTML before the click; `<b>` in a title stays text; empty; failed first and second page.
- `frontend/tests/social/suggestions.test.tsx`: reasons for each mix; each `reason` with and without `nextAt`; follow, refusal, dismiss, last one dismissed.
- `frontend/tests/social/links.test.tsx`: the way from a note, a group member and the room menu, with the stay going on; "Deleted user" is no link.
- `frontend/e2e/people.spec.ts`: switch on, follow, feed, remove, allow, dismiss, by keyboard at 1440 px and at 375 px; axe and overflow at 375, 768 and 1440 on tabs, person page, dialogs and the settings section, with the long data; the rail at 1440x600.

**Allowed edits to existing tests, all in `test(046)`**
- Helpers and fixtures: the social endpoints, empty and off by default. New data goes into `tests/helpers/social.ts` and `e2e/helpers/social.ts`.
- One more entry in the Sidebar and in the menu of a person in a room; names in notes and group members are links; one more section in Settings and one more link on Profile.
- `e2e/shots.spec.ts`: `people-feed`, `people-suggested`, `people-following`, `people-followers`, `person`, `settings-sharing`, each also empty and long.
- Baselines that may be regenerated in the `feat(046)` commit: `03` to `10` in `flows.spec.ts-snapshots/` and all in `ui-look.spec.ts-snapshots/`, for the Sidebar entry and the Profile link only. Attach before and after.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; open the shots and fill in the checklist; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any other change to an existing test, another baseline that differs, a type missing in `@nexus/contracts`, another text about who can see what
- Never: say or guess that I was removed, that someone switched off or that something is missing; invent people or activity; show whether someone is online; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- Should the first switch that is turned on ask "Really share?" first? Default: no; the text stands right above it and off works at once.
- Should every name in a room chat lead to the person's page too? Default: no; the people list has it, and a click in the chat should not leave the room by accident.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/social`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Shots: `cd frontend && SHOTS_DIR=../artifacts/screenshots/046 npx playwright test e2e/shots.spec.ts` (do not commit `html/`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 045, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL`, and `npm run db:seed -w backend` for topics (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/people.spec.ts`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`, screenshots in `artifacts/screenshots/046/`. Browsers A, B, C, each its own session.
1. A new user opens People -> four honest empty tabs. Save `empty-*.png`.
2. A opens B's page from the people list of a public room -> "You can't follow this person right now."; A is still in the room. B switches on "Study sessions" and "Goals reached" -> after a reload A can follow. Save `sharing.png`, `person.png`.
3. A and B in a public room: B sets and reaches a goal, a 1-minute focus timer runs (as in 030, flow 3) -> nothing in A's feed while the session runs; after both left, the session with the same minutes as B's summary, and "reached 1 goal". No room name anywhere. Save `feed.png`.
4. The same in a private room -> A's feed is unchanged.
5. B switches "Study sessions" off -> A's feed has no session of B after a focus change; on again -> the old one stays away.
6. B removes A -> A's feed has nothing of B, and B's page for A looks like the one of C, who shares nothing. B allows A again -> A is no follower until A follows.
7. A, B and C choose a common topic and switch on suggestions; C shares nothing -> A gets B only if A does not follow B, and never C; C reads the `not_sharing` text. Save `suggested.png`. A dismisses B -> gone, also after F5.
8. B switches on "Public notes and posts", pins an own message and makes it public -> in A's feed with "Report". Make a post for B over HTTP (`POST /api/posts`) -> title and text in A's feed.
9. Flows 1, 2, 3 and 7 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Shot paths at the three sizes, the checklist per screen, and the honest weak points; before and after of regenerated baselines
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
