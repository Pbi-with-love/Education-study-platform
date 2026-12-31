---
area: fe
depends_on: ["089", "090"]
parallel_with: ["088D1A", "088D1C"]
reads: [docs/design/r3/integration.md, docs/memory/CONVENTIONS.md, frontend/docs/style-guide.md, docs/memory/CONTRACTS.md]
---

# Spec 088D1B — Hall data: seating, Friends, preferences and sync

## Goal
One hook, `useHallData`, that turns the hall endpoints and `hall:sync` into the data the stage shows, and drops protected data the moment it is no longer certain. No JSX. Merges after review.

## Acceptance criteria
Shapes, errors and freshness rules: `docs/memory/CONTRACTS.md`, "R3 step 3 · seated hall, appearance and Friends". Mapping and states: design note sections 4 (data mapping), 5 and 8.
- [ ] `useHallData` has exactly the frozen type below and is exported from `features/hall-integration/state/`. While `active` is false there is no request and no sync.
- [ ] `services/hallService.ts` calls the real paths and parses every answer with the 089 schemas from `@nexus/contracts`.
- [ ] The seating request holds the ids of the first unfiltered page, the current results and the open Preview, deduplicated, at most 24. `tables` keeps the order of `results`, then the rest of `firstPage`; `matches` is false for a room the filters hide.
- [ ] Listeners are registered before `hall:sync` is sent. The live connection gains one method that sends `hall:sync` with an acknowledgement; its existing behaviour stays.
- [ ] An expired stamp (30 s), a dropped socket, a new epoch or `hall:invalidate` clears names, seats and friend tables at once and reads again. A late or older answer never brings anything back.
- [ ] Friends load only when `friendsWanted`. Friend search text never reaches this hook or a request.
- [ ] Preferences: an unset visibility stays `null`, never assumed. Both 11/12 save orders of the contract end with both saves applied. A failed or conflicting save reads the preferences again and rejects; the next save uses the new revision.
- [ ] A 404 gives `missing`, with tables without places. Other failures give `error`, and `retry()` works.

## Frozen types
Word for word from the note. Keep them in `state/types.ts`; `HallStageProps` is shown for context and belongs to 088D1A. `HallPanel`, `HallPreviewState` and `HallActionState` stay as in `hall-overlay/types.ts`. `EditorLook` is the `AvatarAppearance` of `features/hall-avatar`; every other type is from `@nexus/contracts`. Nobody changes a frozen type alone; ask the lead.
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
- The seating and Friends endpoints do not exist yet (092). The real calls are written now and tests fake HTTP and the socket, so no production line changes later.
- `mock-hall-api.ts` is a typed helper for 088D1's browser tests; this spec only makes it compile and return answers the 089 schemas accept.

## Scope
- May edit: `frontend/src/services/hallService.ts`; `frontend/src/features/live/**`; `frontend/src/features/hall-integration/state/**`; `frontend/e2e/helpers/mock-hall-api.ts`; `frontend/e2e/helpers/fake-socket-io.ts` (additions only, many browser tests use it); `frontend/tests/unit/088D1B.test.tsx`.
- Must not touch: everything else, in particular `features/hall/**`, `features/hall-overlay/**` and `features/hall-avatar/**`.
- Existing Explore, r2-076, r2-077, r2-079 and 088A, 088B, 088C tests stay unedited. No mock or sample data in `src/`; fakes live in tests, fixtures and `frontend/e2e/helpers/`.
- Tables: take anchors from `AnchorId`, the layout data (`places.tables`, `places.seats`) or the response. New code never assumes 8 tables. More halls are designed separately and are not part of this spec.

## Tests
Commit `test(088D1B)` red first, then freeze. Section 9, D1b, items 1 to 4, with fake HTTP, socket and clock.

## Contract changes
None. Uses hall-seating, friends, hall-preferences, hall-visibility, hall-appearance, room preview, `hall:sync` and `hall:invalidate`. Known need for 092, already with the lead: a read of the rooms that hold a place. Until then a table whose room is not requested stays blank; do not work around it.

## Boundaries
- Always: tests first, smallest diff that passes, `docs/memory/CONVENTIONS.md`, the import rules in `frontend/tests/unit/architecture.test.ts`.
- Ask first: new dependencies, edits outside scope, a frozen type, test or contract that looks wrong.
- Never: edit tests after the red commit, write `docs/memory` or `docs/specs`, edit or import the preview, read `.env`, use Cloud or remote databases, push or merge.

## Open questions
None.

## Commands
From the worktree root, one at a time. Only this spec's tests, the tests of files you changed, typecheck and lint; no whole suite.
```sh
HEAVY_ALONE=1 bash scripts/heavy.sh npm test -w frontend -- tests/unit/088D1B.test.tsx tests/unit/live-connection.test.ts tests/app/live-provider.test.tsx tests/app/notices.test.tsx tests/unit/architecture.test.ts --maxWorkers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- e2e/live.spec.ts e2e/notifications.spec.ts --workers=1
HEAVY_ALONE=1 bash scripts/heavy.sh npm run typecheck -w frontend
HEAVY_ALONE=1 bash scripts/heavy.sh npm run lint -w frontend
```
No UI, so no dev server or screenshots. The two browser specs cover the changed socket helper.

## Evidence required in worker_done
Base, test and feat SHAs, files changed, commands with counts, frozen-test diff (empty), browser and server cleanup, contract needs, open issues.

## Failure semantics
A failing check, a test changed after the red commit or missing evidence = Task failed.
