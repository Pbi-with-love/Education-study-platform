# Database review: scalability and fit (2026-12-21)

> Update: finding 1 fixed (spec 001); findings 6 and 7 resolved by dropping the 21 unused tables and Prisma (spec 004, D7 done, D8 obsolete). D1–D6 still open, pending the user's DB redesign.

For the current schema, see the [migration-derived ERD](database-design.md).

Historical scope: `backend/schema.sql` (38 tables at review time) against the queries in `backend/src`. Plan only: nothing below is applied until the user approves it.

## Verdict
The model is sound (3NF, FKs, CHECKs, UUID keys, `updated_at` triggers). It will not scale as-is on the hot paths below, and more than half of it is unused.

## Findings (most important first)
1. **Bug: `getUserMetrics` queries a column that does not exist.** `userService.js:150` selects `date` from `user_daily_metrics`, but the column is `metric_date`. Postgres rejects the query, so `GET /api/users/metrics` returns 500. Fixed inside the refactor spec (001), not here.
2. **Lobby query does a correlated `COUNT(*)` for every public room on every call** (`roomService.getRoomLobby`): a LATERAL lookup of the open session, then a count of `session_participants WHERE left_at IS NULL`, then a sort by that count. There is no index for "open session of a room" nor for "open participants of a session". Cost grows with rooms × participants per request.
3. **Knowledge feed scans every message ever written** (`roomService.getKnowledgeFeed`): `room_messages LEFT JOIN message_reactions GROUP BY` over the whole table, with no time window, then a sort. This is O(all messages).
4. **No integrity guard for live state:** nothing stops two open sessions for one room (`room_sessions.ended_at IS NULL`), or the same user being an open participant twice in a session. Duplicates inflate the participant counts above.
5. **`room_messages.room_id` is nullable** although every room message belongs to a room.
6. **21 of 38 tables are not used by any code** (DMs, notifications, whiteboards, shared notes, invites, AI tables, event_logs, weekly/room metrics, contributions, connections, auth_accounts, topic_relations, pomodoro_participants). They are design-ahead for later insights. Harmless for speed, but they cost migrations and confuse agents.
7. **Prisma drift:** `prisma/schema.prisma` has 41 models (`room_focus_sessions`, `room_solutions`, `solution_votes` exist only there) and no code uses Prisma.
8. **Append-only tables will be the largest:** `room_messages`, `event_logs`, `activity_feed`, `whiteboard_events`. Fine now; at millions of rows they need time-based partitioning or retention.
9. Minor: `uuid_generate_v4()` (random UUIDs fragment B-tree indexes at scale; `gen_random_uuid()` is built in since PG13, UUIDv7 later); `notifications` has no partial index for unread.

## Proposed changes (each one a BE spec, in this order)
| # | Change | Why | Risk |
|---|---|---|---|
| D1 | `CREATE UNIQUE INDEX ... ON room_sessions(room_id) WHERE ended_at IS NULL` | one open session per room; makes the lobby LATERAL an index lookup | fails if duplicates already exist: clean them in the same migration |
| D2 | `CREATE UNIQUE INDEX ... ON session_participants(session_id, user_id) WHERE left_at IS NULL` | no double presence; index for the open-participant count | same as D1 |
| D3 | Live participant count from Redis (already used for room state) instead of `COUNT(*)`; DB stays the record | lobby cost stops depending on participants | code change in `roomService` + socket join/leave |
| D4 | Knowledge feed: limit to a window (e.g. last 7 days) + index `room_messages(created_at DESC) WHERE deleted_at IS NULL AND message_type IN ('ai','text')`; later a `reaction_count` column kept by trigger | feed becomes bounded | small behaviour change (older items drop out): user decides the window |
| D5 | `room_messages.room_id SET NOT NULL` | integrity | check no NULL rows first |
| D6 | Introduce versioned migrations (`backend/migrations/NNN-*.sql` + a tiny runner) instead of re-running `schema.sql` | `CREATE TABLE IF NOT EXISTS` never alters existing tables, so D1–D5 cannot ship safely otherwise | new folder, no new dependency |
| D7 | Delete `prisma/` and the Prisma dependencies (or adopt Prisma fully: pick one) | one source of truth | none if unused |
| D8 | Keep the unused tables but mark them "reserved" in `docs/database-design.md`; drop none now | they map to planned insights | none |
| Later | Partition `room_messages` / `event_logs` by month; UUIDv7 keys; unread index on `notifications` | only when row counts justify it | — |

Order: D6 first (needed by the rest), then D1+D2+D5 in one migration, then D3, D4, D7.
