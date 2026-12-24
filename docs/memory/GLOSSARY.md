# Glossary

One term per line: `Term` — meaning. Same names in specs, tests and code.

- `Room` — a study room (`study_rooms`); has one host (`hostUserId`) and members (`room_members`).
- `Host` — the user who created a room; only the host may set the phase, run the pomodoro or close the room.
- `Closed room` — a room whose `status` is not `'active'` (`'archived'` after the host closes it; `'paused'` is allowed by the schema but unused); it cannot be joined (spec 010).
- `Session` — one live run of a room (`room_sessions`); a room has at most one open session (`ended_at IS NULL`).
- `Participant` — a user in a room's live session, one entry however many tabs: a visible socket, or an open attendance waiting out the 30 s (spec 017; before that, one per socket).
- `Lurker` — a socket that joined with `lurk: true`: sees the room, is invisible to others (silent join).
- `Viewer` — a user with only lurking sockets in a room; counted, never named, no attendance and no place (spec 017).
- `Phase` — a room's workshop stage: `PROBLEM`, `DISCUSSION`, `SOLUTION`.
- `Pomodoro cycle` — a shared timer in a room (`focus`, `short_break`, `long_break`).
- `Lobby` — `GET /api/rooms`: public active rooms plus the user's room history.
- `Knowledge feed` — reacted messages (and historic AI messages) across rooms (`GET /api/rooms/knowledge-feed`).
- `Repository` — BE module that holds SQL only; services call it, never the db pool.
- `Composition root` — `backend/src/main/container.ts` (spec 014b; before that `server.ts`): the only place that builds and connects modules.
- `Module` — a folder in `backend/src/modules/` that owns its tables and is imported only through its `index.ts`.
- `Port` — a function a module needs from a higher module: it declares the type, and the composition root passes the function in.
- `Unused tables` — the 21 tables removed from the schema in spec 004 (to be redesigned); already dropped from the user's DB, and the drop script is removed by spec 014.
- `Characterization test` — a black-box test that pins today's behaviour so a refactor can prove it changed nothing.
- `Migration` — a numbered SQL file in `backend/migrations/`, run once by `npm run db:migrate` and never edited after merge (spec 014).
- `Baseline` — migration `0001`: the schema as it was in `schema.sql`; safe to run on a DB that already has it.
- `Attendance` — a `session_participants` row: one stay of a user in a session; open while `left_at IS NULL`, at most one open per user and session.
- `Room link` — `/rooms/:roomId`; opening it shows the join screen, and one click joins (spec 020; becomes `/rooms/:slug` once a by-slug endpoint exists).
- `Socket pipeline` — the one path in `src/platform/` that every client → server event goes through: event cap, schema, room, role, limit, handler, ack (spec 015).
- `Ack` — the answer to one socket event: `{ ok: true, data? }` or `{ ok: false, code, message }`.
- `Error code` — the fixed `code` next to a human `message`, listed in `CONTRACTS.md`; clients branch on it.
- `Outsider` — a signed-in user whose socket has not joined the room, member or not.
- `Private room` — a room whose `visibility` is not `public`; only the host, active members and people with a valid invite may enter (`roomType: 'private'` is unrelated).
- `Active member` — a user whose `room_members.member_status` is `active`; `left` and `banned` are not.
- `Inside` — having an open attendance row in the room's open session; each one uses a place of `maxCapacity` (spec 016).
- `Entry policy` — the one pure function in `rooms/policy.ts` that decides who may enter a room (spec 016).
- `Moderator` — an active member with role `moderator`, given by the host; may invite, kick and ban (spec 016b).
- `Invite` — a `room_invites` row with a random code for one room, valid 7 days or until revoked (spec 016b).
- `Kick` / `Ban` — both remove a user from the room at once; a kicked user may come back, a banned one may not until unbanned (spec 016b).
- `Stale` — an open attendance not seen for 30 s; it is closed with `left_at = last_seen_at` (spec 017).
- `Room snapshot` — the full room state sent on every `room:join` (spec 017).
- `Ticker` — the small scheduler in `src/platform/` that runs named jobs at an interval and never overlaps a job with itself (spec 017).
