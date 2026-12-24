# Ideas backlog
Ideas not specced yet; Opus reviews this at every plan step. Owner: Opus (the user may add lines).

- Rewrite the root `README.md` once R1 is merged: it still describes AI features, `.js` files and a layout that no longer exist, and the old product name.
- After 029, the landing page may also name goals, questions and private rooms.
- A report about the host of a room without a moderator is read by nobody (no admin role exists). Decide who should read it.
- Login answers faster for an unknown email (no bcrypt run), so timing shows whether an account exists. Old behaviour, found in the 015b review.
- Logout while Redis is down clears the cookie, but the refresh token stays valid in Redis until it expires. Old behaviour, found in the 015b review.
- The main JS bundle is 801 kB (616 kB before 021); split it by route.
- **3D library (user's idea, for later, not now).** An endless library in WebGL (three.js) as a second way to find a room: every live room is a table with its people, areas by topic; search recommends rooms and moves you to the chosen table; you can also walk around, look at open rooms and ask to join. In a room: the 3D view together with the video tiles. Keep it possible: room discovery, preview and joining stay in the API and in plain hooks, not inside page components; `RoomProvider` holds the live room without knowing how it is drawn. Needs then: lazy loading, a normal 2D fallback (phones, weak GPUs, keyboard and screen readers), a "request to join" flow, and, only if walkers should see each other, live positions.
- Avatars are drawn by an outside service (`api.dicebear.com`), which gets a seed for each user. Draw them ourselves or store them.
