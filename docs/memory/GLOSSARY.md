# Glossary

One term per line: `Term` — meaning. Same names in specs, tests and code.

- `Room` — a study room (`study_rooms`); has one host (`hostUserId`) and members (`room_members`).
- `Host` — the user who created a room; only the host may set the phase, run the pomodoro, ask the room AI or close the room.
- `Session` — one live run of a room (`room_sessions`); a room has at most one open session (`ended_at IS NULL`).
- `Participant` — a socket present in a room's live session (in-memory presence + `session_participants`).
- `Lurker` — a participant who joined with `lurk: true`: sees the room, is invisible to others (silent join).
- `Phase` — a room's workshop stage: `PROBLEM`, `DISCUSSION`, `SOLUTION`.
- `Pomodoro cycle` — a shared timer in a room (`focus`, `short_break`, `long_break`).
- `Lobby` — `GET /api/rooms`: public active rooms plus the user's room history.
- `Knowledge feed` — AI messages and reacted messages across rooms (`GET /api/rooms/knowledge-feed`).
- `Room AI` / `Private AI` — NexusAI replies posted to the whole room vs. to one user only.
- `AI client` — the interface services use to call the LLM (Gemini today); faked in tests.
- `Repository` — BE module that holds SQL only; services call it, never the db pool.
- `Composition root` — `backend/src/server.ts`: reads config once and wires repositories, services, AI client, app and socket server.
- `Characterization test` — a black-box test that pins today's behaviour so a refactor can prove it changed nothing.
