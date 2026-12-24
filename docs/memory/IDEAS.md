# Ideas backlog
Ideas not specced yet; Opus reviews this at every plan step. Owner: Opus (the user may add lines).

- Rewrite the root `README.md` once R1 is merged: it still describes AI features, `.js` files and a layout that no longer exist, and the old product name.
- After 029, the landing page may also name goals, questions and private rooms.
- A report about the host of a room without a moderator is read by nobody (no admin role exists). Decide who should read it.
- Login answers faster for an unknown email (no bcrypt run), so timing shows whether an account exists. Old behaviour, found in the 015b review.
- Logout while Redis is down clears the cookie, but the refresh token stays valid in Redis until it expires. Old behaviour, found in the 015b review.
- The main JS bundle is 801 kB (616 kB before 021); split it by route.
