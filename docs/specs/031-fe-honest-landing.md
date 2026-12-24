---
area: fe
depends_on: [020, 021]
parallel_with: [015, 015b, 016, 016b, 017, 018, 018b, 019, 019b, 022, 023, 024, 025, 026, 026b]
reads: [docs/memory/CONVENTIONS.md, docs/memory/PROJECT.md, frontend/docs/ui-audit.md]
---

# Spec 031: Honest landing page, no made-up content in the frontend

## Goal
Everything a visitor or user reads is true: no invented numbers, schools, features, company or profile data. The landing page says plainly what Nexus does today. The product is called Nexus wherever it is named.

## Acceptance criteria

**Landing: gone**
- [ ] The whole "12,408 / System Active / Scholars currently in Focus Flow" circle, the four stats, "4.3k Active Now", and the marquee of school names.
- [ ] Features that do not exist: whiteboards, spatial audio, voice clusters, global network, "thousands of others", and the promise that someone is always there ("there's a desk waiting for you").
- [ ] Claims about results or people: "Collective focus breeds individual success", "high-performance learners", "Redefining the Learning Archetype", "The Future of Collaborative Learning", "Static learning is a relic of the past", "learners, researchers, and creators from every corner of the globe".
- [ ] The Unsplash photo of strangers. The page loads no image from another host.
- [ ] The company "NEXUS LEARNING LTD" and "all rights reserved"; the footer keeps the logo, one true sentence and "© 2026 Nexus".
- [ ] Controls that lead nowhere: every `href="#"`, and the Language, Twitter, Share, "Learn more" and "Open Access Form" buttons. "Browse Rooms" stays only if it works (see below).

**Landing: what it says instead**
- [ ] Hero: the headline "THE NEXUS OF / SHARED MIND" stays word for word. Under it, one or two sentences: Nexus is a place to study in small groups in live rooms, with a shared timer.
- [ ] The feature cards describe only the features in this table. All of them exist at the base commit.

| May be said | Do not add |
|---|---|
| Live study rooms with chat and emoji reactions | goals, anonymous questions, session summary, private rooms, invites (not merged yet) |
| Microphone and camera if you want them | sound or video quality, screen sharing |
| A shared Pomodoro timer for the whole room | that it makes anyone study better, faster or longer |
| Phases: Problem, Discussion, Solution | how many people or rooms there are |
| Status: coding, reading or stuck | ratings, quotes, partners, prices, dates |
| A dashboard, a profile and achievements | how the numbers are measured (true only after spec 019) |

- [ ] The page works as a page: hero, features, a closing call to action, footer. No empty gap where the stats were.
- [ ] Every button does something. Logged out they call `onOpenLogin`, logged in `onStart` or `onLogout`. "Login" keeps its name; the hero's main button keeps "Login to Continue" and "Enter the Nexus".
- [ ] Decoration cannot be mistaken for data: no fake room list, no placeholder people, no "live" dot.

**Rest of the frontend**
- [ ] Profile: `SkillRadar` is removed with `buildRadarPoints` and its types. It draws an invented shape (LOGIC, CREATIVITY, SPEED, SOCIAL, FOCUS) for anyone with fewer than five topics. The Virtual Desk card moves up into its place.
- [ ] Topbar: the blue "unread" dot on the bell is removed, because there are no notifications. The button stays.
- [ ] `index.html` title and `metadata.json` name are "Nexus"; the description is one true sentence. `frontend/README.md` loses the AI Studio banner, heading and link, is titled "Nexus frontend", and keeps the run steps.
- [ ] This prints nothing: `grep -rnEi "nexus learning|oxford|stanford|\bMIT\b|zurich|tsinghua|unsplash|12,408|1,240|12k|50k|4\.3k|whiteboard|spatial audio|scholarship|LOGIC'|AI Studio" frontend/src frontend/index.html frontend/metadata.json frontend/README.md`
- [ ] The worker searches the rest of `frontend/src` once more for made-up numbers, people or claims. Finds inside `May edit` are fixed; others are listed in `worker_done` with file and line.

**Quality**
- [ ] Axe is clean and nothing overflows at 1440 and 375 px. Tab order follows the page, focus is visible, targets are at least 44 px high.
- [ ] With reduced motion nothing moves. Unused CSS (`animate-marquee`, its keyframes) is removed.

## Known, and fixed by other specs
Do not touch these here; they are rewritten there.

| Where | What is wrong | Spec |
|---|---|---|
| Explore cards | "Live Session" on every room, also empty ones | 028 |
| Room | "Group is reading" with nobody there; "vote on approaches" in the phase text | 028 |
| Room lobby | "Live rooms available right now" for rooms with nobody in them | 028 |
| Dashboard | "Generate Report" does nothing; "Smart Insights", "Live" tags, "Deep Work" and "Collaborative" labels | 030 |
| Profile, Topbar | Level, XP and reputation, which nothing measures | 030 |

## Decisions (Opus's call, override if wrong)
- **The headline stays.** It is a slogan, not a claim, and several existing tests look for it.
- **Remove the numbers, do not replace them with real ones.** A live count needs a public endpoint nobody asked for, and today it would be close to 0.
- **Only merged features are described.** This spec runs before goals, questions and private rooms. Adding them later is a line in `IDEAS.md` for Opus.
- **"Open Access Form" goes** because it opens the same login page as the button beside it.
- **No stock photo.** Real screenshots come with the later landing redesign (refactor plan, "Landing 3D: after R1").
- **`SkillRadar` goes now, not in 030.** It shows false data about a real person today.
- **Login is unchanged.** Its texts are wordy but true.

## Scope
- May edit: `frontend/src/features/landing/**`, `frontend/src/pages/Landing.tsx`, `frontend/src/features/profile/{SkillRadar.tsx,constants.ts}`, `frontend/src/pages/Profile.tsx` (the radar only), `frontend/src/components/layout/Topbar.tsx` (the dot only), `frontend/src/index.css` (unused rules only), `frontend/index.html`, `frontend/metadata.json`, `frontend/README.md`, the tests and baselines listed below. If 022b is already merged, also `features/{landing,profile}/index.ts`
- Must not touch: `frontend/src/app/**`, `frontend/src/App.tsx`, `frontend/src/features/{study-room,room,explore}/**`, `frontend/src/pages/{StudyRoom,Dashboard,Explore,Login}.tsx`, any `package.json` or lockfile, `packages/**`, `backend/**`, `docs/**`

## Tests (written test-first by the area worker)
Worker commits `test(031)` red first; tests are read-only after that commit, except the baselines below.
- `frontend/tests/app/honest-content.test.tsx`:
  - Landing, logged out and logged in: the only digits in its text are "2026"; none of the removed words; no `a[href="#"]`; no `img` from another host; every button calls exactly one of the three callbacks when clicked.
  - Profile with 0, 2 and 5 topics: no radar, no invented skill name.
  - Topbar: the bell has no child besides its icon.
  - `index.html` (read as a file): the title is "Nexus".
- `frontend/e2e/landing.spec.ts`: at 1440 and 375 px: axe, no overflow, full-page screenshots to `artifacts/screenshots/031/`; no request to `images.unsplash.com`; Tab reaches every button in page order with a visible outline; no running animation under reduced motion.
- Existing tests stay as they are.
- **Baselines that may be regenerated,** in the `feat(031)` commit: `01-landing`, `05-profile` (radar gone) in `flows.spec.ts-snapshots/`, and `edit-profile` in `ui-look.spec.ts-snapshots/` (the profile is behind the dialog). Attach before and after. All others must still pass; the dot is far below the 1% tolerance.
- Runner setup: none.

## Contract changes
- None. Do not touch `CONTRACTS.md`.

## Boundaries
- Always: design with `ui-ux-pro-max` first, as `docs/agents/fe.md` says, in the existing glass theme with the 021 components; run tests before reporting; follow `docs/memory/CONVENTIONS.md`; smallest diff that passes
- Ask first (via `orca orchestration ask`): new dependencies, edits outside scope, any change to an existing test, another baseline that differs, a feature you want to name that is not in the table
- Never: add a number, name, quote or promise that is not in this spec; edit or delete tests after the red commit; write docs/memory or docs/specs; touch lockfiles; commit secrets; push or merge

## Open questions
- The root `README.md` still says "Education Online — AI-Powered Social Learning Platform". It is outside the FE area. Default: Opus changes it.

## Commands
- Prereq: `npm install` at the repo root, then `cd frontend && npx playwright install chromium`
- Red check: `cd frontend && npx vitest run tests/app/honest-content.test.tsx`
- Test: `cd frontend && npm test && npm run typecheck && npm run build && npm run test:e2e` (first check that port 3100 is free: `lsof -nP -iTCP:3100 -sTCP:LISTEN`)
- Run FE: `cd frontend && VITE_API_BASE_URL=http://127.0.0.1:4000 npx vite --host 127.0.0.1 --port 3000 --strictPort` (check the port with `lsof` first)

## Playwright
`playwright-cli` on `http://127.0.0.1:3000`, screenshots to `artifacts/screenshots/031/`. Flows 1 and 2 need no backend. The **shipper runs flow 3 at the Integrate step** with a live backend.
1. `/` at 1440x900 and 375x812 -> scroll to the end -> no number, no school, no dead link. Save `landing-desktop.png`, `landing-mobile.png`.
2. Tab through `/` -> every button is reached; Enter on each -> `/login`.
3. Register a new user -> `/profile` -> no radar, honest empty states. Back to `/` -> "Enter the Nexus" -> Explore. Save `profile-new-user.png`.

## Evidence required in worker_done (one consolidated report)
- Files changed + commit sha
- Per-subtask evidence (each implementer, tester)
- Test-commit SHA; test output re-run by the worker lead (command + pass/fail counts)
- Output of the `grep` criterion; the final landing text in full, with the table row behind each claim
- The list of finds outside scope
- Before and after of the three baselines, screenshot paths
- Open issues / assumptions

## Failure semantics
Non-zero test exit or a test changed after the red commit (other than the three baselines) = Task failed (not a deliverable).
