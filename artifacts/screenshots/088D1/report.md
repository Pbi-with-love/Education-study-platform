# 088D1 worker report

Base 067c5062. Test 69087ec2, corrected in be52c8dc (approved, msg_1d34bb0c63e8; frozen SHA). Feat ends at 15b80abf. No push or merge.
Skipped on the user's decision (msg_ce8bb8c69691): performance record and script, 300k triangle trim (still 304.9k; near/far jump left as it was).

## Done
- 2D/3D switch with shared state, remembered view, Back, entry with camera and mic off, refusals, Rejoin, timer, editor, no-WebGL, rooms every 30s.
- Leftovers: bone texture freed; drawn people follow the learner past 24; unknown hair/top falls back; 200% text labels; editor avatar at 320x568.
- New repair from real clicks: on phones, tapping the table name tag did nothing; the whole tag now opens the table.

## Checks
- typecheck 0, lint 0. Unit (spec command plus tests/unit/088*): 23 files, 242 passed.
- Browser (spec command): 24 passed, 2 failed in one run:
  - 088D1 1440x900 hit its 90s limit (twice). A temporary copy with only a 300s limit passed in 1.4m; machine load was about 9-13.
  - flows.spec.ts 07-study-room snapshot: 47743 pixels differ, identical with base frontend/src. Not updated.
- git diff be52c8dc on both frozen spec files: empty. Existing tests unedited.
- Real clicks (throwaway script, not committed; headless Chrome, emulated touch, no real phone): floor points by mouse from the opening view and after a drag turn; taps at 375 and 320; table by click and tap; name tag; W A S D and arrows; joystick; no frames while hidden; runtime stopped after List view. No off-screen table chip was visible, so chips were not clicked. Sit, Watch, refusals, filters, timer and editor are covered by the spec tests, not by hand.
- Port 3100 free afterwards.

## Commands
See the spec's four commands; each run through HEAVY_ALONE=1 bash scripts/heavy.sh.

## Repairs to D1A/B/C files
hall/avatarLoader.ts, hall/sceneRuntime.ts, hall/drawnSeats.ts (new), hall-avatar/AvatarEditor.tsx, hall-integration/view/{HallStage.tsx,types.ts}, hall-overlay/{HallOverlay.tsx,HallPanels.tsx}.
Full list: git diff --stat 067c5062.

## Screenshots (this folder; sizes 1440x900, 1024x768, 768x1024, 375x812, 320x568)
Fixed by width: phones (editor avatar size, controls no longer cover it, Quick study spill), 200% (Rejoin card, key hints, List view overlap), hall search filter grid.
UI decisions follow docs/design/r3/integration.md; no per-skill record was kept.

## Contract needs
GET /api/rooms/hall-rooms (spec 092; no shared schema yet). 404 falls back to the first public rooms page.

## Open issues
- axe: aria-expanded on the hall searchbox (088C tests require it); excluded for that node only.
- 200% text at 375: Rejoin card overlaps the bottom controls; List view shows only its icon; search placeholder truncates.
- 1024: Preview partly covers My study plan. 768x1024: outfit thumbnails cropped.
- Hall search results area is short, Trending takes most of it.
- This test machine shows "3D view is running slowly".
