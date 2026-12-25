# Database Design for Education Online

> **Status 2026-12-24:** `backend/migrations/` is the source of truth (17 application tables). Run `npm run db:migrate` from `backend/`. Spec 004 removed 21 tables no code used, along with Prisma. They are marked **[REMOVED]** below and kept only as reference for the redesign: whiteboards, whiteboard_events, user_weekly_summaries, user_contributions, user_connections, topic_relations, shared_notes, shared_note_revisions, room_invites, room_daily_metrics, pomodoro_participants, notifications, event_logs, direct_messages, direct_conversations, direct_conversation_members, auth_accounts, ai_user_insights, ai_stuck_signals, ai_room_summaries, ai_interactions. All AI features were removed too (spec 004/005).

## 1. What exists in the current UI

After reading the current frontend pages, these product domains already exist in the UI:

- `Landing.jsx`: brand story, AI co-pilot, realtime study rooms, pomodoro sync, global stats
- `Explore.jsx`: trending topics, active study rooms, room host, active learner count, live state
- `StudyRoom.jsx`: room header, participants, chat, collaborative notes/editor, AI insight, audio/video state
- `Profile.jsx`: user identity, skill graph, contributions, achievements, public stats
- `Dashboard.jsx`: weekly analytics, streaks, study hours, contribution metrics, AI report
- `Topbar.jsx` and `Sidebar.jsx`: search, notifications, user mini profile, navigation

That means the database should support 6 core areas:

1. Identity and user profile
2. Study rooms and realtime collaboration
3. Social and community layer
4. AI assistant and summaries
5. Progress, streaks, achievements
6. Analytics and recommendation data

## 2. Recommended architecture

### Primary data store

- `PostgreSQL` as the main relational database
- `Redis` for ephemeral realtime state:
  - online presence
  - active room participants
  - typing indicators
  - synchronized pomodoro countdown
  - temporary voice/video session state
- `Object storage` for files:
  - avatars
  - room attachments
  - whiteboard snapshots
  - exported AI reports

### Why this split

- Room membership, chat history, achievements, analytics summaries belong in PostgreSQL
- Fast-changing presence should not overload the primary DB
- Whiteboard/collab operations are often too high-frequency for normal relational writes

## 3. Core entities from the product

### Users

- One user has one public profile
- One user can join many rooms
- One user can have many skills, achievements, devices, notifications
- One user can send many messages and AI requests

### Rooms

- One room belongs to one host or creator
- One room can map to many topics
- One room can have many members and many live sessions
- One room contains chat, shared notes, pomodoro sessions, AI summaries

### Study sessions

- A room is persistent
- A session is a live occurrence inside that room
- Analytics should mostly be tracked at session level, not only at room level

## 4. Detailed schema

Below is the recommended relational schema.

---

## 4.1 Identity and access

### `users`

Main account table.

| column | type | note |
|---|---|---|
| id | uuid pk | user id |
| email | citext unique | login email |
| password_hash | text null | null if using OAuth only |
| status | varchar(20) | `active`, `pending`, `suspended`, `deleted` |
| onboarding_stage | varchar(30) | `new`, `profile_done`, `topics_done`, `completed` |
| last_seen_at | timestamptz | latest app activity |
| created_at | timestamptz | created time |
| updated_at | timestamptz | updated time |

### `user_profiles`

Public-facing identity for profile page.

| column | type | note |
|---|---|---|
| user_id | uuid pk fk users(id) | one-to-one |
| username | varchar(50) unique | public handle |
| display_name | varchar(100) | full name |
| avatar_url | text | profile image |
| bio | text | short goal or intro |
| headline | varchar(150) | like `Aspiring Backend Engineer 2026` |
| timezone | varchar(80) | user timezone; days of study and streak are counted in it (spec 026) |
| locale | varchar(20) | `vi-VN`, `en-US` |
| level | integer default 1 | gamified level |
| reputation_score | numeric(8,2) default 0 | trust or community score |
| visibility | varchar(20) | `public`, `friends`, `private` |
| created_at | timestamptz |  |
| updated_at | timestamptz |  |
| topic_ids | uuid[] | not null, default `{}`, at most 5, in the user's order (migration `0013_onboarding-and-reports.sql`) |
| study_level | varchar(20) null | `beginner`, `intermediate`, `advanced` (0013) |
| study_goal | varchar(300) null | (0013) |

### `auth_accounts` [REMOVED]

For Google/GitHub/login providers.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) | owner |
| provider | varchar(30) | `password`, `google`, `github` |
| provider_user_id | varchar(255) | provider subject id |
| access_token_encrypted | text null | optional |
| refresh_token_encrypted | text null | optional |
| created_at | timestamptz |  |
| updated_at | timestamptz |  |

### `user_settings`

| column | type | note |
|---|---|---|
| user_id | uuid pk fk users(id) |  |
| theme | varchar(20) | `dark`, `system` |
| allow_dm | boolean | DM permission |
| allow_room_invites | boolean | invite permission |
| focus_mode_auto_mute | boolean | used in study room |
| notification_preferences | jsonb | push/email/in-app rules |
| updated_at | timestamptz |  |

---

## 4.2 Taxonomy and learning graph

### `topics`

Supports explore filters and profile skills.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| slug | varchar(100) unique | `dsa`, `backend`, `ai-ml` |
| name | varchar(100) | display name |
| description | text |  |
| category | varchar(50) | `programming`, `science`, `language` |
| level_hint | varchar(20) null | `beginner`, `intermediate`, `advanced` |
| is_active | boolean |  |
| created_at | timestamptz |  |

### `topic_relations` [REMOVED]

For recommendations like BFS after DFS.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| source_topic_id | uuid fk topics(id) | prerequisite or similar |
| target_topic_id | uuid fk topics(id) | next topic |
| relation_type | varchar(30) | `prerequisite`, `related`, `advanced_from` |
| weight | numeric(5,2) | recommendation strength |

### `user_topic_progress`

Tracks personal mastery. `progress` replaces a user's rows on every refresh (spec 019b): one per primary topic of the rooms they studied in, with `total_minutes`, `sessions_joined` (different sessions) and `last_studied_at` measured from attendance. `proficiency_score` and `confidence_score` are never written and stay 0.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) |  |
| topic_id | uuid fk topics(id) |  |
| proficiency_score | numeric(5,2) | 0-100 |
| confidence_score | numeric(5,2) | self/AI inferred |
| total_minutes | integer | time spent |
| sessions_joined | integer | room count |
| last_studied_at | timestamptz |  |
| updated_at | timestamptz |  |

Unique key: `(user_id, topic_id)`

---

## 4.3 Rooms and membership

### `study_rooms`

Persistent room entity shown in Explore.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| host_user_id | uuid fk users(id) | creator/owner |
| title | varchar(160) | `DSA - Graph Algorithms` |
| slug | varchar(180) unique | public URL slug |
| description | text | room summary |
| room_type | varchar(30) | `focus`, `discussion`, `mixed`, `private`, `chill` (spec 025, migration `0012_rhythm.sql`) |
| difficulty_level | varchar(20) | `beginner`, `intermediate`, `advanced` |
| max_capacity | integer | room limit |
| visibility | varchar(20) | `public`, `private`, `unlisted` |
| status | varchar(20) | `active`, `paused`, `archived` |
| has_video | boolean |  |
| has_whiteboard | boolean |  |
| language_code | varchar(10) | `en`, `vi` |
| cover_image_url | text null | explore art |
| created_at | timestamptz |  |
| updated_at | timestamptz |  |

### `room_topics`

Many-to-many between rooms and topics.

| column | type | note |
|---|---|---|
| room_id | uuid fk study_rooms(id) |  |
| topic_id | uuid fk topics(id) |  |
| is_primary | boolean | main topic |

Primary key: `(room_id, topic_id)`

### `room_members`

Persistent membership.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) |  |
| user_id | uuid fk users(id) |  |
| role | varchar(20) | `host`, `moderator`, `member` |
| member_status | varchar(20) | `active`, `muted`, `banned`, `left` |
| joined_at | timestamptz | first joined |
| last_joined_at | timestamptz | most recent |
| notification_level | varchar(20) | `all`, `mentions`, `none` |

Unique key: `(room_id, user_id)`

### `room_invites` [REMOVED]

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) |  |
| inviter_user_id | uuid fk users(id) |  |
| invitee_user_id | uuid fk users(id) null | optional direct invite |
| invite_code | varchar(64) unique | shareable invite |
| expires_at | timestamptz |  |
| max_uses | integer null |  |
| used_count | integer default 0 |  |
| created_at | timestamptz |  |

---

## 4.4 Live room sessions

### `room_sessions`

Tracks each live session for analytics and presence history.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) |  |
| started_by_user_id | uuid fk users(id) |  |
| title | varchar(160) | optional session title |
| session_mode | varchar(20) | `focus`, `discussion`, `break`, `pairing` |
| phase | text | `PROBLEM` (default), `DISCUSSION`, `SOLUTION`, `SUMMARY` (spec 025, migration `0012_rhythm.sql`) |
| started_at | timestamptz |  |
| ended_at | timestamptz null | null while active |
| peak_participants | integer default 0 | updated by service |
| total_messages | integer default 0 | denormalized |
| total_focus_minutes | integer default 0 | denormalized |

### `session_participants`

Historical join/leave tracking.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| session_id | uuid fk room_sessions(id) |  |
| user_id | uuid fk users(id) |  |
| joined_at | timestamptz |  |
| left_at | timestamptz null |  |
| participation_role | varchar(20) | `viewer`, `speaker`, `host` |
| focus_minutes | integer default 0 |  |
| contribution_score | numeric(8,2) default 0 | derived from events |

### Presence note

Do not persist heartbeat updates directly here every few seconds.
Use Redis for live presence, then flush summarized intervals into `session_participants`.

### `session_goals`

1 to 3 goals per user per session (spec 023, migration `0010_session-goals.sql`).

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| session_id | uuid fk room_sessions(id) | not null, cascade |
| user_id | uuid fk users(id) | not null, cascade |
| position | smallint | 1 to 3 |
| body | varchar(200) | not null |
| is_done | boolean | not null, default false |
| first_done_at | timestamptz null | set on the first tick only |
| created_at | timestamptz | not null |

Unique `(session_id, user_id, position)`, deferrable initially deferred.

---

## 4.5 Realtime collaboration and room content

### `room_messages`

Core chat table for room page and future DM groups.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) | nullable if DM/group chat model is shared later |
| session_id | uuid fk room_sessions(id) null | tie message to a live session |
| sender_user_id | uuid fk users(id) |  |
| thread_root_message_id | uuid fk room_messages(id) null | thread support |
| message_type | varchar(20) | `text`, `system`, `file`, `summary` |
| body | text | message content |
| attachments | jsonb | file metadata |
| mentions | jsonb | mentioned user ids |
| is_edited | boolean |  |
| edited_at | timestamptz null |  |
| deleted_at | timestamptz null | soft delete |
| created_at | timestamptz |  |
| question_id | uuid fk questions(id) null | the message answers this question; set null on delete (migration `0011_questions.sql`) |

Indexes:

- `(question_id)` where `question_id` is not null
- `(room_id, created_at desc)`
- `(thread_root_message_id, created_at)`
- `(session_id, created_at)`

### `message_reactions`

Supports `👍 🤯 ❓`.

| column | type | note |
|---|---|---|
| message_id | uuid fk room_messages(id) |  |
| user_id | uuid fk users(id) |  |
| reaction_code | varchar(20) | emoji or enum |
| created_at | timestamptz |  |

Primary key: `(message_id, user_id, reaction_code)`

### `questions`

Questions asked in a session (spec 024, migration `0011_questions.sql`).

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) | not null, cascade |
| session_id | uuid fk room_sessions(id) | not null, cascade |
| author_user_id | uuid fk users(id) null | set null on delete; never sent for an anonymous question |
| body | varchar(1000) | not null |
| is_anonymous | boolean | not null, no default |
| accepted_message_id | uuid fk room_messages(id) null | set null on delete |
| created_at | timestamptz | not null |
| deleted_at | timestamptz null | soft delete (migration `0013_onboarding-and-reports.sql`) |

Indexes: `(session_id, created_at)`, `(author_user_id)`, `(accepted_message_id)`

### `question_votes`

| column | type | note |
|---|---|---|
| question_id | uuid fk questions(id) | cascade |
| user_id | uuid fk users(id) | cascade |
| created_at | timestamptz | not null |

Primary key: `(question_id, user_id)`

### `reports`

Abuse reports (spec 026, migration `0013_onboarding-and-reports.sql`).

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) | not null, cascade |
| reporter_user_id | uuid fk users(id) null | set null on delete; never sent |
| reported_user_id | uuid fk users(id) null | set null on delete; never sent for an anonymous question |
| target_type | varchar(20) | `message`, `question`, `user` |
| target_id | uuid | not null, no fk |
| reason | varchar(500) | not null |
| content | text null | copy of the text when reported; null for a user |
| is_anonymous | boolean | not null, default false |
| created_at | timestamptz | not null |

Unique: `(reporter_user_id, room_id, target_type, target_id)`. Index: `(room_id, created_at)`

### `shared_notes` [REMOVED]

Used by the center editor/collaborative notes area.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) |  |
| current_version | integer | incrementing version |
| title | varchar(160) |  |
| content_markdown | text | latest state |
| last_edited_by | uuid fk users(id) |  |
| created_at | timestamptz |  |
| updated_at | timestamptz |  |

### `shared_note_revisions` [REMOVED]

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| shared_note_id | uuid fk shared_notes(id) |  |
| version | integer |  |
| editor_user_id | uuid fk users(id) |  |
| content_markdown | text | revision snapshot |
| created_at | timestamptz |  |

Unique key: `(shared_note_id, version)`

### `whiteboards` [REMOVED]

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) |  |
| active_session_id | uuid fk room_sessions(id) null |  |
| title | varchar(160) |  |
| latest_snapshot_url | text null | stored in object storage |
| last_edited_by | uuid fk users(id) null |  |
| updated_at | timestamptz |  |

### `whiteboard_events` [REMOVED]

If you want replay/audit. For very high traffic, consider moving this to an event store instead of normal Postgres table.

| column | type | note |
|---|---|---|
| id | bigserial pk |  |
| whiteboard_id | uuid fk whiteboards(id) |  |
| user_id | uuid fk users(id) |  |
| event_type | varchar(30) | `draw`, `erase`, `move`, `text` |
| event_payload | jsonb | drawing payload |
| created_at | timestamptz |  |

---

## 4.6 Focus mode and pomodoro

### `pomodoro_cycles`

Synchronized cycles for room focus mode.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) |  |
| session_id | uuid fk room_sessions(id) null |  |
| started_by_user_id | uuid fk users(id) |  |
| cycle_type | varchar(20) | `focus`, `short_break`, `long_break` |
| duration_minutes | integer |  |
| started_at | timestamptz |  |
| ended_at | timestamptz null |  |
| sync_status | varchar(20) | `running`, `paused`, `completed`, `cancelled` |

### `pomodoro_participants` [REMOVED]

| column | type | note |
|---|---|---|
| pomodoro_cycle_id | uuid fk pomodoro_cycles(id) |  |
| user_id | uuid fk users(id) |  |
| joined_at | timestamptz |  |
| completed | boolean | whether user stayed through cycle |
| focus_score | numeric(5,2) | estimated focus quality |

Primary key: `(pomodoro_cycle_id, user_id)`

---

## 4.7 AI layer

### `ai_interactions` [REMOVED]

Any AI prompt/response inside room or dashboard.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) | requester |
| room_id | uuid fk study_rooms(id) null | if from room |
| session_id | uuid fk room_sessions(id) null | if from live session |
| interaction_type | varchar(30) | `hint`, `summary`, `facilitation`, `reply_suggestion`, `insight` |
| prompt_text | text | saved prompt |
| response_text | text | saved answer |
| source_context | jsonb | note/chat/session ids used |
| model_name | varchar(80) | provider model |
| token_input | integer | optional |
| token_output | integer | optional |
| latency_ms | integer | optional |
| created_at | timestamptz |  |

### `ai_room_summaries` [REMOVED]

Room/session summaries for the floating AI panel.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| room_id | uuid fk study_rooms(id) |  |
| session_id | uuid fk room_sessions(id) |  |
| generated_for_user_id | uuid fk users(id) null | personalized or global |
| summary_type | varchar(20) | `discussion`, `solution`, `meeting_notes` |
| summary_text | text | main summary |
| action_items | jsonb | extracted next steps |
| key_topics | jsonb | extracted topics |
| created_at | timestamptz |  |

### `ai_user_insights` [REMOVED]

For dashboard statements like improvement and suggested next topic.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) |  |
| insight_type | varchar(30) | `progress`, `recommendation`, `comparison`, `stuck_pattern` |
| title | varchar(160) | short headline |
| body | text | insight text |
| related_topic_id | uuid fk topics(id) null | optional |
| score | numeric(5,2) null | confidence or impact |
| valid_from | timestamptz |  |
| valid_to | timestamptz null | expiration |
| created_at | timestamptz |  |

### `ai_stuck_signals` [REMOVED]

Supports proactive messages like `You seem stuck on recursion`.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) |  |
| room_id | uuid fk study_rooms(id) |  |
| session_id | uuid fk room_sessions(id) |  |
| signal_source | varchar(30) | `editor`, `chat`, `timing`, `manual` |
| signal_payload | jsonb | evidence |
| detected_topic_id | uuid fk topics(id) null |  |
| severity | varchar(20) | `low`, `medium`, `high` |
| resolved_at | timestamptz null |  |
| created_at | timestamptz |  |

---

## 4.8 Social graph and messaging

### `user_connections` [REMOVED]

For follow/friend/social learning network.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| requester_user_id | uuid fk users(id) |  |
| addressee_user_id | uuid fk users(id) |  |
| connection_type | varchar(20) | `follow`, `friend`, `study_buddy` |
| status | varchar(20) | `pending`, `accepted`, `blocked` |
| created_at | timestamptz |  |
| responded_at | timestamptz null |  |

### `direct_conversations` [REMOVED]

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| conversation_type | varchar(20) | `dm`, `group` |
| created_by_user_id | uuid fk users(id) |  |
| created_at | timestamptz |  |

### `direct_conversation_members` [REMOVED]

| column | type | note |
|---|---|---|
| conversation_id | uuid fk direct_conversations(id) |  |
| user_id | uuid fk users(id) |  |
| joined_at | timestamptz |  |
| last_read_message_id | uuid null | read tracking |

Primary key: `(conversation_id, user_id)`

### `direct_messages` [REMOVED]

Same structure as room messages, but separated for clarity and scaling.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| conversation_id | uuid fk direct_conversations(id) |  |
| sender_user_id | uuid fk users(id) |  |
| thread_root_message_id | uuid fk direct_messages(id) null |  |
| message_type | varchar(20) | `text`, `system`, `ai`, `file` |
| body | text |  |
| attachments | jsonb |  |
| is_edited | boolean |  |
| created_at | timestamptz |  |
| edited_at | timestamptz null |  |
| deleted_at | timestamptz null |  |

---

## 4.9 Profile, contribution, achievements

### `user_contributions` [REMOVED]

Supports profile feed like article/tool/resource/guide.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) |  |
| contribution_type | varchar(30) | `article`, `tool`, `resource`, `guide`, `answer` |
| title | varchar(180) |  |
| description | text null |  |
| content_url | text null | external/internal |
| room_id | uuid fk study_rooms(id) null | if tied to room |
| topic_id | uuid fk topics(id) null |  |
| views_count | integer default 0 |  |
| saves_count | integer default 0 |  |
| created_at | timestamptz |  |

### `achievements`

Master achievement catalog. The rules live in `backend/src/modules/progress/policies/achievements.ts`; a missing row is inserted from them and an existing row is not changed (spec 019b).

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| code | varchar(50) unique | `dsa_grinder` |
| name | varchar(100) |  |
| description | text |  |
| icon_name | varchar(50) | frontend mapping |
| rarity | varchar(20) | `common`, `rare`, `epic` |
| condition_type | varchar(30) | `streak`, `hours`, `rooms`, `contributions` |
| condition_value | integer | threshold |
| created_at | timestamptz |  |

### `user_achievements`

Awarded by `progress` when a measured value reaches a rule's target, on joining, leaving or finishing a focus cycle, and by `npm run progress:rebuild`. Once each, never taken away; `context_data` is not written.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) |  |
| achievement_id | uuid fk achievements(id) |  |
| earned_at | timestamptz |  |
| context_data | jsonb | evidence |

Unique key: `(user_id, achievement_id)`

### `activity_feed`

Denormalized feed for profile/dashboard. `progress` writes the user's own rows (spec 019b): `session_studied` (one per session with at least 1 study minute, updated on return) and `achievement_earned`.

| column | type | note |
|---|---|---|
| id | bigserial pk |  |
| user_id | uuid fk users(id) | feed owner |
| actor_user_id | uuid fk users(id) | actor |
| activity_type | varchar(40) | `session_studied`, `achievement_earned` |
| entity_type | varchar(40) | `session`, `achievement` |
| entity_id | uuid | related id |
| summary | text | already-renderable text |
| metadata | jsonb |  |
| created_at | timestamptz |  |
| source_key | varchar(100) | nullable, `session:<id>` or `achievement:<code>` |

Unique key: `(user_id, source_key)`

---

## 4.10 Notifications and search

### `notifications` [REMOVED]

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) | receiver |
| notification_type | varchar(40) | `room_invite`, `mention`, `achievement`, `ai_tip` |
| title | varchar(160) |  |
| body | text |  |
| action_url | text null | deep link |
| payload | jsonb | extra data |
| is_read | boolean default false |  |
| created_at | timestamptz |  |
| read_at | timestamptz null |  |

### Search recommendation

For MVP, use PostgreSQL full-text search on:

- `study_rooms.title`
- `study_rooms.description`
- `topics.name`
- `user_profiles.username`
- `user_profiles.display_name`

Later, move to Elasticsearch/OpenSearch only if scale requires it.

---

## 4.11 Analytics and reporting

### `event_logs` [REMOVED]

Raw product events for analytics and recommendation engine.

| column | type | note |
|---|---|---|
| id | bigserial pk |  |
| user_id | uuid fk users(id) null | some events anonymous |
| session_id | uuid fk room_sessions(id) null |  |
| room_id | uuid fk study_rooms(id) null |  |
| event_name | varchar(80) | `room_joined`, `message_sent`, `focus_completed` |
| event_source | varchar(30) | `web`, `mobile`, `server`, `ai` |
| event_payload | jsonb | custom event data |
| occurred_at | timestamptz | event time |

Partition this table by month once traffic grows.

### `user_daily_metrics`

Pre-aggregated stats for dashboard. Computed by `progress` from `session_participants`, `pomodoro_cycles` and `pomodoro_segments`, one row per local day with study time in the user's time zone. `total_study_minutes`, `focus_minutes`, `rooms_joined` (different rooms studied in that day) and `streak_day_hit` (an attended focus cycle completed that day) are written; the other columns stay 0.

| column | type | note |
|---|---|---|
| user_id | uuid fk users(id) |  |
| metric_date | date |  |
| total_study_minutes | integer |  |
| focus_minutes | integer |  |
| collaboration_minutes | integer |  |
| rooms_joined | integer |  |
| messages_sent | integer |  |
| contributions_made | integer |  |
| topics_covered | integer |  |
| streak_day_hit | boolean | whether streak preserved |

Primary key: `(user_id, metric_date)`

### `user_weekly_summaries` [REMOVED]

Spotify Wrapped style output source.

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| user_id | uuid fk users(id) |  |
| week_start_date | date | monday-based |
| total_hours | numeric(6,2) |  |
| top_topic_id | uuid fk topics(id) null |  |
| best_session_id | uuid fk room_sessions(id) null |  |
| streak_at_week_end | integer |  |
| wrap_data | jsonb | graph and narrative payload |
| generated_at | timestamptz |  |

Unique key: `(user_id, week_start_date)`

### `room_daily_metrics` [REMOVED]

For trending rooms and discover ranking.

| column | type | note |
|---|---|---|
| room_id | uuid fk study_rooms(id) |  |
| metric_date | date |  |
| unique_participants | integer |  |
| peak_concurrency | integer |  |
| total_focus_minutes | integer |  |
| total_messages | integer |  |
| join_rate | numeric(8,2) |  |
| recommendation_score | numeric(8,2) | ranking input |

Primary key: `(room_id, metric_date)`

---

### `domain_events`

Events written in the same transaction as the data, handled later by the ticker (spec 019).

| column | type | note |
|---|---|---|
| id | bigint identity pk | handling order |
| type | text | |
| room_id | uuid | nullable, no fk |
| session_id | uuid | nullable, no fk |
| user_id | uuid | nullable, no fk |
| payload | jsonb | default `{}` |
| created_at | timestamptz | |
| processed_at | timestamptz | null while waiting |
| attempts | integer | not picked after 5 |
| last_error | text | |

## 5. Suggested enum values

To keep the schema clean, these values should be standardized in code or DB enums.

### Room/session statuses

- `room_type`: `focus`, `discussion`, `mixed`, `private`, `chill`
- `room_status`: `active`, `paused`, `archived`
- `session_mode`: `focus`, `discussion`, `break`, `pairing`

### User statuses

- `user_status`: `active`, `pending`, `suspended`, `deleted`
- `member_role`: `host`, `moderator`, `member`
- `member_status`: `active`, `muted`, `banned`, `left`

### Message types

- `text`
- `system`
- `file`
- `summary`

## 6. Data flow by page

### Landing page

Needs:

- aggregated global stats from `room_daily_metrics`, `users`, `room_sessions`
- featured/trending counts from `study_rooms`

### Explore page

Needs:

- `study_rooms`
- `room_topics`
- `topics`
- `room_daily_metrics`
- live counts from Redis presence layer

### Study room page

Needs:

- `study_rooms`
- `room_members`
- `room_sessions`
- `session_participants`
- `room_messages`
- `message_reactions`
- `shared_notes`
- `whiteboards`
- `pomodoro_cycles`
- `ai_interactions`
- Redis presence + typing state

### Profile page

Needs:

- `user_profiles`
- `user_topic_progress`
- `user_contributions`
- `user_achievements`
- `activity_feed`

### Dashboard page

Needs:

- `user_daily_metrics`
- `user_weekly_summaries`
- `ai_user_insights`
- `user_achievements`

## 7. MVP table priority

If you want to build incrementally, start in this order:

### Phase 1

- `users`
- `user_profiles`
- `topics`
- `study_rooms`
- `room_topics`
- `room_members`
- `room_sessions`
- `session_participants`
- `room_messages`
- `notifications`

### Phase 2

- `shared_notes`
- `pomodoro_cycles`
- `pomodoro_participants`
- `user_topic_progress`
- `event_logs`
- `user_daily_metrics`

### Phase 3

- `ai_interactions`
- `ai_room_summaries`
- `ai_user_insights`
- `user_contributions`
- `achievements`
- `user_achievements`
- `direct_conversations`
- `direct_messages`

## 8. Important implementation notes

### Do not store everything in one table

For this product, these should stay separate:

- persistent room membership vs live session participation
- room chat vs DM chat
- raw events vs aggregated metrics
- AI interactions vs AI insights

### Soft delete

Recommended for:

- `room_messages`
- `study_rooms`
- `user_contributions`
- `notifications`

### Auditability

Important actions should keep history:

- note revisions
- room session join/leave
- AI-generated summaries
- achievement grants

## 9. Final recommendation

If you want a practical production-ready starting point for this project:

- relational core: PostgreSQL
- realtime state: Redis
- auth: email/password + OAuth
- analytics: raw `event_logs` + scheduled aggregation into daily/weekly tables
- AI: store each interaction and generated insight separately
- room model: persistent room + live session split

This design matches the current UI and also supports the product direction you described:

- realtime study rooms
- AI learning assistant
- pomodoro focus sync
- profile and achievements
- dashboard and weekly wrap
- future messaging/social layer
