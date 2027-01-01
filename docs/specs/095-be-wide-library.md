---
area: be
depends_on: ["092"]
parallel_with: []
reads: [docs/memory/CONVENTIONS.md, "docs/memory/CONTRACTS.md (GET /api/rooms; R3 step 3: seated hall, hall-rooms, hall-seating)"]
---

# Spec 095: Wider library, 10 tables of 10 (backend)

## Goal
The library gets ten tables `L1`-`L10` as map version 2, and no room loses its table in the move. The Explore list stops showing public rooms the viewer is banned from.

## Acceptance criteria
- [ ] `anchorIdSchema` is `L1`…`L10` in that order; `hallSeatingResponseSchema.mapVersion` is `2`. `T1`-`T8`, `L0`, `L11`, `L01` and version 1 are rejected.
- [ ] `halls` in `rooms/policies/halls.ts` has `hall: 'library', mapVersion: 2, anchors: anchorIdSchema.options`. The rule in `placeRooms` is unchanged.
- [ ] `0035_wide_library.sql` Up: rows `library`, version 1 become version 2, `T<n>` to `L<n>`. Nothing else changes.
- [ ] Down: rows at `L9` and `L10` go, the other `library` version 2 rows return to version 1 and `T<n>`.
- [ ] After Up, one placement run gives `L9` and `L10` to the first two waiting rooms; the eight placed rooms stay. With ten tables taken by active rooms, an 11th room waits with `anchorId: null`.
- [ ] `GET /api/rooms` leaves out of `publicRooms` every room where the viewer's `member_status` is `banned`. Pages stay full (12), no room is skipped or repeated, `hasMore` counts only rooms the viewer may see. All filters and sorts keep working. A removed (not banned) member still sees the room.

## Decisions (Opus's call, override if wrong)
- The migration only renames; the existing placement job fills `L9` and `L10` within about 10 s. One rule decides who gets a table, not a second copy in SQL.
- 0034 has no CHECK on the anchor and no limit of 8, only `UNIQUE (hall, map_version, anchor)`, so 0035 changes no constraint.
- Migrate with the old server stopped. `placeRooms` removes rows whose version is not configured, so an old server on new rows (or a new server on old rows) would hand tables out again.
- The ban filter goes in the `WHERE` of `publicRooms`, before `LIMIT`/`OFFSET`, with the same `NOT EXISTS` as `notBanned` in `repositories/hall.ts`. Filtering after the query would break paging.
- Seats: no database or admission change. `s01`-`s20` and "lowest free seat" stay; only the meaning of the index changes (see the contract).

## Scope
- May edit: `packages/contracts/src/hall.ts`, `packages/contracts/tests/hall-089.test.ts`, `backend/migrations/0035_wide_library.sql`, `backend/src/modules/rooms/{policies/halls,repositories/rooms,services/service}.ts`, `backend/tests/` (files below).
- Must not touch: `frontend/`, migrations up to 0034, `docs/`, seat allocation.

## Tests (test-first, `test(095)` red, then `feat(095)`)
New `backend/tests/integration/095.test.ts`:
- Migration on an own database (pattern: last migration test in `092.test.ts`): migrate to 34, 8 placed rooms and 3 waiting, Up, compare room by room; placement fills ten and leaves one waiting; Down restores the first eight on `T1`-`T8`.
- Eleven rooms through the API: ten tables in order, the 11th null. Seven-day rule: an idle room yields to the 11th only when that one is active; a live hold keeps its table.
- Ban filter: more than 12 rooms with banned ones on page 1 and 2; pages, `hasMore`, a filter and `sort=for_you`; another viewer still sees them all.

Existing tests that must change, only in these assumptions:
- `packages/contracts/tests/hall-089.test.ts`: version 1, `T8` valid, `T9` invalid.
- `backend/tests/unit/092-halls.test.ts`: the test of the `halls` constant. Its other cases pass their own tables and stay.
- `backend/tests/integration/092.test.ts`: names `T1`, `T2`; the number of rooms that fill the hall (8 to 10, "a ninth waits" to an 11th). The 0034 migration test stays as it is: it reads 0034 directly.
- `backend/tests/unit/roomService.test.ts` only if its fake needs the new argument.

## Contract changes
Written with this spec: `GET /api/rooms` (ban rule), hall geometry version 2 and anchors, seat index, hall-seating response.

## Boundaries
- Always: run only the tests above plus those of changed files. Ask first: anything outside scope.
- Never: push, merge, edit `docs/`, use a shared database.

## Out of scope
The three other halls, doors, drawing, performance, the trending and history lists.

## Open questions
- None. The frontend does not typecheck on this branch alone (`T1` no longer exists); 096 is built on it and both ship in one merge.

## Commands (gate; full suites run after the merge)
`. ~/orca/nexus-test-stores/env.sh` first, with an own database for 095.
- `bash scripts/heavy.sh npm test -w backend -- tests/integration/095.test.ts tests/integration/092.test.ts tests/unit/092-halls.test.ts tests/unit/roomService.test.ts tests/integration/http/explore.test.ts tests/integration/http/rooms.test.ts`
- `bash scripts/heavy.sh npm test -w packages/contracts`
- `typecheck` and `lint` with `-w backend` and `-w packages/contracts`
