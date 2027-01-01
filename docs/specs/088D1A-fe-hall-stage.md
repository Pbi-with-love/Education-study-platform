---
area: fe
depends_on: ["088A", "088C", "089"]
parallel_with: ["088D1B", "088D1C"]
reads: [docs/design/r3/integration.md, docs/memory/CONVENTIONS.md, frontend/docs/style-guide.md]
---

# Spec 088D1A — Hall stage: scene and overlay as one view

## Goal
Join the 088A scene and the 088C overlay into one `HallStage` driven only by props, playable in a fixture. No request, router or storage. Merges after review; nothing in the app imports it yet.

## Acceptance criteria
Design note sections 4 (joining), 5 (states), 6 (layouts) and 7 (performance) are the detail.
- [ ] `HallStage` takes exactly `HallStageProps` below and is exported from `features/hall-integration/view/`.
- [ ] One of each control: HallScene owns canvas and input, HallOverlay every visible control. The joystick works from `movementSlot`. New overlay props are optional and named as in section 4.
- [ ] The scene controller of section 4 exists on HallScene. Plates, avatar and seated people change in place, without rebuilding the renderer. The debug handle stays for tests.
- [ ] A tap on a table, its tag or a result, and `E` on the nearest table, call `onOpenRoom`. Stage keys work only while the stage has focus and ignore Ctrl, Alt and Meta. Typing never walks. Panels, blur and a hidden tab stop walking.
- [ ] Tag and chips follow section 4: hidden behind tables and pillars, kept inside the free area, no React state per frame.
- [ ] Every row of the section 4 table "What in the delivered code does not fit" is fixed, except the last two (088D1C). No sample name, invented plan item or fixed subject reaches the screen.
- [ ] States of section 5 render from props: loading, slow, empty, no match, stale (`seats: null` removes names and people at once), failed scene, lost context, offline, missing backend, no WebGL (`onUnsupported`). Search, Friends and Preview keep working when the scene fails.
- [ ] Layouts, sizes, layers and focus follow sections 3, 4 and 6. Reduced motion: fixed camera, instant cuts.
- [ ] Pausing, the idle frame rate and the slow-device steps follow section 7.

## Frozen types
Word for word from the note. Copy the shapes you need into `view/types.ts`; 088D1 removes the copy. `HallPanel`, `HallPreviewState` and `HallActionState` stay as in `hall-overlay/types.ts`. `EditorLook` is the `AvatarAppearance` of `features/hall-avatar`; every other type is from `@nexus/contracts`. Nobody changes a frozen type alone; ask the lead.
```ts
type Loaded = 'idle' | 'loading' | 'ready' | 'error' | 'missing'; // missing: older backend (404)
type HallTable = {
  roomId: string; title: string; topic: string | null; description: string | null; hostName: string;
  state: RoomState; online: number; capacity: number;
  anchorId: AnchorId | null;                               // null: no place in the hall
  seats: { seatId: SeatId; name: string | null }[] | null; // null: unknown or expired, "Updating…"
  matches: boolean;                                        // false: hidden by the filters
};
type HallFriends = { status: Loaded; list: HallFriendsResponse['friends'] };
type HallPrefs = { status: Loaded; visibility: 'public' | 'private' | null; look: AvatarAppearance }; // confirmed only when ready

// D1b. Tables come in the order of results, then the rest of firstPage.
type UseHallData = (input: {
  active: boolean; userId: string; openRoomId: string | null; friendsWanted: boolean; // not active: no request, no sync
  results: Room[]; firstPage: Room[];                      // current results; first unfiltered page
}) => {
  tables: HallTable[]; friends: HallFriends; prefs: HallPrefs; preview: HallPreviewState; retry(): void;
  saveLook(next: EditorLook): Promise<AvatarAppearance>; saveVisibility(next: 'public' | 'private'): Promise<void>;
};

// D1a. No request, no router, no storage.
type HallStageProps = {
  tables: HallTable[]; friends: HallFriends; prefs: HallPrefs; preview: HallPreviewState; entry: HallActionState;
  roomsStatus: Loaded; online: boolean; paused: boolean; reducedMotion: boolean; selfName: string;
  tableSearch: string; onTableSearch(text: string): void; onClearFilters(): void;
  openRoomId: string | null; onOpenRoom(roomId: string | null): void; onOpenRoomPage(roomId: string): void;
  startRoomId: string | null; entryNote: string | null;    // Rejoin room to start beside; Quick study line
  panel: HallPanel | null; onPanel(panel: HallPanel | null): void;
  slots: Record<'quickStudy' | 'studyPlan' | 'filters' | 'trending' | 'pager' | 'notifications' | 'rejoin', ReactNode>;
  nav: { id: string; label: string }[]; onNavigate(id: string): void; onListView(): void;
  onSit(roomId: string): void; onWatch(roomId: string): void; onOpenProfile(userId: string): void;
  onFriendsWanted(wanted: boolean): void; onVisibility(next: 'public' | 'private'): Promise<void>;
  onEditLook(): void; onRetry(): void; onReady(): void; onUnsupported(): void; // first frame; no WebGL
};
```

## Decisions (Opus's call, override if wrong)
- Panels below 1024 px dim the scene; from 1024 px they do not. This is how section 6 and the 088 text agree.
- `setTables` and `onFrame` work over the anchors in the loaded layout, not over a written list T1 to T8, because more halls are coming.
- Do not touch the avatar download order here: 088D1C lets the loader start early and 088D1 switches it on, so the two slices share no file.

## Scope
- May edit: `frontend/src/features/hall/**` except `avatarLoader.ts`; `frontend/src/features/hall-overlay/**`; `frontend/src/features/hall-integration/view/**`; `frontend/tests/unit/088D1A.test.tsx`; `frontend/tests/fixtures/088D1A/**`; `artifacts/screenshots/088D1A/`.
- Must not touch: everything else, in particular `features/hall-integration/state/**` (088D1B) and `features/hall-avatar/**` (088D1C).
- Existing Explore, r2-076, r2-077, r2-079 and 088A, 088B, 088C tests stay unedited. No mock or sample data in `src/`; fakes live in tests, fixtures and `frontend/e2e/helpers/`.
- Tables: take anchors from `AnchorId`, the layout data (`places.tables`, `places.seats`) or the response. New code never assumes 8 tables. More halls are designed separately and are not part of this spec.

## Tests
Commit `test(088D1A)` red first, then freeze. Section 9, D1a, items 1 to 6, on fixtures without network.

## Contract changes
None.

## Quality bar
- Order of authority: `frontend/docs/style-guide.md` (Study lamp) first, then the design note, then the approved preview in `docs/design/r3/preview/screens/`. The preview guides the look; exact pixels are not required.
- Follow the skills `ui-ux-pro-max:design`, `taste-skill:design-taste-frontend` and the CloudAI-X `threejs-*` skills. If you do not have them, the same rules are in the design note (sections 4 to 7) and the style guide.

## Boundaries
- Always: tests first, smallest diff that passes, `docs/memory/CONVENTIONS.md`, the import rules in `frontend/tests/unit/architecture.test.ts`.
- Ask first: new dependencies, edits outside scope, a frozen type, test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, edit or import the preview, read `.env`, use Cloud or remote databases, push or merge.

## Open questions
None.

## Commands
From the worktree root, one at a time. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088D1A.test.tsx tests/unit/088A.test.ts tests/unit/088A-review.test.tsx tests/unit/088C.test.tsx tests/unit/088C-review.test.tsx tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
npm run dev -w frontend -- --host 127.0.0.1 --port 3191 --strictPort   # run; check the port is free first
```

## Playwright
Fixture: http://127.0.0.1:3191/tests/fixtures/088D1A/. Screenshots at 1440×900, 1024×768, 768×1024, 375×812 and 320×568. Compare with `web_hall`, `web_hall_phone` and `web_preview_panel`.
1. Load, walk, Shift, turn, Recenter, tap a table -> its Preview opens once; Esc returns focus.
2. Click and type in search while loading and after a forced load failure -> it works and never walks.
3. Joystick, View and Preview by touch on the phone sizes -> one of each, targets at least 44 px, no overlap or sideways scroll.
4. Empty hall, `seats: null`, lost context, reduced motion -> the texts and behaviour of section 5.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), screenshots in `artifacts/screenshots/088D1A/` with visual findings per width, browser and server cleanup, contract needs, open issues.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
