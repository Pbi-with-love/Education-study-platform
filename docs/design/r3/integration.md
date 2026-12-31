# 088D · Joining the 3D hall to Nexus

Design note for 088D1, 088D2 and 088D3. Written 2026-12-31 at `a014e073`. The project style guide, the approved preview and the accessibility rules in spec 088 win over anything here. Builders read sections 0–9 and their own row in section 8. Sections 10 and 11 are for the spec-writer and the lead.

**The idea in one line:** the hall is a second way to look at Explore, not a second app. A place in the hall answers "which table, who is there, where was I". Reading, writing and settings stay on their own pages.

Paths are under `frontend/src/` unless they start with another folder. "Measured" means I ran the delivered 088A scene under the delivered 088C overlay in a throwaway page (Apple M2, headless Chromium, dev server, warm cache). It is not a device benchmark.

## 0. Main choices

| # | Chosen | Rejected | Why |
|---|---|---|---|
| 1 | 2D opens first. A "3D hall" button opens the hall, and the choice is remembered per user | 3D first on capable devices (experience.md) | No phone or weak laptop has been measured, and the hall costs about 2.5 MB |
| 2 | The hall is a view of `/explore` (`?view=hall`) | A `/hall` route | A route unmounts Explore, which ends Quick study and splits the back button |
| 3 | `pages/Explore.tsx` owns the shared state. The 2D tree stays mounted and `hidden` behind the hall | A new store or context | Explore already owns the filters, queries and Rejoin (`pages/Explore.tsx:60-93`) |
| 4 | Real Explore is the 2D view. `HallListView` never renders in the app | The reduced list from 088C / `web_list` | User rule. It would drop paging, sort, Rejoin, trending and the feed |
| 5 | HallScene owns the canvas and input. HallOverlay owns every visible control | Each keeps its own controls | Measured: Recenter, List view, View, joystick and the info card all appear twice |
| 6 | Tapping a table opens its Preview | Tap to select, then press Preview | Saves one action, so 3D equals 2D |
| 7 | No mock in `src/`. Tests fake the HTTP answers | An injected mock data source | Nothing to remove later |
| 8 | Seated people are listed by name in the table's tag | A name label over every head | Labels collide and fall under 12 px at distance |

## 1. Function map

While any panel or dialog is open the scene stays visible and walking stops. "Own page" means the hall closes; Back returns to it.

| Function today | In the hall | Pointer / touch | Keyboard |
|---|---|---|---|
| Find a room by text | Overlay: search, scope Tables, same `q` as 2D | Click or tap the search box | `/` from the scene, or Tab |
| Topic, level, state, sort | Overlay: the same selects, inside the search panel | In the search panel | Tab |
| Paging | Overlay: Previous / Next under the search results | Same | Tab |
| Room details and entry | Overlay: Preview panel | Tap a table, its tag or a result | `E` on the nearest table; Enter on a result |
| Rejoin | Overlay: card bottom left; one row on phones | One press | Tab |
| Quick study | Overlay: the same button, dialog and timer | One press | Tab |
| My study plan | Overlay: the real `StudyPlanEntry` sheet; on phones inside Nexus | One press | Tab |
| Notifications | Overlay: the real bell, always mounted | One press | Tab |
| Friends at tables | Overlay: Friends panel (new with 092) | One press | Tab |
| My look, table visibility | Overlay: avatar button, then Edit avatar full screen | One press | Tab |
| Trending topics | Overlay: up to 6 topic chips in the search panel while it is empty | One press sets the topic filter | Tab |
| Create a room | Own page `/rooms`, from Nexus or an empty result | One press | Tab |
| Choose topics (onboarding) | Own page, from Nexus while not done. The card stays in 2D | Nexus, then the item | Tab |
| Dashboard, Profile / My desk, Study Room, Groups, Notes | Own page, from Nexus | Nexus, then the item | Tab |
| Community: People, Board, Posts | Own page, from Nexus | Nexus, then the item | Tab |
| Settings, Admin (admins only), Log out | Own page or action, from Nexus | Nexus, then the item | Tab |
| Knowledge feed | **2D only** | List view | Tab |

**Not in 3D, on purpose**

| What | Why |
|---|---|
| Notes, Posts, Board, feed, Dashboard numbers | Reading and writing need flat text, zoom and copy |
| Settings, Admin, onboarding forms | Rare and exact work. A mistake there costs more than a click |
| Private rooms, group rooms, watchers | Their existence is private. They must leave no trace in the hall |
| Room chat | Belongs to a session, not to the hall |

## 2. Journeys and action counts

An action is one press, one typed search or one key command. Walking is optional, so it is not counted.

| Journey | 2D | 3D | Steps in 3D, and any extra cost |
|---|---|---|---|
| First visit, sit at a table | 2 | 3 | **3D hall** → tap a table → **Sit down**. One extra, once: 3D is opt-in. 2 when remembered |
| Yesterday's table | 1 | 1 | **Rejoin**. If that room has a place, the avatar starts beside it |
| Yesterday's table, phone under 640 px high | 1 | 2 | Nexus → **Rejoin**. The row would leave under 40% of the screen for the scene |
| Find a friend's table | not possible | 3 | **Friends** → the friend's table → **Sit down** |
| Browse by subject, trending topic | 3 | 4 | Search → topic chip → table → **Sit down**. One extra: filters sit behind the search box |
| Search by name | 3 | 3 | Type → result → **Sit down** |
| Quick study, 25 minutes | 2 | 2 | **Quick study** → **Start** |
| Invite link | 1 | 1 | Always the existing room page, never the hall |
| Full table | 2 | 2 | Preview says it is full and offers **Watch silently** if allowed. Never automatic |
| Watch | 2 | 2 | Table → **Watch silently** |
| Switch view | 1 | 1 | **List view** / **3D hall**. Filters, search, table and timer stay |
| Leave the hall | – | 1 | List view, Back or any Nexus item |

**After a session:** unchanged. A seated learner gets the summary page and a watcher gets the lobby (`app/layout.tsx:428`). The next bare visit to `/explore` opens the remembered view.

**Quick study and entry:** opening Preview no longer leaves Explore, so it does not end the timer. Sitting or watching does. While a timer exists, Preview shows this line above its buttons: "Your Quick study timer ends when you enter a table." No extra dialog.

## 3. View model

| State | Lives in | Notes |
|---|---|---|
| Search, topic, level, state, sort, page | URL, as today | One source for both views |
| Current view | URL `view=hall`; nothing for 2D | 2D URLs stay exactly as they are |
| Remembered view | `lib/preferences.ts`, key `hallView.<userId>`, true = hall | The user id is needed: normal logout keeps preferences (`app/session.tsx:162-169`) |
| Open Preview (room id), open panel, friend search text | Memory in Explore / the hall | Never in the URL or storage |
| Quick study | One `useQuickStudy()` in Explore | Today it lives inside the button (`features/explore/components/QuickStudy.tsx:43-57`) |
| Avatar position, camera | Memory in the scene | Never stored or sent |

**Rules**

1. `ExploreRoute` removes `view` before it passes `search` to Explore and puts it back in `onSearchChange`. Otherwise `toSearch` drops it (`features/explore/filters.ts:44-53`) and any filter would close the hall.
2. **3D hall** pushes `?view=hall` and stores true. **List view** pushes the same URL without `view` and stores false. Only these two buttons write the preference.
3. The preference applies once, when Explore mounts, on a bare `/explore` (no parameters), using a history replace. The first page load counts; a later browser Back or Forward does not. It is skipped for reduced motion. So Back always leaves the hall and never traps anyone.
4. A direct `?view=hall` link opens the hall, with reduced motion too (fixed camera). Without WebGL it falls back to 2D (section 5).
5. Panels are not history entries, as with every existing sheet. Esc closes the top layer, then stops walking. It never leaves the hall.
6. Tables and Friends search each keep their own text. Switching scope never copies friend text into `q`.

**Focus**

| Moment | Focus goes to |
|---|---|
| Hall opens | The hall region (`tabIndex=-1`, name "Reading hall"). When the scene is ready and focus has not moved, the stage, so WASD works |
| Panel closes | The control that opened it, or the stage if it was opened with `E` or a tap |
| Back to 2D | **View room** of the last previewed room if it is on the page, else the "Study rooms" heading. Restore the scroll position |

DOM order: List view, Nexus, search, Quick study, My study plan, bell, Friends, avatar, stage, table tag, camera controls. Measured today: the stage comes first.

**AppShell in the hall**

- `app/layout.tsx` gets its own `isHall` flag that hides only Sidebar and Topbar. **Do not switch `showChrome` off:** that swaps the tree at lines 282-301, remounts Explore and kills Quick study.
- The bell lives in the Topbar (line 274) and also raises live toasts. The hall must mount `<NotificationBell />` itself, once, outside any panel.
- In the hall the shell is `h-dvh flex flex-col`, the main area is `flex-1 min-h-0`, and the active room bar (line 317) sits below the stage with `bottom-0`. Today it is sticky with `z-40` and would cover the bottom controls.
- Nexus shows the same destinations as Sidebar. Export the list from `components/layout/Sidebar.tsx:37-49` and pass it in from `app/`, because features may not import `components/layout` (`frontend/tests/unit/architecture.test.ts`, rule e).

**The 3D button in 2D** goes in the Quick study row (`FilterBar.tsx:108-110`): beside Quick study on phones, at the right end of the filter row from 640 px. Label "3D hall", variant `secondary`, a Lucide `Box` icon.

Wrap both in `col-span-2 flex flex-wrap gap-2 sm:contents`. Quick study gets `flex-1 sm:flex-none`, the new button `shrink-0 sm:order-last sm:ml-auto`.

I tried this in a scratch copy. It adds no row at 320, 375, 768 or 1440 px. The existing r2-076, r2-077 and r2-079 browser tests, the `03-explore` screenshot and 39 Explore unit tests pass unedited. Rejected: the Topbar (the title already wraps at 320 px) and the page header (adds a phone row).

## 4. Joining 088A and 088C

### Who owns what

| Thing | Owner | Change |
|---|---|---|
| Canvas, frame loop, camera, walking, picking, nearest table | HallScene / `sceneRuntime` | Add the controller below |
| Stage keyboard (WASD, arrows, Shift, `E`, `/`, Esc) | HallScene, only while the stage has focus | Remove the overlay's `window` listener in the app |
| All buttons, panels, tag, chips, hints | HallOverlay | `hideControls` on HallScene |
| Joystick | HallScene logic, shown in `movementSlot` | `hideControls` hides the working joystick (`HallScene.tsx:195-196`) and 088C then draws a dead one (`HallOverlay.tsx:797-804`) |
| Label positions | The adapter writes `transform` straight to the elements | No React state per frame |
| Room, friend, preference data | `features/hall-integration/state/` | `.tsx` files may not import services or react-query (rule h) |

### Layers

| Layer | z | Note |
|---|---|---|
| Scene wrapper | `isolate z-0` | Without `isolate` its `z-30` cards cover the search box. Measured in the error state: a click on search hits the scrim |
| Tag and chips | `z-10` | |
| Controls | `z-20` | |
| Sheets and dialogs | `z-50` | Existing components |

### Scene controller

It replaces the debug handle (`features/hall/types.ts:144-148`) as what the app uses. The debug handle stays for tests.

| Method | Why |
|---|---|
| `turn(dir)`, `recenter()`, `setJoystick(x,y)`, `clearInput()` | The runtime has them; the component does not expose them |
| `pause()`, `resume()` | Resume must also read the container size again. Resizes are ignored while paused (`sceneRuntime.ts:490-501`) |
| `setTables({T1: name or null, …})` | Repaints the plates in place. Today a new `layout` rebuilds the whole renderer (`HallScene.tsx:357`) |
| `setAvatar(appearance)` | Same reason |
| `setSeated([{anchorId, chair}])` | Neutral seated avatars, still pose (`play('SitRead')`; the loader already reads every clip), at most 24, nearest first |
| `goToTable(anchorId)` | Cuts to a free spot beside the table. Rejected: walking there, about 9 s from T1 to T8 |
| `onFrame(project)` | Gives screen points for T1–T8 (tag height, not floor) when the camera moves |
| `onTablePick(anchorId)`, `onNearestChange(anchorId or null)` | Taps on a table box are found today but only rejected (`sceneRuntime.ts:279-290`). Nearest means within 3.5 m, checked 5 times a second |

### Tags and chips

- One full tag: the table with the open Preview, else the nearest table that has a room. Name, "3 online · up to 10", and Preview (all sizes, 44 px high).
- From 1024 px, up to 4 name chips on other placed tables. Drop the farther one when two overlap. With a filter on, only matching tables get chips. Chips are pointer shortcuts (`tabIndex=-1`, `aria-hidden`); the search list has the same tables for the keyboard.
- Hide a label when a ray from the camera hits a table or pillar box first. Test only when the camera moved.
- Keep every label inside the free area between the top and bottom controls. Measured at 768 px and below: T1, the nearest table, is off screen at the start. Pin its tag to the edge.

### Data mapping

| Need | Source |
|---|---|
| Name, topic, count, limit, host, state | `Room` from the shared rooms query |
| Place | `anchorId` from hall-seating. No answer or `null` means no place |
| People in the tag | `displayName`s, then "and 2 others" for null names. Never guess from a count |
| Timer | Preview only. The room list has a state and no remaining time |
| Seating request | Ids of the first unfiltered page, the current results and the open Preview, at most 24. Pages hold 12 (`backend/src/modules/rooms/repositories/rooms.ts:94`) |

Filters highlight tables. They never move furniture or remove a table from its place.

### What in the delivered code does not fit

| Where | Problem | Do |
|---|---|---|
| `hall/sampleLayout.ts:24-36` | Fake room names and "Languages" would be painted in the real hall | Pass blank plates and the sign "Reading Hall" |
| `HallOverlay.tsx:42-45` | Invented study plan items | Use the study plan slot |
| `HallOverlay.tsx:228-238` | Fixed subject chips, filtered in the browser | Use the filters slot and server results |
| `HallOverlay.tsx:740`, `HallPanels.tsx:399` | "Others see an unnamed avatar when you walk." Untrue until step 4 | "Only you can see yourself walking." |
| `HallOverlay.tsx:265-296` | `E` works anywhere. Measured: Ctrl+E on the Friends button opens Preview | Stage only, and ignore Ctrl, Alt and Meta |
| `HallOverlay.tsx:368` | Hides Quick study when a panel opens, so a running timer vanishes | Quick study is `secondary` in the hall, as in 2D (the approved picture shows it bright). The one primary button is Sit down or Save, because the hall is for finding a table |
| `HallOverlay.tsx:104-119` | Reads the window width; HallScene reads its container | Both use the hall container |
| `HallPanels.tsx:329-345` | Only 3 destinations | The Sidebar list |
| `effects.ts:189-271` | Long names are squeezed on the plates | Cut to 18 characters with "…" |
| `hall/avatarLoader.ts:409-413` | Drops the saved outfit and swaps seven hair styles for a near one, always. Hair tips are ignored too. The learner would save a look and not see it in the hall | Load the hair and outfit packs. Keep the near look only while a pack loads or fails |
| `AvatarEditor.tsx:161-165` | Any new `value` overwrites an unsaved draft. The contract says a background refresh keeps it | Take the new value only when nothing is unsaved |

New overlay props, all optional so the 25 existing 088C tests keep passing unedited: `quickStudySlot`, `studyPlanSlot`, `filtersSlot`, `notificationsSlot`, `rejoinSlot`, `navItems`, `tagRef`, `keyboard="stage"`, `sharedWalking={false}`. `HallListView` stays in the folder, unused. Remove it later in a cleanup spec.

## 5. States

| State | What the learner sees |
|---|---|
| Loading | Controls at once, from the rooms already loaded. A small card in the middle: "Opening the reading hall…" and **Use List view**. No full-screen scrim |
| Slower than 6 s | The card changes to "Still loading. You can keep browsing in List view." It never closes by itself |
| No public rooms | Plates blank. Card bottom left: "The hall is quiet right now." and **Create a room** |
| Rooms, nobody inside | Real names on plates. Tag: "No one here yet · up to 10" |
| No table matches | Chips go away. Search panel: "No rooms match these filters." and **Clear filters** (2D wording) |
| More rooms than 8 places | Listed in search with "No place in the hall". Preview and Sit work |
| Seating stale, socket lost, stamp past `validUntil` | Remove names, seated people and friend tables at once. Counts show "Updating…". Room names stay |
| Rooms request fails | Existing error text in the search panel. The scene stays |
| Scene fails to load | Small card: "Couldn't load the reading hall." **Try again** and **Use List view**. Search, Friends and Preview keep working |
| No WebGL | Stay in or return to 2D. One status line: "3D isn't available on this device." The preference is not changed |
| Graphics context lost | Same card as a failed load. If the browser restores it, continue in place |
| Reduced motion | Never opens by itself. Fixed camera, instant cuts, no smoothing |
| Offline | Loaded hall stays walkable, protected data is hidden, Sit is disabled with "You're offline." |
| Older backend (404) | No places, so blank plates. Search, Preview and Sit work. Friends says "Friends' tables aren't available yet." and links to People. Edit avatar is hidden |

Never invent people, names, counts or activity. An empty hall is a calm library.

## 6. Layouts

Type, all from existing tokens. Nothing is under 14 px, except the bell's own badge.

| Element | Size and token |
|---|---|
| Buttons, search text | 16 px, `text-base`, bold for buttons |
| Panel title (table name) | 20 px, `text-xl font-display font-bold` |
| Tag title | 16 px, `text-base font-bold` |
| Tag details, chips, key hints, card text, notes in panels | 14 px, `text-sm`. 088C uses `text-xs` at `HallOverlay.tsx:444, 485, 734, 753` |
| Surfaces | `bg-surface-1 border-line`, radius 12 (16 for cards and panels). No blur, no transparency |
| Targets | At least 44×44, 8 px apart |

| Element | 1440×900 | 1024×768 | 768×1024 | 375×812 | 320×568 |
|---|---|---|---|---|---|
| Outer margin | 24 | 24 | 16 | 16 | 16 |
| Nexus | top left, 48 high | same | same | same | same |
| Search | centre, 440×48, y16 | centre, 360×48 | in the top row, fills the space | row 2, y72, full width | same |
| Quick study | centre, y76, 44 high | same | row 2 | row 3, y128, fills the row | same |
| My study plan | beside Quick study | same | row 2 | in Nexus | in Nexus |
| Bell, Friends, avatar | top right, 48 high | same | same | same; Friends is an icon with an accessible name | same |
| List view | bottom right | same | row 2, right | row 3, right | same |
| Rejoin or quiet card | bottom left, 304 wide | 256 wide | row 3 | row 4, y180, until the first step or Dismiss | in Nexus |
| Key hints, turn, Recenter | bottom centre | same, without Shift | View button | View button, bottom left | same |
| Joystick | – (shown for touch) | – (shown for touch) | bottom centre, 80 | same | same |
| Preview of nearest table | on the tag | on the tag | bottom right | bottom right | bottom right |
| Open panel | right, 376 wide, y76, up to 100dvh − 96 | same | bottom sheet, up to 78dvh | same | bottom sheet, up to 85dvh |

- **Panels from 1024 px do not dim the scene,** as in the approved picture. Measured: 088C darkens the whole hall. Nexus, Edit avatar and Friends on smaller screens keep the scrim.
- **Edit avatar** covers the full stage. The hall is paused behind it, so only one scene draws.
- **Quick study with a running timer** may wrap its row on 320 px. That is expected.
- **Soft keyboard:** hide the bottom row and the tag while a text field has focus. The result list ends at `visualViewport.height`. Sheets scroll the focused field into view above sticky buttons.
- **Notch and home bar:** add `env(safe-area-inset-*)` to the outer margin.
- **Toasts** appear bottom left (`components/ui/sonner.tsx:8-11`) and cover the Rejoin card for a few seconds. Accepted.

## 7. Performance and loading order

| Budget | Limit | Now |
|---|---|---|
| Extra download to open the hall | 4 MB | About 2.5 MB: assets 2.21 MB, one hair and one skin pack up to 0.13 MB, three.js and scene code 0.19 MB gzip |
| 2D view | No three.js, no `/hall/` files | True while the import stays lazy (`HallScene.tsx:251`) |
| Draw calls / triangles | 150 / 300k with 24 seated people | Measured without people: 59 / 140k at 1440, 47 / 106k at 375 |
| Frame time p95 | 33 ms on the two reference devices | Measured 20–21 ms on the M2. **Reference devices not measured** |
| First controllable scene p95 | 6 s | Measured 0.7 s warm on this machine. Cold on a phone unknown |

| Order | Load | When |
|---|---|---|
| 1 | Rooms, as today | Explore opens |
| 2 | Hall code (no assets) | Pointer or focus on **3D hall** |
| 3 | `probes.json`, `hall.glb`, light, `avatar.glb` downloaded together | Hall opens. Today the avatar download waits for the world (`sceneRuntime.ts:370-374`). Building it still needs the world |
| 4 | Own hair and skin pack | With the avatar |
| 5 | Seating and preferences | After the first frame |
| 6 | Friends | Friends panel or Friends search opens |
| 7 | Avatar editor code | **Edit avatar** |

- **Draw less.** Pause when the tab is hidden, Edit avatar is open or a bottom sheet covers the stage. Measured: 30 frames are drawn in 500 ms behind an open panel. With no input or camera motion for 2 s, draw every second frame.
- **Under 24 fps for 5 s:** pixel ratio 1, shadows off, at most 8 seated people. Another 5 s: offer List view once, never force it.
- **Polling in the hall:** rooms every 30 s instead of 5 s, trending and feed stop, no request per table. `hall:invalidate` triggers a refresh earlier.

## 8. Build order

**Decision: split, with at most two FE builders at a time.** It adds four specs, each with a review and a merge. It pays because slices that run together share no file, the joins are types that already compile, and only D1d has to wait for 092.

| Slice | Goal | Files it owns | Depends on | Can start |
|---|---|---|---|---|
| **D1a** Stage | One hall view: scene and overlay joined, driven by props | `features/hall/**` except `avatarLoader.ts`; `features/hall-overlay/**`; `features/hall-integration/view/**`; `frontend/tests/unit/088D1A.test.tsx`; `frontend/tests/fixtures/088D1A/**` | 088A, 088C, 089 | Now |
| **D1b** Data | Seating, Friends, preferences, `hall:sync`, stale rules. No JSX | `services/hallService.ts`; `features/live/**`; `features/hall-integration/state/**`; `frontend/e2e/helpers/{mock-hall-api,fake-socket-io}.ts`; `frontend/tests/unit/088D1B.test.tsx` | 089, 090 | Now |
| **D1c** Look | The saved look appears in the hall; the editor keeps an unsaved draft | `features/hall/avatarLoader.ts`; `features/hall-avatar/**`; `frontend/tests/unit/088D1C.test.tsx` | 088A, 088B | Now, but it queues for a builder |
| **D1d** Assembly (today's file 088D1) | View switch, 3D button, slots, Preview, Sit and Watch, Edit avatar in Explore | `pages/Explore.tsx`; `app/{layout,router}.tsx`; `features/explore/**`; `components/layout/Sidebar.tsx`; `lib/preferences.ts`; `services/queries.ts`; `features/hall-integration/{HallView.tsx,index.ts}`; `frontend/tests/room/088D1.test.tsx`; `frontend/e2e/088D1.spec.ts`. Also faults in files of a–c, except `features/hall/index.ts` | D1a, D1b, D1c | After a–c. **Merges after the live check with 092** |
| **D3a** Seated scene | One table with seated people, on `RoomSeating` fixtures | `features/hall/table/**` (new); one export line in `features/hall/index.ts`; `frontend/tests/unit/088D3A.test.tsx`; `frontend/tests/fixtures/088D3A/**` | D1a, D1c | After a and c, beside D1d. Needs no 091 or 092 |
| **D2** Entry | One request id, first-seat Public / Private choice, waiting and cancel, lost race, conflicts | `features/{room,hall-integration,hall-overlay}/**`; `pages/{Explore,StudyRoom}.tsx`; `app/router.tsx`; its tests | D1d, 091 | Waits for 091. Merges after 092 |
| **D3** Room | Put the seated scene into the live room | `features/room/components/**`; `features/{hall,hall-integration,hall-avatar}/**`; `pages/StudyRoom.tsx`; its tests | D2, D3a, 092 | Waits for 092 |

**Order:** D1a + D1b, then D1c in the first free place, then D1d + D3a, then D2, then D3. The 091/092 worker is the third on this 8 GB machine. D1a, D1b, D1c and D3a can merge as soon as they pass review, because nothing in `app/`, `pages/` or `components/` imports hall code before D1d.

| Candidate | Verdict | Why |
|---|---|---|
| (a) Scene and overlay | Confirmed, one builder | Labels, input and double controls each change both folders |
| (b) State and data | Narrowed to server data | Explore already owns selection and filters (`pages/Explore.tsx:60-93`), and the view is in its URL. Both go to D1d |
| (c) Avatar editor | Changed | The editor screen is finished and its save call belongs to D1b. The missing work is in the loader and the draft (last two rows of section 4) |
| (d) Assembly | Confirmed, one builder | It alone owns Explore and the layout. Cutting it again frees nobody: both places are taken |
| D3 scene early | Yes, after a and c | It needs the real outfits from D1c, and `hall/index.ts` from D1a. The swap inside `ActiveRoomView` still waits for D2 |

**Frozen types.** I compiled them against today's contracts, overlay, editor and scene types. `HallPanel`, `HallPreviewState` and `HallActionState` stay as they are in `hall-overlay/types.ts`. `EditorLook` is the `AvatarAppearance` of `features/hall-avatar`; every other type is from `@nexus/contracts`.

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

- D1b keeps its types in `state/types.ts`. D1a copies the shapes it needs into `view/types.ts`, so neither waits. D1d removes the copy.
- D1c keeps the signature of `createAvatar(look)`. It returns an avatar at once in the near look and swaps the outfit in when its pack arrives, unless it was disposed. D1a and D3a need no change for it.
- When a look save fails or conflicts, D1b reads the preferences again and rejects. The draft stays, and the next Save uses the new revision.
- Nobody changes a frozen type alone. If one does not fit, ask the lead.

**Entry in D1d.** Sit and Watch call the existing `enterRoom(id, watching, {camera:false, microphone:false})`, then open `/rooms/:slug`, the same way Rejoin does (`app/router.tsx:135-142`). On a refusal, stay in Preview with the message. For a locked preview or any refusal other than full, show **Open room page**, where the existing texts explain it. D2 replaces the inside of this one function. Rejected: always going through the room page first, because it costs one more action than 2D.

Rejoin today passes the remembered camera and mic choice (`app/router.tsx:137-138`). From the hall, pass false for both. D2 settles it for 2D.

**The mock seam.** Production code calls the real paths through `services/hallService.ts` and parses answers with the 089 schemas from `@nexus/contracts`. The fakes live in `frontend/e2e/helpers/mock-hall-api.ts` and the test fixtures. Nothing in `src/` knows about them. When 092 lands, no production line changes.

**Contract needs**

1. A way to read the rooms that hold T1–T8 without knowing their ids. Places go to the oldest rooms, but the list is sorted by people online, so with more than 12 rooms the placed ones may not be on the first page and their tables would look empty. Suggestion for 092: `GET /api/rooms/hall-seating` without `roomId` returns the placed rooms, with titles.
2. The live connection can only listen (`features/live/liveConnection.ts`, `LiveConnection`). D1b adds one method that sends `hall:sync` with an acknowledgement. No server change.

**D3 in short.** Swap only the video stage of `ActiveRoomView` for the table scene. Chat, timer, call, sidebar and header stay mounted. The room opens in the view the learner came from. Watchers, seats beyond the six drawn chairs and tables without a place use 2D.

## 9. Tests

Most important first. Each is about behaviour.

**D1a** (fixtures, no network)

1. Existing 088A and 088C tests pass unedited.
2. Each control exists once: List view, Recenter, View, joystick, Preview.
3. Search takes a click and typing while the scene loads and after it failed.
4. Typing never walks. `E` and `/` work only on the stage and ignore Ctrl, Alt and Meta.
5. With no rooms, no plate, tag or text shows a sample name.
6. When `seats` turns null, the names leave the DOM and the people leave the scene.

**D1b** (fake HTTP and socket)

1. An expired stamp, a dropped socket or `hall:invalidate` clears names and friend tables at once. A late or older answer never brings one back.
2. Both 11/12 preference orders from the contract end with both saves applied.
3. An unset visibility stays null. A 404 gives `missing`, and tables without places.
4. Friend text never reaches a request.

**D1c:** a saved outfit, hair pack and tips are drawn in the hall; a failed pack keeps the near look; a refresh or a failed save keeps the draft; 088B tests pass unedited.

**D1d**

1. Existing Explore, r2-076, r2-077 and r2-079 tests pass unedited.
2. Search and two filters set in 2D are the same in the hall and back; the URL differs only by `view`, and never holds friend text.
3. A running Quick study keeps its time across 2D → hall → 2D, and its button shows in both.
4. 2D downloads no three.js and nothing from `/hall/`.
5. Back leaves the hall and stays in 2D, also when the hall is the remembered view.
6. Tap a table → Preview of that room → Sit enters once, with camera and mic off.
7. Edit avatar: Save, Cancel, two tabs in conflict. Only one scene draws.
8. A live notification still shows its toast in the hall.
9. 320, 375, 768, 1024, 1440: no overlap, no sideways scroll, targets at least 44 px, axe clean.

**D3a:** people sit on the chairs of their `seatId`; seats past the six chairs draw nobody; mounting twice leaves one renderer.
**D2:** two people race for the last seat; a lost answer never joins twice; no seat is shown before the matching snapshot; leaving a timer is announced before entry.
**D3:** switching twice in a call keeps the call, chat draft, timer and seat; context loss returns to 2D in place; watchers never get looks.

## 10. Spec changes

For the spec-writer. Line numbers at `a014e073`. File names are suggestions; goal, files and order are in section 8, tests in section 9.

| Spec | File | `depends_on` | `parallel_with` |
|---|---|---|---|
| D1a | New `088D1A-fe-hall-stage.md` | 088A, 088C, 089 | 088D1B, 088D1C |
| D1b | New `088D1B-fe-hall-data.md` | 089, 090 | 088D1A, 088D1C |
| D1c | New `088D1C-fe-hall-look.md` | 088A, 088B | 088D1A, 088D1B |
| D1d | `088D1-fe-hall-discovery.md`, reduced to the assembly | 088D1A, 088D1B, 088D1C, 087 | 088D3A |
| D3a | New `088D3A-fe-seated-scene.md` | 088D1A, 088D1C | 088D1 |
| D2 | `088D2-fe-hall-entry.md` | 088D1, 091 | – |
| D3 | `088D3-fe-seated-stage.md` | 088D2, 088D3A, 092 | – |

Copy the frozen types into 088D1A and 088D1B word for word.

**088**

| Line | Change to |
|---|---|
| 5 | Add `docs/design/r3/integration.md` to `reads` |
| 10 | Replace "Astra 6.3 medium owns FE design, implementation decisions, specs and visual sign-off" with "Opus leads and signs off visuals; the design is docs/design/r3/integration.md" |
| 22 | "Warn before opening Preview if navigation ends Quick study" → "Preview says that entering a table ends a running Quick study". "leaves a usable List" → "leaves the full Explore page usable" |
| 28 | "At 375×812 the first list title is visible" → "At 375×812 the first room title on Explore is visible (r2-079 unedited)" |
| 32 | "Keep existing navigation in List" → "The 2D view is the unchanged Explore page with its navigation". Panels dim the scene only below 1024 px |
| 37 | Remove `web_list` from the pictures to match. Add: "web_list is not a target; the 2D view is Explore" |
| 41 | Add `features/hall-overlay`, `features/hall-avatar`, `features/hall-integration`, `features/live`, `services`, `lib/preferences.ts`, `components/layout/Sidebar.tsx`. Remove "with Astra" |
| 48 | "A lost renderer returns to the same selection in List" → "A failed scene keeps search, Friends and Preview working and offers Explore" |
| 64 | "Require fresh Astra PASS" → "Require reviewer PASS" |

**088D1** (now D1d; lines 15–17 move mostly to 088D1A, 088D1B and 088D1C)

| Line | Change to |
|---|---|
| 3 | `depends_on` as above, without 092. Add: "Merges only after a live check with 092" |
| 5 | Add `docs/design/r3/integration.md` |
| 8, 11 | Title "Explore in 2D and 3D". Goal: "Make the hall a second view of the existing Explore page. **Explore keeps every function it has today; HallListView and web_list do not replace it.** Entry uses the existing RoomProvider and room route." |
| 14 | Remove `web_list`. Add: "Preview states that entry ends Quick study", "2D opens first; the choice is remembered per user; `?view=hall`", "one of each control" |
| 15 | "Keep unplaced tables in List" → "Rooms without a place stay in search and in 2D". Add: "Tapping a table opens Preview" |
| 16 | Move to 088D1B. Add: "The live connection gains one method to send `hall:sync`" |
| 17 | Packs, tips and suppression move to 088D1C, lost context to 088D1A. "List-first preference loads no Three.js" → "The 2D view loads no Three.js or hall assets" |
| 23 | Replace the scope with the D1d files in section 8 |
| 27 | Add: "Existing Explore and 088A–C tests stay unedited. Tests follow D1d in section 9 of the design note" |
| 30 | Add: "Until 092, tests fake these answers at the HTTP boundary; no mock in `src/`" |
| 46 | "switch to List" → "switch to Explore". Add 768 px |
| 48 | "Reach List, Friends and Preview" → "Reach Explore, Friends and Preview" |

**088D2**

| Line | Change to |
|---|---|
| 5 | Add `docs/design/r3/integration.md` |
| 14 | "Legacy backends keep List" → "Legacy backends keep Explore". Add: "Replaces the inside of 088D1's one entry function" |
| 15 | Add: "Rejoin starts with camera and mic off in both views" |
| 22 | Add `frontend/src/app/router.tsx` (the entry and Rejoin callbacks live there) |

**088D3**

| Line | Change to |
|---|---|
| 5 | Add `docs/design/r3/integration.md` |
| 14 | Add: "The room opens in the view the learner entered from" |
| 15 | The seated scene comes from 088D3A; this spec only mounts it |
| 46 | "List-only paths" → "2D-only paths" |

**092 (needs the lead):** add the read of placed rooms from section 8, or record that tables of rooms outside the request stay blank.

## 11. Risks and decisions for the user

| # | Risk | My recommendation |
|---|---|---|
| 1 | Only 8 rooms have a table, and the oldest rooms get them. A busy new room may have none, while an old empty one keeps its table | Fix the read in 092 now. Then decide whether a room unused for some time should give its table back |
| 2 | No ordinary phone or laptop has been measured | Keep 2D first. Measure two devices before making 3D the default |
| 3 | At launch the hall will often look empty: people appear only when seated, and walking together is step 4 | Accept it and keep the quiet, honest text. Do not add sample people |
| 4 | Seeing a friend's table exists only in the hall, but the plan says 2D can do everything 3D can | After 092, open the same Friends panel from the People page as a small follow-up |
| 5 | Slices tested on fixtures can still clash when joined | D1d is the only one allowed to repair them. Look at D1a's screenshots before D1d starts |
