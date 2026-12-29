# Ideas backlog
**STOP: parking lot, not a to-do list.** No agent may spec, prototype or build anything here until the user approves that idea, by name, in the chat. Approved ideas carry "approved by the user, <date>".
Owner: Opus (the user may add lines).
- [R2 — Shared study space for any subject](R2-STUDY-SPACE.md). Direction approved by the user, 2026-12-26. Implementation authorised 2026-12-26. See R2 wave one in HANDOFF.

- Rewrite the root `README.md` once R1 is merged: it still describes AI features, `.js` files and a layout that no longer exist, and the old product name.
- After 029, the landing page may also name goals, questions and private rooms.
- A report about the host of a room without a moderator is read by nobody (no admin role exists). Decide who should read it.
- Login answers faster for an unknown email (no bcrypt run), so timing shows whether an account exists. Old behaviour, found in the 015b review.
- Logout while Redis is down clears the cookie, but the refresh token stays valid in Redis until it expires. Old behaviour, found in the 015b review.
- The main JS bundle is 801 kB (616 kB before 021); split it by route.
- Avatars are drawn by an outside service (`api.dicebear.com`), which gets a seed for each user. Draw them ourselves or store them.
- **3D library (approved by the user, 2026-12-29, design only).** [Design review](../design/r3/README.md). Cozy study first, friends and both moving and seated avatars. Colyseus, LiveKit from day one, 100 concurrent users across the platform, strong database protection. Implementation requires explicit design approval.
  - User's words: the landing page stays normal. After login the learner becomes a 3D character they designed, like in a game, and walks through an endless library. Each group gets a table; areas by topic. They stroll to find a room they like, or search and are moved straight to its table. In a room: the 3D view together with the video tiles.
  - Proposed by Claude, not yet confirmed: the normal Explore stays, one button switches (phones, weak GPUs, keyboard and screen readers); private rooms show no table; few rooms means few tables, never fake people; "ask to join" is a new flow.
  - Keep finding, previewing and joining rooms in the API and plain hooks. Keep rendering separate from `RoomProvider`.
