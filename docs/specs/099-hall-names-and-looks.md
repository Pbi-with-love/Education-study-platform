---
area: be+fe
depends_on: [096]
parallel_with: [100]
reads: [only the "Read list" below]
---

# Spec 099: names and looks in the hall

## Goal
The room's type alone decides who is named in the hall, so the personal Public/Private choice goes away. Every named person in the walking view wears their own saved avatar. Decided by the user on 2027-01-01.

**Token rule: read only the files and lines in the Read list. Line numbers are from 3603fe94; if they moved, search for the symbol. One worker, one branch, backend first. Keep the diff small (ponytail).**

## Acceptance criteria
Server
- [ ] `hall-seating` names every ready, unsuspended seated person at a public, active, non-group room with preview open. This holds without a `hall_preferences` row and with a stored `private`. `friends` shows the table of a mutual friend under the same rule.
- [ ] Each seat is `{seatId, displayName, look}`. `look` is an `AvatarLook`, and is null exactly when `displayName` is null; the contract schema enforces this. Never saved or unreadable: the default look. No user ID is added.
- [ ] Privacy, each with a test: a viewer banned from the room gets no table, and no friend location there; a silent watcher is never a seat, name or look; private and group rooms are omitted in both reads; someone I follow who does not follow back is not in `friends`, and the other way round; preview locked gives `seats: []`; a suspended seated person gives null name and null look; pending and dropped seats are absent.
- [ ] `PUT /api/users/hall-visibility` is gone (404). `GET hall-preferences`, `PUT hall-appearance` and the account export's `hallPreferences` have no `visibility`.
- [ ] Saving a changed look sends `hall:invalidate` `tables` to all `tables` subscribers if that person is named in the hall now. No `tables` signal for a no-op save, a rolled-back save, or a person who is only watching, in a private or group room, at a table with preview locked, or suspended. No `friends` signal for a look. `room:seating` and the owner's `preferences` signal work as before.
Client
- [ ] No Public/Private choice in the table panel or Friends, and no request to `hall-visibility`. "Sit down" goes straight to `onEnter`. The row "Table visibility" stays: it is the room's type.
- [ ] Before Sit down at a public non-group table: "Signed-in learners can see your name and avatar here in the hall, and friends who follow you back can find your table." The existing sentence "Everyone in the room, including silent watchers, can see your name when you sit. Mic and camera start off." stays for every table.
- [ ] Near avatars, crowd figures and crowd shadows use the seat's look; a null look uses `DEFAULT_LOCAL_AVATAR`. A new look on the same chair replaces the old one after the refetch, with no reload.
- [ ] Turning the camera reuses avatars. Moving someone out of view and back with the same look creates and disposes nothing. Live plus spare avatars never exceed the draw limit, and teardown disposes them all.
- [ ] `renderer.info`, shadow pass included, 100 people in mixed outfits (all 12 hairs, all 8 sets, all accessories), packs loaded, at the 096 views: laptop at most 200,000 triangles and 100 calls, phone 100,000 and 60. If over, lower the `withCrowd` hall limits in `rankSeatedDraws`.
- [ ] `SeatOverflow` reads "1 more person", "2 more people". `pickDrawnSeats` and `nearestTableAnchor` are gone.

## Design
1. **Contract** `hall.ts`: delete `visibilityValue`, `hallVisibility*` and their types; drop `visibility` from `hallPreferencesSchema`; add `look: avatarLookSchema.nullable()` to `hallSeatSchema` with one refine.
2. **Names**: `publicNames` drops the `hall_preferences` join and keeps `NOT suspended`. The room rule stays in `openToViewer`; do not touch it.
3. **Looks**: `shown()` calls `identity.seatedLooks([...names.keys()], tx)` in the same transaction, for named people only. One extra query, whatever the number of seats.
4. **Preferences**: only appearance is left. `PreferenceChange` loses `field`; `committed` loses `field` and `shown`; the stored revision is `appearanceRevision`. `saveHallPreferences` writes only the look columns. `visibility` and `visibility_revision` are neither read nor written.
5. **Signal**: in `hallChanges`, `visibility` becomes `look(userId)`: if `publicNames` has the person and one of their `seatedRooms` is public with `preview` true, call `invalidateTables`. `container.committed` calls it, which is already after the commit.
6. **Client data**: seats become `{seatId, name, look: AvatarAppearance | null}`; `HallSeatedPerson` gets `look: HallAvatarAppearance | null`; `HallStage` converts with the existing `toHallAvatar`. In `HallEntryControls`, `visibility`, `choice`, `onChoice` and `savingFailed` become one `namedInHall: boolean` (`publicTable` in `HallView`).
7. **Scene**: `occupied` also holds `appearance` and `lookKey` (`JSON.stringify`). `lookKey` joins the change test in `rebuildSeated`, `crowdKey` and the reuse test in `syncDrawnAvatars`. An avatar no longer wanted goes, hidden, into a spare list by `lookKey`; take a match from there first, and dispose a spare only to stay under the limit. `avatarLoader` and `crowdLoader` need no change.

**Spec 100 (sit-down animation) is built at the same time** and edits `HallView.enter`, `HallStage` and `sceneRuntime`. There, change only the lines this spec needs: no moves, renames or reformatting.

## Decisions (Opus's call, override if wrong)
- The two visibility columns are ignored, not dropped: no migration, nothing destroyed. Dropping them is a later spec.
- The repo has no user-to-user block (no table, no code), so there is nothing to keep or test. The nameless case that exists is a suspended account. If blocks come, they null `displayName`, and `look` follows by the schema.
- `look` is null instead of a default, so a client cannot mistake a hidden person for one who wears the default.
- Server and client ship together; an open old tab needs a reload.
- A crowd figure shows skin, hair and the base colours, not a set or accessories, as in 096.

## Read list (nothing else)
- `docs/memory/CONTRACTS.md`: `GET /api/rooms/hall-seating`, `GET /api/social/friends`, `GET /api/users/hall-preferences`, `PUT /api/users/hall-appearance`
- `packages/contracts/src/hall.ts` 65-85, 119-136
- `backend/src/modules/identity/`: `policies/hallPreferences.ts`, `services/hallPreferences.ts`, `repositories/hallPreferences.ts`, `routes/hallPreferences.http.ts` (all short); `repositories/repository.ts` 93-99; `index.ts` 36-52, 64-67; `services/account.ts` 28-34
- `backend/src/modules/rooms/services/hall.ts`, `services/view.ts` 45; `backend/src/main/hallChanges.ts`, `container.ts` 36-42, 77-86
- `frontend/src/services/hallService.ts` 1-75
- `frontend/src/features/hall-integration/`: `HallView.tsx` 64-136, 173-227; `state/types.ts` 14-31; `state/hallDataRules.ts` 12-20, 68-84; `state/useHallData.ts` 25-36, 84-88, 144-150, 215-245, 400-404, 461-523; `view/types.ts` 40-55; `view/HallStage.tsx` 36-45, 85-145, 259-281, 595-615, 765-775, 820-826
- `frontend/src/features/hall-overlay/`: `HallPanels.tsx` 30-75, 323-358, 596-630, 703-710, 797-827; `types.ts` 145-215; `index.ts` 40-45; `HallOverlay.tsx` 85-118, 1125-1153
- `frontend/src/features/hall/`: `sceneRuntime.ts` 62-66, 144-148, 276-286, 484-488, 735-748, 805-883; `drawnSeats.ts`; `types.ts` 141-144; `SeatOverflow.tsx`; `avatarLoader.ts` 40-54, 332-384; `crowdLoader.ts` 11-15, 81-99
- The tests named below, only the cases that fail or use removed names.

## Scope
- May edit: the source files above except `avatarLoader.ts`, `crowdLoader.ts` and `docs/`; the tests and fixtures below.
- Must not touch: `backend/migrations/`, `rooms/repositories/hall.ts`, entry and Watch code, room roster, `hall/table/`, `docs/memory/`, `docs/specs/`.

## Tests (commit `test(099)` red first)
- New: `backend/tests/integration/099.test.ts` (server criteria), `frontend/tests/unit/099.test.tsx` (panel text, no choice, looks to `setSeated`, reuse of avatars, singular).
- Must change, because they assert the removed rule: `packages/contracts/tests/hall-089.test.ts` 81-98, 240-248; `backend/tests/integration/090.test.ts` (visibility cases become appearance cases), `090-put-outage.test.ts`, `092.test.ts` (helper 22; cases 131, 343, 370, 443, 476, 623), `092-review.test.ts` (10, 50).
- `frontend/tests/unit/`: `088C.test.tsx`, `088D1A.test.tsx`, `088D1A-review.test.tsx` (118-138 go), `088D1B.test.tsx` (185-216, 277, 376, 442, 503, 561), `088D1B-recovery.test.tsx`, `088D1-review.test.tsx` (13-23 go). `frontend/tests/room/`: `088D1.test.tsx` (135, 395-428), `088D2-review.test.tsx` (radio cases go), `088D3.test.tsx` 271.
- Helpers: `frontend/e2e/helpers/mock-hall-api.ts`, `e2e/088D2.spec.ts`, `e2e/096.spec.ts` 28, `tests/fixtures/088C/HallOverlayHarness.tsx`, `tests/fixtures/088D1A/` (mixed outfits), `tests/fixtures/088D1/live-check.mjs`.
- Delete or rewrite only cases about the removed choice; keep every other assertion.

## Contract changes
`hall-seating`, `friends`, `hall-preferences`, `hall-appearance`, `hall:invalidate` changed; `PUT hall-visibility` removed. Already in `CONTRACTS.md`.

## Boundaries
- Always: tests first; `CONVENTIONS.md` Shared (bind `127.0.0.1`). Ask first: a new dependency, a schema change, a file outside the scope. Never: push, merge, write docs.

## Open questions
- The 2D room page can also seat someone at a public table and does not show the hall sentence. Default: unchanged here; a small follow-up if the user wants it.

## Commands
- Backend: `bash scripts/heavy.sh npm test -w backend -- 099 090 092 093`; contracts: `npm test -w packages/contracts -- hall-089`
- Frontend: `bash scripts/heavy.sh npm test -w frontend -- 099 096 088`; e2e: `HEAVY_ALONE=1 bash scripts/heavy.sh npm run test:e2e -w frontend -- 088D2 096`
- Once at the end: `npm run typecheck`, `npm run lint -w backend`, `npm run lint -w frontend`. No full suites.
- Pictures at 1440x900 and 375x812 in `artifacts/screenshots/099/`: hall with mixed looks, public table panel, Friends.
- `worker_done`: both commit shas, pass/fail counts, the measured triangles and calls, the pictures, open issues. A failing test or a test changed after the red commit means not done.
