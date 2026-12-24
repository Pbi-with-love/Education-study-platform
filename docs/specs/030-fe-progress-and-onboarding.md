---
area: fe
depends_on: [029, 031, 019b, 026b]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, docs/memory/CONTRACTS.md, docs/memory/ARCHITECTURE.md, frontend/docs/style-guide.md]
---

# Spec 030: Measured progress, onboarding and settings (frontend)

## Goal
Dashboard and profile show only what was measured, and say so honestly when there is nothing (FR-23, FR-24). New users can say what they study, or skip it (FR-02). Users can download their data and delete their account (NFR-11).

## Acceptance criteria

### Rule for every number
- [ ] A number is shown only from a loaded answer. While loading there is a placeholder without digits; after a failure with no data there is "Could not load this. Try again." with a button, for that card only. A 0 always means a measured 0.
- [ ] Minutes read "0 min", "45 min", "1 h", "2 h 5 min", from one function. This also ends today's "Deep Work 0.0h" beside a full bar: the text rounded to hours while the bar used minutes.
- [ ] Counted words are right at 1, from one function: "1 session", "2 sessions"; the same for rooms, messages, achievements and days. No "1 sessions" anywhere on Dashboard, Profile and Explore.

### Dashboard
- [ ] Bar chart of the last 7 days: exactly the 7 entries of `weeklyMinutes`, in their order, labelled by weekday, the last one "Today". The day comes from the date text, not from the browser's time zone. A day with 0 minutes has no bar. Each bar has its value as text, and the same data can be read by a screen reader.
- [ ] Beside it, all-time: "Study time" (`totalMinutes`) and "Focus time" (`focusMinutes`), with the line "Focus time is the time you were in a room while a focus timer ran."
- [ ] Cards: day streak ("A day counts when you complete a focus timer."), rooms joined, messages sent, achievements.
- [ ] Topics: name, category, sessions and minutes per topic, in the order received. The bar length is the share of the largest topic. No percentage, and `proficiencyScore` and `confidenceScore` are not read anywhere in `frontend/src`.
- [ ] With no study time at all, one card replaces chart and cards: "Nothing measured yet. Your study time appears here after your first session." with "Find a room".
- [ ] Gone: the "Recap" card, "Deep Work", "Collaborative", "days active". ("Generate Report", "Smart Insights" and the "Live" tags left the code with 031.)
- [ ] These stay, because many tests find the pages by them: "Weekly Wrap", also with nothing measured, the section "Study Velocity" with its cards, "Edit Neural Profile", "Virtual Desk", "Welcome back, <name>", and the Topbar titles.

### Profile
- [ ] Gone, on Profile and in the Topbar: level, XP, reputation and the XP bar. Nothing measures them. The Topbar shows name and `@username`.
- [ ] The card shows picture, name, headline, bio, streak, study time and number of achievements.
- [ ] Topics as on the dashboard, from the same component.
- [ ] Achievements: name, description as visible text, rarity and the date earned. Empty: "No achievements yet. You earn the first one by joining a room."
- [ ] Activity: `session_studied` with study and focus minutes from `metadata` and 027's "View summary"; `achievement_earned` with its name; an unknown type shows its `summary`. Empty: "No activity yet."
- [ ] Virtual Desk stays as it is: it follows from the number of achievements.
- [ ] Alerts of Dashboard and Profile, saving the profile included, use `errorText` (029).
- [ ] Links to "Settings" and "Edit" are reachable at 375 px.

### Onboarding
- [ ] Route `/onboarding`, guarded. Topics from `GET /api/topics` as toggle buttons, 1 to 5 ("3 of 5 chosen"; at 5 the others are disabled with that reason), level (one of three), and an optional goal (300 characters). "Save" and "Skip for now".
- [ ] After **registering**, the user comes here first and then goes to the page they wanted. If they wanted a room (`/rooms/...`), they go straight to the room.
- [ ] Everybody else with `done: false` is never redirected. Explore shows them a card, "Tell us what you study and we put matching rooms first.", with "Choose topics" and "Skip". It disappears after either.
- [ ] Skip sends `{ skip: true, timeZone }`. If that fails, the user still goes on, and the card shows the next time.
- [ ] No topics on the server: "There are no topics yet." and only "Skip for now". A refusal keeps the choices and shows the reason.
- [ ] The answers can be changed later in Settings, with the same form and without Skip.

### Explore
- [ ] Rooms are requested with `sort=for_you`. If I have chosen topics, a "Sort" choice shows "For you" and "Most people"; the second puts `sort=popular` in the URL. Without topics there is no such choice.

### Time zone
- [ ] Login, register, every refresh and onboarding send `timeZone` from `Intl.DateTimeFormat().resolvedOptions().timeZone`, and leave it out if it is missing. One function reads it. Settings shows the stored one: "Your days are counted in Europe/Berlin." and, if none is stored, "Your days are counted in UTC."

### Settings
- [ ] Route `/settings`, guarded, opened by the Sidebar's Settings button (which does nothing today) and from Profile on mobile. Sections: Study preferences, Time zone, Your data, Delete account.
- [ ] **Your data:** "Download my data" saves `nexus-data.json` with the answer of `GET /api/users/me/export`. Busy while it runs; a failure shows its reason. The content is not shown, cached or logged.
- [ ] **Delete account:** a dialog lists the results in plain words: "Your profile, study history, goals, achievements and settings are erased. Your messages and questions stay, without your name. Rooms you host go to a moderator or someone in the room, or close. This cannot be undone." It suggests downloading the data first.
- [ ] It asks for the password; "Delete my account" is red and disabled while the field is empty or the request runs. `WRONG_PASSWORD`: at the field, "The password is not correct.", nothing else changes. `RATE_LIMITED`: "Too many tries. Wait 15 minutes and try again." `LAST_ADMIN` (055): "You are the only admin. Make someone else an admin first."; nothing is deleted and the stay goes on.
- [ ] After success: camera and mic off, room left without any "could not reconnect" text, query cache and this app's keys in browser storage cleared, Landing with "Your account was deleted." Browser Back shows nothing of the account.

### Unexpected errors
- [ ] `lib/http.ts` keeps the header `X-Request-Id` on its error as `requestId`. For `INTERNAL`, `errorText` adds "Error code: <id>". Other codes do not show it.

### Quality
- [ ] At 375 px nothing overflows; controls are at least 44 px high and work by keyboard; axe is clean on every state (loading, empty, filled, failed); bars do not animate under reduced motion.
- [ ] `architecture.test.ts` and lint pass unchanged.

## Design
```
features/progress/        StudyChart, TopicMinutes, StatCard, progress.ts (weekChart, formatMinutes, topicBars), index.ts
features/onboarding/      OnboardingForm, OnboardingCard, state.ts (canSave, afterRegister(target)), index.ts
features/settings/        DataSection, DeleteAccountDialog, index.ts
pages/Onboarding.tsx, pages/Settings.tsx
services/accountService.ts (onboarding, export, delete), lib/timeZone.ts
```
- `Dashboard` and `Profile` become thin pages again. `features/progress` is used by both.
- Keys: `['me','onboarding']`, invalidated with `['me']`. Saving onboarding also invalidates `['rooms']`.
- Export goes through `http()` and a `Blob` with a temporary link, so an expired token is refreshed as usual.
- For deletion, tell `RoomProvider` first that the account is going, so a socket closed by the server ends the stay in silence; take that back if the request is refused. The stay itself goes on until the answer is ok.
- `ScreenId` in `types/ui.ts` gets `settings` and `onboarding`; `getScreenFromPath`, `getPageTitle` and the frame rule in `app/layout.tsx` follow.
- `architecture.test.ts` rule h: `.tsx` files in `features/` import no service and no React Query; pages or hooks in `.ts` files pass data in. Rule d: `Sidebar` gets a callback like its other buttons.
- `refreshSession()` (022) is the only place that needs the time zone for refreshes. It then has a JSON body.
- Commit in this order: numbers and dashboard, profile, time zone, onboarding, settings.

## Decisions (Opus's call, override if wrong)
- **Level, XP and reputation go.** The columns exist but no code ever writes them, and the bar's formula was made up in the frontend.
- **Topics show minutes, not skill.** Time is what we measure.
- **The recap text goes, not better words.** It praised people for data it did not have. The session summary (027) is the real recap.
- **No range picker.** The API can do 90 days, but nobody asked for more than a week.
- **Onboarding interrupts only a new registration, and never a room link.** A friend who was invited should reach the room.
- **A page for settings, not a dialog:** it has a URL and room for more, and works better on a phone.
- **Password only, no "type DELETE".** The server asks for the password; one hurdle is enough beside the plain text.
- **031 is a dependency** because both change `Profile.tsx` and the Topbar.

## Scope
- May edit: `frontend/src/features/{progress,onboarding,settings}/**` (new), `frontend/src/features/{profile,explore}/**`, `frontend/src/features/room/state/RoomProvider.tsx` and `roomConnection.ts` (silent end only), `frontend/src/features/room/index.ts`, `frontend/src/pages/{Dashboard,Profile,Explore,Onboarding,Settings}.tsx`, `frontend/src/app/**`, `frontend/src/components/layout/{Sidebar,Topbar}.tsx`, `frontend/src/components/ui/**` (missing variants only), `frontend/src/lib/{http,errors,timeZone}.ts`, `frontend/src/services/{authService,userService,roomService,topicService,accountService,queries}.ts`, `frontend/src/types/ui.ts`, the tests and baselines below
- Must not touch: any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`, Landing, the rest of `features/room`

## Tests (written test-first by the area worker)
Worker commits `test(030)` red first; tests are read-only after that commit, except the baselines below.

**New**
- `frontend/tests/unit/progress.test.ts`: `weekChart` over a month's end, in `America/Los_Angeles` and `Pacific/Auckland`, all zeros, one day; `formatMinutes` at 0, 1, 59, 60, 125; `topicBars` with 0 and with one topic.
- `frontend/tests/app/dashboard.test.tsx`, `profile.test.tsx`: filled, new user, still loading (no digit on the page), each query failing alone and its "Try again"; removed words; every feed type.
- `frontend/tests/app/onboarding.test.tsx` (`<App/>`): register then onboarding then the wanted page; register from a room link; login with `done: false` stays put and sees the card; save, skip, failed skip, refusal, no topics, the sixth topic; edit in Settings; `sort` with and without topics.
- `frontend/tests/app/time-zone.test.ts`: in the body of login, register, restore, refresh after a 401 and on reconnect; left out when missing.
- `frontend/tests/app/settings.test.tsx`: download (name, content, failure); delete with a wrong password, over the limit, as the only admin (`LAST_ADMIN`, in a room: the stay goes on), and with success while in a room and the socket closing before the answer; storage and cache afterwards; Back.
- `frontend/tests/unit/errors.test.ts` gets rows for `WRONG_PASSWORD` and `LAST_ADMIN` and one for the request id.
- `frontend/e2e/progress-onboarding.spec.ts`: register, onboarding, Explore, Dashboard empty and filled, Profile, Settings, delete dialog, by keyboard at 1440 px and at 375 px; axe and overflow on each; reduced motion.

**Allowed edits to existing tests, all in `test(030)`**
- Helpers and fixtures: 7 days in `fixtureUserMetrics`, minutes per topic, `earned_at`, both feed types, onboarding (`done: true` by default, so existing flows see no card).
- Requests to login, register and refresh now have `timeZone` in the body. The assertions in `tests/characterization/services.test.ts` are `toMatchObject` and should pass as they are.
- Every `<App/>` test and e2e mock gets `GET /api/users/onboarding`. `tests/helpers/fetch-stub.ts` matches the path with its query and throws on an unknown one, so stubs of `GET /api/rooms` need the query with `sort=for_you`; the same for `page.route(".../api/rooms")` in `e2e/redesign.spec.ts` and `e2e/shots.spec.ts`.
- `velocity-bars.spec.ts`: days in received order, "Today" last, no bar at 0; `dashboard-metrics.test.tsx`: `buildWeeklyChart` becomes `weekChart` with the same time zone case.
- Texts and elements this spec removes or renames: level, XP, skill percentages, room list requests with `sort`. Known places:
  - "6.0" in `tests/characterization/pages.test.tsx`, `tests/app/loading-and-trailing-slash.test.tsx` and `tests/app/queries.test.tsx` (there also the later totals, such as "9.0"): now the text of `formatMinutes`. "keeps showing the loading spinner until all initial queries settle" for Dashboard and Profile: the page may show at once, but no digit before the answer.
  - `tests/app/refetch-after-failed-load.test.tsx`: "Failed to load dashboard data." and "Failed to load profile data." become the text of the failed card; that the page and the open form stay is kept.
  - `tests/ui/review-round-1.test.tsx`, first test (level, XP and reputation on `ProfileCard`), and `tests/ui/leftovers-031b.test.tsx`, "Leftover 1" (reputation in the Recap): replaced by "is not shown".
  - `tests/app/honest-content.test.tsx`: only the topic fixtures. `e2e/redesign.spec.ts` and `e2e/shots.spec.ts`: only fixtures and routes; layout checks (cards of a row aligned, first section at most 208 px from the top, one primary button) stay.
- Baselines that may be regenerated in the `feat(030)` commit: `03` to `10` in `flows.spec.ts-snapshots/` (the Topbar changes on all of them) and all in `ui-look.spec.ts-snapshots/`. Attach before and after, and check that the room pages differ only in the Topbar.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.
- **Contract needs:** none.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, following `frontend/docs/style-guide.md` with the 021 components; branch on `code`; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies (a chart library too), edits outside scope, any other change to an existing test, another baseline that differs, a type from 019b, 026 or 026b missing in `@nexus/contracts`
- Never: show an estimate, a sample or a number that was not received; log or store the export or the password; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- A profile field still cannot be emptied (`PUT /api/users/profile` keeps the old value for an empty one). Default: leave it; it needs a backend change.
- The landing page does not name goals, questions or private rooms yet (031 ran before them). Default: a line in `IDEAS.md`, written by Opus.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/app tests/unit`
- Test, from the repo root: `npm run lint -w frontend && npm test -w frontend && npm run typecheck -w frontend && npm run build -w frontend && npm run test:e2e -w frontend` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Leftovers, prints nothing: `grep -rnE "proficiencyScore|confidenceScore|reputationScore|xpFor|Smart Insights|Generate Report|Deep Work" frontend/src`
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort`
- Run BE (local test stores, never `backend/.env`): the `Run` command of spec 026b, after its `createdb` and `npm run db:migrate -w backend` with the same `DATABASE_URL`, and `npm run db:seed -w backend` for topics (check port 4000 with `lsof` first)

## Playwright
The worker's proof is `e2e/progress-onboarding.spec.ts`, screenshots in `artifacts/screenshots/030/`. With the live backend, the **shipper runs these at the Integrate step** with `playwright-cli` on `http://127.0.0.1:3000`.
1. Register A -> onboarding; choose two topics, a level, no goal -> Explore, rooms of these topics first; "Most people" changes the order and the URL. Save `onboarding.png`, `for-you.png`.
2. A's Dashboard and Profile -> only honest empty states, no invented number. Save `dashboard-empty.png`, `profile-empty.png`.
3. A creates a room, runs a 1-minute focus timer to its end (the menu has no such preset: send `pomodoro:start` with `durationMinutes: 1` from a small `socket.io-client` script that has joined the room as A) and leaves -> about 1 s later the Dashboard shows the same minutes as the summary and a streak of 1, and the feed row opens that summary. Save `dashboard-real.png`.
4. Compare the Dashboard with the answers of `GET /api/users/metrics` and `/skill-tree` -> equal.
5. Register B from a link to A's room -> straight to the preview, no onboarding. Then Explore -> the card; Skip -> gone, also after F5.
6. In a browser with time zone `Asia/Ho_Chi_Minh`, log in -> Settings shows it, and "Today" is the day there. Save `settings.png`.
7. A downloads the data -> `nexus-data.json` with A's room and session, nothing of B.
8. A is in a room with B and deletes the account from Settings: first a wrong password -> refused, still logged in; then the right one -> Landing with the message. B sees A leave, and A's messages as "Deleted user". Login as A fails. Save `deleted.png`.
9. Flows 1, 2 and 6 at 375x812. Save `mobile-*.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts), lint included
- The diff of existing test files, showing only the allowed edits
- Output of the leftovers command; before and after of regenerated baselines, screenshot paths
- Contract needs, open issues, assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the listed baselines) = Task failed (not a deliverable).
