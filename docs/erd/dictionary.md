# PostgreSQL data dictionary

[Schema overview](../database-design.md)

Types and defaults come from PostgreSQL 17. A dash means no declared default. Constraint definitions include composite keys. Additional indexes and application triggers follow each table.

## achievements

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `code` | `character varying(50)` | No | — |
| `name` | `character varying(100)` | No | — |
| `description` | `text` | Yes | — |
| `icon_name` | `character varying(50)` | Yes | — |
| `rarity` | `character varying(20)` | Yes | — |
| `condition_type` | `character varying(30)` | Yes | — |
| `condition_value` | `integer` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |

```text
achievements_code_key  UNIQUE (code)
achievements_condition_type_check  CHECK (((condition_type IS NULL) OR ((condition_type)::text = ANY ((ARRAY['streak'::character varying, 'hours'::character varying, 'rooms'::character varying, 'contributions'::character varying, 'goals'::character varying])::text[]))))
achievements_condition_value_check  CHECK (((condition_value IS NULL) OR (condition_value >= 0)))
achievements_pkey  PRIMARY KEY (id)
achievements_rarity_check  CHECK (((rarity IS NULL) OR ((rarity)::text = ANY ((ARRAY['common'::character varying, 'rare'::character varying, 'epic'::character varying])::text[]))))
```

## activity_feed

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `bigint` | No | `nextval('activity_feed_id_seq'::regclass)` |
| `user_id` | `uuid` | No | — |
| `actor_user_id` | `uuid` | Yes | — |
| `activity_type` | `character varying(40)` | No | — |
| `entity_type` | `character varying(40)` | No | — |
| `entity_id` | `uuid` | Yes | — |
| `summary` | `text` | No | — |
| `metadata` | `jsonb` | No | `'{}'::jsonb` |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `source_key` | `character varying(100)` | Yes | — |

```text
activity_feed_actor_user_id_fkey  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
activity_feed_pkey  PRIMARY KEY (id)
activity_feed_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
activity_feed_user_id_source_key_key  UNIQUE (user_id, source_key)
CREATE INDEX idx_activity_feed_user_id_created_at ON public.activity_feed USING btree (user_id, created_at DESC)
```

## activity_sharing

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `kind` | `character varying(20)` | No | — |
| `since` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
activity_sharing_kind_check  CHECK (((kind)::text = ANY ((ARRAY['sessions'::character varying, 'goals'::character varying, 'achievements'::character varying, 'notes'::character varying])::text[])))
activity_sharing_pkey  PRIMARY KEY (user_id, kind)
activity_sharing_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
```

## admin_actions

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `actor_user_id` | `uuid` | Yes | — |
| `action` | `character varying(40)` | No | — |
| `target_type` | `character varying(20)` | No | — |
| `target_id` | `uuid` | Yes | — |
| `target_user_id` | `uuid` | Yes | — |
| `report_id` | `uuid` | Yes | — |
| `reason` | `character varying(500)` | No | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `expires_at` | `timestamp with time zone` | Yes | — |

```text
admin_actions_actor_user_id_fkey  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
admin_actions_pkey  PRIMARY KEY (id)
admin_actions_report_id_fkey  FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE SET NULL
admin_actions_target_user_id_fkey  FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE SET NULL
CREATE INDEX admin_actions_by_date ON public.admin_actions USING btree (created_at DESC, id DESC)
```

## board_answers

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `board_question_id` | `uuid` | No | — |
| `author_user_id` | `uuid` | Yes | — |
| `body` | `character varying(4000)` | No | — |
| `is_accepted` | `boolean` | No | `false` |
| `removed_at` | `timestamp with time zone` | Yes | — |
| `hidden_at` | `timestamp with time zone` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
board_answers_author_user_id_fkey  FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL
board_answers_board_question_id_author_user_id_key  UNIQUE (board_question_id, author_user_id)
board_answers_board_question_id_fkey  FOREIGN KEY (board_question_id) REFERENCES board_questions(id) ON DELETE CASCADE
board_answers_pkey  PRIMARY KEY (id)
CREATE UNIQUE INDEX board_answers_accepted ON public.board_answers USING btree (board_question_id) WHERE is_accepted
CREATE INDEX board_answers_author ON public.board_answers USING btree (author_user_id)
CREATE INDEX board_answers_newest ON public.board_answers USING btree (board_question_id, created_at DESC, id DESC)
```

## board_questions

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `question_id` | `uuid` | Yes | — |
| `author_user_id` | `uuid` | Yes | — |
| `is_anonymous` | `boolean` | No | — |
| `topic_id` | `uuid` | No | — |
| `body` | `character varying(1000)` | No | — |
| `hidden_at` | `timestamp with time zone` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
board_questions_author_user_id_fkey  FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL
board_questions_pkey  PRIMARY KEY (id)
board_questions_question_id_fkey  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE SET NULL
board_questions_question_id_key  UNIQUE (question_id)
board_questions_topic_id_fkey  FOREIGN KEY (topic_id) REFERENCES topics(id)
CREATE INDEX board_questions_author ON public.board_questions USING btree (author_user_id)
CREATE INDEX board_questions_newest ON public.board_questions USING btree (created_at DESC, id DESC)
CREATE INDEX board_questions_topic ON public.board_questions USING btree (topic_id, created_at DESC, id DESC)
```

## buddy_lists

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `next_at` | `timestamp with time zone` | No | — |

```text
buddy_lists_pkey  PRIMARY KEY (user_id)
buddy_lists_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
```

## buddy_suggestions

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `suggested_user_id` | `uuid` | No | — |
| `topic_ids` | `uuid[]` | No | — |
| `study_level` | `character varying(20)` | Yes | — |
| `day_part` | `character varying(20)` | Yes | — |
| `made_at` | `timestamp with time zone` | No | — |
| `dismissed_at` | `timestamp with time zone` | Yes | — |
| `position` | `smallint` | No | `0` |

```text
buddy_suggestions_pkey  PRIMARY KEY (user_id, suggested_user_id)
buddy_suggestions_suggested_user_id_fkey  FOREIGN KEY (suggested_user_id) REFERENCES users(id) ON DELETE CASCADE
buddy_suggestions_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX current_buddies ON public.buddy_suggestions USING btree (user_id, "position") WHERE (dismissed_at IS NULL)
CREATE INDEX suggested_people ON public.buddy_suggestions USING btree (suggested_user_id)
```

## desks

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `slots` | `text[]` | No | `ARRAY[NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text]` |
| `is_visible` | `boolean` | No | `false` |
| `surprises_on` | `boolean` | No | `true` |

```text
desks_pkey  PRIMARY KEY (user_id)
desks_slots_check  CHECK (((array_ndims(slots) = 1) AND (cardinality(slots) = 6)))
desks_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
```

## domain_events

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `bigint` | No | `GENERATED ALWAYS AS IDENTITY` |
| `type` | `text` | No | — |
| `room_id` | `uuid` | Yes | — |
| `session_id` | `uuid` | Yes | — |
| `user_id` | `uuid` | Yes | — |
| `payload` | `jsonb` | No | `'{}'::jsonb` |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `processed_at` | `timestamp with time zone` | Yes | — |
| `attempts` | `integer` | No | `0` |
| `last_error` | `text` | Yes | — |

```text
domain_events_pkey  PRIMARY KEY (id)
CREATE INDEX idx_domain_events_waiting ON public.domain_events USING btree (id) WHERE (processed_at IS NULL)
```

## friend_ranking

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `since` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
friend_ranking_pkey  PRIMARY KEY (user_id)
friend_ranking_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
```

## group_challenges

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `challenger_group_id` | `uuid` | No | — |
| `opponent_group_id` | `uuid` | No | — |
| `starts_at` | `timestamp with time zone` | No | — |
| `ends_at` | `timestamp with time zone` | No | — |
| `stopped_at` | `timestamp with time zone` | Yes | — |

```text
group_challenges_challenger_group_id_fkey  FOREIGN KEY (challenger_group_id) REFERENCES study_groups(id) ON DELETE CASCADE
group_challenges_check  CHECK ((challenger_group_id <> opponent_group_id))
group_challenges_opponent_group_id_fkey  FOREIGN KEY (opponent_group_id) REFERENCES study_groups(id) ON DELETE CASCADE
group_challenges_pkey  PRIMARY KEY (id)
CREATE INDEX group_challenges_by_challenger ON public.group_challenges USING btree (challenger_group_id, starts_at DESC)
CREATE INDEX group_challenges_by_opponent ON public.group_challenges USING btree (opponent_group_id, starts_at DESC)
```

## group_focus

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `cycle_id` | `uuid` | No | — |
| `group_id` | `uuid` | No | — |
| `started_at` | `timestamp with time zone` | No | — |
| `ended_at` | `timestamp with time zone` | No | — |
| `seconds` | `integer` | No | — |

```text
group_focus_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
group_focus_pkey  PRIMARY KEY (cycle_id)
group_focus_seconds_check  CHECK ((seconds > 0))
CREATE INDEX group_focus_by_group ON public.group_focus USING btree (group_id, ended_at)
```

## group_invitations

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `group_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `invited_by` | `uuid` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
group_invitations_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
group_invitations_invited_by_fkey  FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL
group_invitations_pkey  PRIMARY KEY (group_id, user_id)
group_invitations_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX group_invitations_by_user ON public.group_invitations USING btree (user_id)
```

## group_members

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `group_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `joined_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `role` | `character varying(20)` | No | `'member'::character varying` |

```text
group_members_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
group_members_pkey  PRIMARY KEY (group_id, user_id)
group_members_role_check  CHECK (((role)::text = ANY ((ARRAY['member'::character varying, 'moderator'::character varying])::text[])))
group_members_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX group_members_by_user ON public.group_members USING btree (user_id)
```

## group_weeks

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `group_id` | `uuid` | No | — |
| `week_start` | `date` | No | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
group_weeks_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
group_weeks_pkey  PRIMARY KEY (group_id, week_start)
```

## media_epochs

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `session_id` | `uuid` | No | — |
| `epoch` | `integer` | No | — |

```text
media_epochs_epoch_check  CHECK ((epoch > 0))
media_epochs_pkey  PRIMARY KEY (session_id)
media_epochs_session_id_fkey  FOREIGN KEY (session_id) REFERENCES room_sessions(id) ON DELETE CASCADE
```

## media_provider_participants

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `identity` | `uuid` | No | — |
| `room_name` | `uuid` | No | — |
| `retiring` | `boolean` | No | `false` |

```text
media_provider_participants_pkey  PRIMARY KEY (identity)
media_provider_participants_room_name_fkey  FOREIGN KEY (room_name) REFERENCES media_provider_rooms(name) ON DELETE CASCADE
```

## media_provider_rooms

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `name` | `uuid` | No | — |
| `room_id` | `uuid` | No | — |
| `session_id` | `uuid` | No | — |
| `kind` | `text` | No | — |
| `retiring` | `boolean` | No | `false` |
| `preview_revocation` | `boolean` | No | `false` |

```text
media_provider_rooms_kind_check  CHECK ((kind = ANY (ARRAY['main'::text, 'screen'::text])))
media_provider_rooms_pkey  PRIMARY KEY (name)
CREATE INDEX media_provider_rooms_room ON public.media_provider_rooms USING btree (room_id)
```

## message_mentions

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `message_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |

```text
message_mentions_message_id_fkey  FOREIGN KEY (message_id) REFERENCES room_messages(id) ON DELETE CASCADE
message_mentions_pkey  PRIMARY KEY (message_id, user_id)
message_mentions_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX message_mentions_user ON public.message_mentions USING btree (user_id)
```

## message_reactions

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `message_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `reaction_code` | `character varying(20)` | No | — |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |

```text
message_reactions_message_id_fkey  FOREIGN KEY (message_id) REFERENCES room_messages(id) ON DELETE CASCADE
message_reactions_pkey  PRIMARY KEY (message_id, user_id, reaction_code)
message_reactions_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
```

## notes

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `owner_user_id` | `uuid` | No | — |
| `message_id` | `uuid` | No | — |
| `is_shared` | `boolean` | No | `false` |
| `public_status` | `character varying(10)` | No | `'none'::character varying` |
| `public_at` | `timestamp with time zone` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `post_id` | `uuid` | Yes | — |

```text
notes_message_id_fkey  FOREIGN KEY (message_id) REFERENCES room_messages(id) ON DELETE CASCADE
notes_owner_user_id_fkey  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
notes_owner_user_id_message_id_key  UNIQUE (owner_user_id, message_id)
notes_pkey  PRIMARY KEY (id)
notes_post_id_fkey  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE SET NULL
notes_public_status_check  CHECK (((public_status)::text = ANY ((ARRAY['none'::character varying, 'asked'::character varying, 'agreed'::character varying, 'declined'::character varying])::text[])))
CREATE INDEX notes_message ON public.notes USING btree (message_id)
CREATE INDEX notes_post ON public.notes USING btree (post_id) WHERE (post_id IS NOT NULL)
CREATE INDEX notes_public_newest ON public.notes USING btree (public_at DESC, id DESC) WHERE ((public_status)::text = 'agreed'::text)
```

## notifications

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `user_id` | `uuid` | No | — |
| `type` | `character varying(40)` | No | — |
| `actor_user_id` | `uuid` | Yes | — |
| `room_id` | `uuid` | Yes | — |
| `group_id` | `uuid` | Yes | — |
| `message_id` | `uuid` | Yes | — |
| `question_id` | `uuid` | Yes | — |
| `source_key` | `character varying(120)` | No | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `read_at` | `timestamp with time zone` | Yes | — |
| `note_id` | `uuid` | Yes | — |
| `board_question_id` | `uuid` | Yes | — |

```text
notifications_actor_user_id_fkey  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
notifications_board_question_id_fkey  FOREIGN KEY (board_question_id) REFERENCES board_questions(id) ON DELETE CASCADE
notifications_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
notifications_message_id_fkey  FOREIGN KEY (message_id) REFERENCES room_messages(id) ON DELETE CASCADE
notifications_note_id_fkey  FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
notifications_pkey  PRIMARY KEY (id)
notifications_question_id_fkey  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
notifications_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
notifications_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
notifications_user_id_source_key_key  UNIQUE (user_id, source_key)
CREATE INDEX notifications_user_newest ON public.notifications USING btree (user_id, created_at DESC, id DESC)
CREATE INDEX notifications_user_unread ON public.notifications USING btree (user_id) WHERE (read_at IS NULL)
```

## pomodoro_cycles

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `room_id` | `uuid` | No | — |
| `session_id` | `uuid` | Yes | — |
| `started_by_user_id` | `uuid` | Yes | — |
| `cycle_type` | `character varying(20)` | No | — |
| `duration_minutes` | `integer` | No | — |
| `started_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `ended_at` | `timestamp with time zone` | Yes | — |
| `sync_status` | `character varying(20)` | No | `'running'::character varying` |
| `ends_at` | `timestamp with time zone` | Yes | — |
| `remaining_ms` | `integer` | Yes | — |

```text
pomodoro_cycles_check  CHECK (((ended_at IS NULL) OR (ended_at >= started_at)))
pomodoro_cycles_check1  CHECK ((((sync_status)::text <> 'running'::text) OR ((ends_at IS NOT NULL) AND (remaining_ms IS NULL))))
pomodoro_cycles_check2  CHECK ((((sync_status)::text <> 'paused'::text) OR ((remaining_ms IS NOT NULL) AND (ends_at IS NULL))))
pomodoro_cycles_cycle_type_check  CHECK (((cycle_type)::text = ANY ((ARRAY['focus'::character varying, 'short_break'::character varying, 'long_break'::character varying])::text[])))
pomodoro_cycles_duration_minutes_check  CHECK ((duration_minutes > 0))
pomodoro_cycles_pkey  PRIMARY KEY (id)
pomodoro_cycles_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
pomodoro_cycles_session_id_fkey  FOREIGN KEY (session_id) REFERENCES room_sessions(id) ON DELETE SET NULL
pomodoro_cycles_started_by_user_id_fkey  FOREIGN KEY (started_by_user_id) REFERENCES users(id) ON DELETE SET NULL
pomodoro_cycles_sync_status_check  CHECK (((sync_status)::text = ANY ((ARRAY['running'::character varying, 'paused'::character varying, 'completed'::character varying, 'cancelled'::character varying])::text[])))
CREATE INDEX idx_pomodoro_cycles_due ON public.pomodoro_cycles USING btree (ends_at) WHERE ((sync_status)::text = 'running'::text)
CREATE INDEX idx_pomodoro_cycles_room_id_started_at ON public.pomodoro_cycles USING btree (room_id, started_at DESC)
CREATE INDEX idx_pomodoro_cycles_session ON public.pomodoro_cycles USING btree (session_id)
CREATE UNIQUE INDEX uq_pomodoro_cycles_live ON public.pomodoro_cycles USING btree (room_id) WHERE ((sync_status)::text = ANY ((ARRAY['running'::character varying, 'paused'::character varying])::text[]))
```

## pomodoro_segments

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `cycle_id` | `uuid` | No | — |
| `started_at` | `timestamp with time zone` | No | — |
| `ended_at` | `timestamp with time zone` | Yes | — |

```text
pomodoro_segments_check  CHECK ((ended_at >= started_at))
pomodoro_segments_cycle_id_fkey  FOREIGN KEY (cycle_id) REFERENCES pomodoro_cycles(id) ON DELETE CASCADE
pomodoro_segments_pkey  PRIMARY KEY (id)
CREATE INDEX idx_pomodoro_segments_cycle ON public.pomodoro_segments USING btree (cycle_id)
CREATE UNIQUE INDEX uq_pomodoro_segments_open ON public.pomodoro_segments USING btree (cycle_id) WHERE (ended_at IS NULL)
```

## post_marks

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `post_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `is_counted` | `boolean` | No | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
post_marks_pkey  PRIMARY KEY (post_id, user_id)
post_marks_post_id_fkey  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
post_marks_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX post_marks_user ON public.post_marks USING btree (user_id)
```

## posts

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `author_user_id` | `uuid` | No | — |
| `title` | `character varying(120)` | No | — |
| `body` | `character varying(10000)` | No | — |
| `version` | `integer` | No | `1` |
| `published_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `edited_at` | `timestamp with time zone` | Yes | — |
| `hidden_at` | `timestamp with time zone` | Yes | — |

```text
posts_author_user_id_fkey  FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE CASCADE
posts_pkey  PRIMARY KEY (id)
CREATE INDEX posts_author ON public.posts USING btree (author_user_id, published_at DESC, id DESC)
CREATE INDEX posts_newest ON public.posts USING btree (published_at DESC, id DESC)
```

## question_votes

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `question_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
question_votes_pkey  PRIMARY KEY (question_id, user_id)
question_votes_question_id_fkey  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
question_votes_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
```

## questions

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `room_id` | `uuid` | No | — |
| `session_id` | `uuid` | No | — |
| `author_user_id` | `uuid` | Yes | — |
| `body` | `character varying(1000)` | No | — |
| `is_anonymous` | `boolean` | No | — |
| `accepted_message_id` | `uuid` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `deleted_at` | `timestamp with time zone` | Yes | — |
| `hidden_at` | `timestamp with time zone` | Yes | — |

```text
questions_accepted_message_id_fkey  FOREIGN KEY (accepted_message_id) REFERENCES room_messages(id) ON DELETE SET NULL
questions_author_user_id_fkey  FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL
questions_check  CHECK (((hidden_at IS NULL) OR (deleted_at IS NOT NULL)))
questions_pkey  PRIMARY KEY (id)
questions_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
questions_session_id_fkey  FOREIGN KEY (session_id) REFERENCES room_sessions(id) ON DELETE CASCADE
CREATE INDEX questions_by_accepted_message ON public.questions USING btree (accepted_message_id)
CREATE INDEX questions_by_author ON public.questions USING btree (author_user_id)
CREATE INDEX questions_by_session ON public.questions USING btree (session_id, created_at)
```

## reports

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `room_id` | `uuid` | Yes | — |
| `reporter_user_id` | `uuid` | Yes | — |
| `reported_user_id` | `uuid` | Yes | — |
| `target_type` | `character varying(20)` | No | — |
| `target_id` | `uuid` | No | — |
| `reason` | `character varying(500)` | No | — |
| `content` | `text` | Yes | — |
| `is_anonymous` | `boolean` | No | `false` |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `status` | `character varying(20)` | No | `'open'::character varying` |
| `handled_by` | `uuid` | Yes | — |
| `handled_at` | `timestamp with time zone` | Yes | — |
| `note` | `character varying(500)` | Yes | — |
| `group_id` | `uuid` | Yes | — |
| `is_counted` | `boolean` | No | `false` |

```text
report_place  CHECK (((((target_type)::text = ANY ((ARRAY['board_question'::character varying, 'board_answer'::character varying, 'post'::character varying])::text[])) AND (num_nonnulls(room_id, group_id) = 0)) OR (((target_type)::text = ANY ((ARRAY['message'::character varying, 'question'::character varying, 'user'::character varying])::text[])) AND (num_nonnulls(room_id, group_id) = 1))))
reports_check  CHECK (((handled_at IS NULL) = ((status)::text = 'open'::text)))
reports_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
reports_handled_by_fkey  FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
reports_pkey  PRIMARY KEY (id)
reports_reported_user_id_fkey  FOREIGN KEY (reported_user_id) REFERENCES users(id) ON DELETE SET NULL
reports_reporter_user_id_fkey  FOREIGN KEY (reporter_user_id) REFERENCES users(id) ON DELETE SET NULL
reports_reporter_user_id_group_id_target_type_target_id_key  UNIQUE (reporter_user_id, group_id, target_type, target_id)
reports_reporter_user_id_room_id_target_type_target_id_key  UNIQUE (reporter_user_id, room_id, target_type, target_id)
reports_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
reports_status_check  CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'resolved'::character varying, 'dismissed'::character varying])::text[])))
CREATE UNIQUE INDEX board_report_once ON public.reports USING btree (reporter_user_id, target_type, target_id) WHERE ((target_type)::text = ANY ((ARRAY['board_question'::character varying, 'board_answer'::character varying, 'post'::character varying])::text[]))
CREATE INDEX counted_reports ON public.reports USING btree (target_type, target_id) WHERE is_counted
CREATE INDEX group_reports ON public.reports USING btree (group_id) WHERE (group_id IS NOT NULL)
CREATE INDEX reported_people ON public.reports USING btree (reported_user_id) WHERE (NOT is_anonymous)
CREATE INDEX reports_by_room ON public.reports USING btree (room_id, created_at)
CREATE INDEX reports_by_status ON public.reports USING btree (status, created_at DESC, id DESC)
```

## room_invites

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `room_id` | `uuid` | No | — |
| `code` | `text` | No | — |
| `created_by` | `uuid` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `statement_timestamp()` |
| `expires_at` | `timestamp with time zone` | No | — |
| `revoked_at` | `timestamp with time zone` | Yes | — |

```text
room_invites_code_key  UNIQUE (code)
room_invites_created_by_fkey  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
room_invites_pkey  PRIMARY KEY (id)
room_invites_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
CREATE INDEX idx_room_invites_room_id ON public.room_invites USING btree (room_id)
```

## room_members

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `room_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `role` | `character varying(20)` | No | `'member'::character varying` |
| `member_status` | `character varying(20)` | No | `'active'::character varying` |
| `joined_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `last_joined_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `notification_level` | `character varying(20)` | No | `'all'::character varying` |

```text
room_members_member_status_check  CHECK (((member_status)::text = ANY ((ARRAY['active'::character varying, 'muted'::character varying, 'banned'::character varying, 'left'::character varying])::text[])))
room_members_notification_level_check  CHECK (((notification_level)::text = ANY ((ARRAY['all'::character varying, 'mentions'::character varying, 'none'::character varying])::text[])))
room_members_pkey  PRIMARY KEY (id)
room_members_role_check  CHECK (((role)::text = ANY ((ARRAY['host'::character varying, 'moderator'::character varying, 'member'::character varying])::text[])))
room_members_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
room_members_room_id_user_id_key  UNIQUE (room_id, user_id)
room_members_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX idx_room_members_room_id ON public.room_members USING btree (room_id)
CREATE INDEX idx_room_members_user_id ON public.room_members USING btree (user_id)
```

## room_messages

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `room_id` | `uuid` | Yes | — |
| `session_id` | `uuid` | Yes | — |
| `sender_user_id` | `uuid` | Yes | — |
| `thread_root_message_id` | `uuid` | Yes | — |
| `message_type` | `character varying(20)` | No | `'text'::character varying` |
| `body` | `text` | Yes | — |
| `attachments` | `jsonb` | No | `'[]'::jsonb` |
| `mentions` | `jsonb` | No | `'[]'::jsonb` |
| `is_edited` | `boolean` | No | `false` |
| `edited_at` | `timestamp with time zone` | Yes | — |
| `deleted_at` | `timestamp with time zone` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `client_message_id` | `uuid` | Yes | — |
| `question_id` | `uuid` | Yes | — |
| `hidden_at` | `timestamp with time zone` | Yes | — |
| `group_id` | `uuid` | Yes | — |

```text
message_place  CHECK ((num_nonnulls(room_id, group_id) = 1))
room_messages_check  CHECK (((hidden_at IS NULL) OR (deleted_at IS NOT NULL)))
room_messages_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
room_messages_message_type_check  CHECK (((message_type)::text = ANY ((ARRAY['text'::character varying, 'system'::character varying, 'file'::character varying, 'summary'::character varying])::text[])))
room_messages_pkey  PRIMARY KEY (id)
room_messages_question_id_fkey  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE SET NULL
room_messages_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
room_messages_sender_user_id_fkey  FOREIGN KEY (sender_user_id) REFERENCES users(id) ON DELETE SET NULL
room_messages_session_id_fkey  FOREIGN KEY (session_id) REFERENCES room_sessions(id) ON DELETE SET NULL
room_messages_thread_root_message_id_fkey  FOREIGN KEY (thread_root_message_id) REFERENCES room_messages(id) ON DELETE SET NULL
CREATE INDEX answers_by_question ON public.room_messages USING btree (question_id) WHERE (question_id IS NOT NULL)
CREATE INDEX group_message_page ON public.room_messages USING btree (group_id, created_at DESC, id DESC) WHERE (group_id IS NOT NULL)
CREATE UNIQUE INDEX idx_room_messages_client_id ON public.room_messages USING btree (sender_user_id, client_message_id) WHERE (client_message_id IS NOT NULL)
CREATE INDEX idx_room_messages_room_created_at ON public.room_messages USING btree (room_id, created_at DESC)
CREATE INDEX idx_room_messages_session_created_at ON public.room_messages USING btree (session_id, created_at)
CREATE INDEX idx_room_messages_thread_created_at ON public.room_messages USING btree (thread_root_message_id, created_at)
```

## room_sessions

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `room_id` | `uuid` | No | — |
| `started_by_user_id` | `uuid` | Yes | — |
| `title` | `character varying(160)` | Yes | — |
| `session_mode` | `character varying(20)` | No | `'focus'::character varying` |
| `started_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `ended_at` | `timestamp with time zone` | Yes | — |
| `peak_participants` | `integer` | No | `0` |
| `total_messages` | `integer` | No | `0` |
| `total_focus_minutes` | `integer` | No | `0` |
| `phase` | `text` | No | `'PROBLEM'::text` |

```text
room_sessions_check  CHECK (((ended_at IS NULL) OR (ended_at >= started_at)))
room_sessions_peak_participants_check  CHECK ((peak_participants >= 0))
room_sessions_phase_check  CHECK ((phase = ANY (ARRAY['PROBLEM'::text, 'DISCUSSION'::text, 'SOLUTION'::text, 'SUMMARY'::text])))
room_sessions_pkey  PRIMARY KEY (id)
room_sessions_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
room_sessions_session_mode_check  CHECK (((session_mode)::text = ANY ((ARRAY['focus'::character varying, 'discussion'::character varying, 'break'::character varying, 'pairing'::character varying])::text[])))
room_sessions_started_by_user_id_fkey  FOREIGN KEY (started_by_user_id) REFERENCES users(id) ON DELETE SET NULL
room_sessions_total_focus_minutes_check  CHECK ((total_focus_minutes >= 0))
room_sessions_total_messages_check  CHECK ((total_messages >= 0))
CREATE INDEX idx_room_sessions_room_id_started_at ON public.room_sessions USING btree (room_id, started_at DESC)
CREATE UNIQUE INDEX uq_room_sessions_open ON public.room_sessions USING btree (room_id) WHERE (ended_at IS NULL)
```

## room_topics

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `room_id` | `uuid` | No | — |
| `topic_id` | `uuid` | No | — |
| `is_primary` | `boolean` | No | `false` |

```text
room_topics_pkey  PRIMARY KEY (room_id, topic_id)
room_topics_room_id_fkey  FOREIGN KEY (room_id) REFERENCES study_rooms(id) ON DELETE CASCADE
room_topics_topic_id_fkey  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
```

## session_goals

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `session_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `position` | `smallint` | No | — |
| `body` | `character varying(200)` | No | — |
| `is_done` | `boolean` | No | `false` |
| `first_done_at` | `timestamp with time zone` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
session_goals_pkey  PRIMARY KEY (id)
session_goals_position_check  CHECK ((("position" >= 1) AND ("position" <= 3)))
session_goals_session_id_fkey  FOREIGN KEY (session_id) REFERENCES room_sessions(id) ON DELETE CASCADE
session_goals_session_id_user_id_position_key  UNIQUE (session_id, user_id, "position") DEFERRABLE INITIALLY DEFERRED
session_goals_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX reached_goals ON public.session_goals USING btree (user_id, first_done_at) WHERE is_done
```

## session_participants

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `session_id` | `uuid` | No | — |
| `user_id` | `uuid` | No | — |
| `joined_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `left_at` | `timestamp with time zone` | Yes | — |
| `participation_role` | `character varying(20)` | No | `'viewer'::character varying` |
| `focus_minutes` | `integer` | No | `0` |
| `contribution_score` | `numeric(8,2)` | No | `0` |
| `last_seen_at` | `timestamp with time zone` | No | `now()` |

```text
session_participants_check  CHECK (((left_at IS NULL) OR (left_at >= joined_at)))
session_participants_focus_minutes_check  CHECK ((focus_minutes >= 0))
session_participants_participation_role_check  CHECK (((participation_role)::text = ANY ((ARRAY['viewer'::character varying, 'speaker'::character varying, 'host'::character varying])::text[])))
session_participants_pkey  PRIMARY KEY (id)
session_participants_session_id_fkey  FOREIGN KEY (session_id) REFERENCES room_sessions(id) ON DELETE CASCADE
session_participants_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX idx_session_participants_session_id ON public.session_participants USING btree (session_id)
CREATE INDEX idx_session_participants_user_id ON public.session_participants USING btree (user_id)
CREATE UNIQUE INDEX uq_session_participants_open ON public.session_participants USING btree (session_id, user_id) WHERE (left_at IS NULL)
```

## share_links

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `code` | `character varying(22)` | No | — |
| `user_id` | `uuid` | No | — |
| `show_name` | `boolean` | No | — |
| `badge_codes` | `text[]` | No | — |
| `study_minutes` | `integer` | Yes | — |
| `focus_minutes` | `integer` | Yes | — |
| `streak_days` | `integer` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
share_links_pkey  PRIMARY KEY (code)
share_links_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX share_links_by_user ON public.share_links USING btree (user_id, created_at DESC)
```

## study_groups

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `name` | `character varying(60)` | No | — |
| `icon` | `character varying(20)` | No | — |
| `color` | `character varying(20)` | No | — |
| `time_zone` | `character varying(80)` | No | — |
| `owner_user_id` | `uuid` | No | — |
| `invite_code` | `text` | Yes | — |
| `invite_expires_at` | `timestamp with time zone` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `weekly_goal_minutes` | `integer` | Yes | — |
| `challenge_code` | `text` | Yes | — |
| `challenge_expires_at` | `timestamp with time zone` | Yes | — |

```text
study_groups_challenge_code_key  UNIQUE (challenge_code)
study_groups_invite_code_key  UNIQUE (invite_code)
study_groups_owner_user_id_fkey  FOREIGN KEY (owner_user_id) REFERENCES users(id)
study_groups_pkey  PRIMARY KEY (id)
```

## study_plans

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `version` | `bigint` | No | — |
| `items` | `json` | No | — |
| `current_id` | `uuid` | Yes | — |

```text
study_plans_pkey  PRIMARY KEY (user_id)
study_plans_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
study_plans_version_check  CHECK (((version >= 1) AND (version <= '9007199254740991'::bigint)))
```

## study_rooms

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `host_user_id` | `uuid` | Yes | — |
| `title` | `character varying(160)` | No | — |
| `slug` | `character varying(180)` | No | — |
| `description` | `text` | Yes | — |
| `room_type` | `character varying(30)` | No | `'focus'::character varying` |
| `difficulty_level` | `character varying(20)` | Yes | — |
| `max_capacity` | `integer` | No | `10` |
| `visibility` | `character varying(20)` | No | `'public'::character varying` |
| `status` | `character varying(20)` | No | `'active'::character varying` |
| `has_video` | `boolean` | No | `true` |
| `has_whiteboard` | `boolean` | No | `true` |
| `language_code` | `character varying(10)` | No | `'en'::character varying` |
| `cover_image_url` | `text` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `updated_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `group_id` | `uuid` | Yes | — |
| `preview_enabled` | `boolean` | No | `true` |
| `preview_revision` | `integer` | No | `0` |

```text
study_rooms_difficulty_level_check  CHECK (((difficulty_level IS NULL) OR ((difficulty_level)::text = ANY ((ARRAY['beginner'::character varying, 'intermediate'::character varying, 'advanced'::character varying])::text[]))))
study_rooms_group_id_fkey  FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE SET NULL
study_rooms_group_is_private  CHECK (((group_id IS NULL) OR ((visibility)::text = 'private'::text)))
study_rooms_host_user_id_fkey  FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE SET NULL
study_rooms_max_capacity_check  CHECK ((max_capacity > 0))
study_rooms_pkey  PRIMARY KEY (id)
study_rooms_preview_revision_check  CHECK ((preview_revision >= 0))
study_rooms_room_type_check  CHECK (((room_type)::text = ANY ((ARRAY['focus'::character varying, 'discussion'::character varying, 'mixed'::character varying, 'private'::character varying, 'chill'::character varying])::text[])))
study_rooms_slug_key  UNIQUE (slug)
study_rooms_status_check  CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'paused'::character varying, 'archived'::character varying])::text[])))
study_rooms_visibility_check  CHECK (((visibility)::text = ANY ((ARRAY['public'::character varying, 'private'::character varying, 'unlisted'::character varying])::text[])))
CREATE INDEX idx_study_rooms_host_user_id ON public.study_rooms USING btree (host_user_id)
CREATE INDEX idx_study_rooms_status_visibility ON public.study_rooms USING btree (status, visibility)
CREATE INDEX study_rooms_by_group ON public.study_rooms USING btree (group_id) WHERE (group_id IS NOT NULL)
CREATE UNIQUE INDEX study_rooms_one_active_per_group ON public.study_rooms USING btree (group_id) WHERE ((status)::text = 'active'::text)
CREATE TRIGGER room_preview_revision BEFORE UPDATE OF preview_enabled, visibility ON public.study_rooms FOR EACH ROW EXECUTE FUNCTION revise_room_preview()
CREATE TRIGGER trg_study_rooms_set_updated_at BEFORE UPDATE ON public.study_rooms FOR EACH ROW EXECUTE FUNCTION set_updated_at()
```

## surprise_draws

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `day` | `date` | No | — |
| `item_key` | `character varying(40)` | Yes | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |

```text
surprise_draws_pkey  PRIMARY KEY (user_id, day)
surprise_draws_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE UNIQUE INDEX surprise_draws_item ON public.surprise_draws USING btree (user_id, item_key) WHERE (item_key IS NOT NULL)
```

## topics

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `slug` | `character varying(100)` | No | — |
| `name` | `character varying(100)` | No | — |
| `description` | `text` | Yes | — |
| `category` | `character varying(50)` | Yes | — |
| `level_hint` | `character varying(20)` | Yes | — |
| `is_active` | `boolean` | No | `true` |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |

```text
topics_level_hint_check  CHECK (((level_hint IS NULL) OR ((level_hint)::text = ANY ((ARRAY['beginner'::character varying, 'intermediate'::character varying, 'advanced'::character varying])::text[]))))
topics_pkey  PRIMARY KEY (id)
topics_slug_key  UNIQUE (slug)
CREATE INDEX idx_topics_name ON public.topics USING btree (name)
```

## user_achievements

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `user_id` | `uuid` | No | — |
| `achievement_id` | `uuid` | No | — |
| `earned_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `context_data` | `jsonb` | No | `'{}'::jsonb` |

```text
user_achievements_achievement_id_fkey  FOREIGN KEY (achievement_id) REFERENCES achievements(id) ON DELETE CASCADE
user_achievements_pkey  PRIMARY KEY (id)
user_achievements_user_id_achievement_id_key  UNIQUE (user_id, achievement_id)
user_achievements_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
```

## user_daily_metrics

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `metric_date` | `date` | No | — |
| `total_study_minutes` | `integer` | No | `0` |
| `focus_minutes` | `integer` | No | `0` |
| `collaboration_minutes` | `integer` | No | `0` |
| `rooms_joined` | `integer` | No | `0` |
| `messages_sent` | `integer` | No | `0` |
| `contributions_made` | `integer` | No | `0` |
| `topics_covered` | `integer` | No | `0` |
| `streak_day_hit` | `boolean` | No | `false` |

```text
user_daily_metrics_collaboration_minutes_check  CHECK ((collaboration_minutes >= 0))
user_daily_metrics_contributions_made_check  CHECK ((contributions_made >= 0))
user_daily_metrics_focus_minutes_check  CHECK ((focus_minutes >= 0))
user_daily_metrics_messages_sent_check  CHECK ((messages_sent >= 0))
user_daily_metrics_pkey  PRIMARY KEY (user_id, metric_date)
user_daily_metrics_rooms_joined_check  CHECK ((rooms_joined >= 0))
user_daily_metrics_topics_covered_check  CHECK ((topics_covered >= 0))
user_daily_metrics_total_study_minutes_check  CHECK ((total_study_minutes >= 0))
user_daily_metrics_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE INDEX idx_user_daily_metrics_date ON public.user_daily_metrics USING btree (metric_date)
```

## user_follows

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `follower_user_id` | `uuid` | No | — |
| `followed_user_id` | `uuid` | No | — |
| `created_at` | `timestamp with time zone` | No | `clock_timestamp()` |
| `removed_at` | `timestamp with time zone` | Yes | — |

```text
user_follows_check  CHECK ((follower_user_id <> followed_user_id))
user_follows_followed_user_id_fkey  FOREIGN KEY (followed_user_id) REFERENCES users(id) ON DELETE CASCADE
user_follows_follower_user_id_fkey  FOREIGN KEY (follower_user_id) REFERENCES users(id) ON DELETE CASCADE
user_follows_pkey  PRIMARY KEY (follower_user_id, followed_user_id)
CREATE INDEX followers_by_time ON public.user_follows USING btree (followed_user_id, created_at DESC)
```

## user_profiles

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `username` | `character varying(50)` | No | — |
| `display_name` | `character varying(100)` | Yes | — |
| `avatar_url` | `text` | Yes | — |
| `bio` | `text` | Yes | — |
| `headline` | `character varying(150)` | Yes | — |
| `timezone` | `character varying(80)` | Yes | — |
| `locale` | `character varying(20)` | Yes | — |
| `level` | `integer` | No | `1` |
| `reputation_score` | `numeric(8,2)` | No | `0` |
| `visibility` | `character varying(20)` | No | `'public'::character varying` |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `updated_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `topic_ids` | `uuid[]` | No | `'{}'::uuid[]` |
| `study_level` | `character varying(20)` | Yes | — |
| `study_goal` | `character varying(300)` | Yes | — |
| `suggest_since` | `timestamp with time zone` | Yes | — |

```text
user_profiles_level_check  CHECK ((level >= 1))
user_profiles_pkey  PRIMARY KEY (user_id)
user_profiles_study_level_check  CHECK (((study_level)::text = ANY ((ARRAY['beginner'::character varying, 'intermediate'::character varying, 'advanced'::character varying])::text[])))
user_profiles_topic_ids_check  CHECK ((cardinality(topic_ids) <= 5))
user_profiles_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
user_profiles_username_key  UNIQUE (username)
user_profiles_visibility_check  CHECK (((visibility)::text = ANY ((ARRAY['public'::character varying, 'friends'::character varying, 'private'::character varying])::text[])))
CREATE INDEX suggested_topics ON public.user_profiles USING gin (topic_ids) WHERE (suggest_since IS NOT NULL)
CREATE TRIGGER trg_user_profiles_set_updated_at BEFORE UPDATE ON public.user_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at()
```

## user_settings

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `user_id` | `uuid` | No | — |
| `theme` | `character varying(20)` | No | `'dark'::character varying` |
| `allow_dm` | `boolean` | No | `true` |
| `allow_room_invites` | `boolean` | No | `true` |
| `focus_mode_auto_mute` | `boolean` | No | `false` |
| `notification_preferences` | `jsonb` | No | `'{}'::jsonb` |
| `updated_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |

```text
user_settings_pkey  PRIMARY KEY (user_id)
user_settings_theme_check  CHECK (((theme)::text = ANY ((ARRAY['dark'::character varying, 'system'::character varying])::text[])))
user_settings_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
CREATE TRIGGER trg_user_settings_set_updated_at BEFORE UPDATE ON public.user_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at()
```

## user_topic_progress

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `user_id` | `uuid` | No | — |
| `topic_id` | `uuid` | No | — |
| `proficiency_score` | `numeric(5,2)` | No | `0` |
| `confidence_score` | `numeric(5,2)` | No | `0` |
| `total_minutes` | `integer` | No | `0` |
| `sessions_joined` | `integer` | No | `0` |
| `last_studied_at` | `timestamp with time zone` | Yes | — |
| `updated_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |

```text
user_topic_progress_confidence_score_check  CHECK (((confidence_score >= (0)::numeric) AND (confidence_score <= (100)::numeric)))
user_topic_progress_pkey  PRIMARY KEY (id)
user_topic_progress_proficiency_score_check  CHECK (((proficiency_score >= (0)::numeric) AND (proficiency_score <= (100)::numeric)))
user_topic_progress_sessions_joined_check  CHECK ((sessions_joined >= 0))
user_topic_progress_topic_id_fkey  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
user_topic_progress_total_minutes_check  CHECK ((total_minutes >= 0))
user_topic_progress_user_id_fkey  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
user_topic_progress_user_id_topic_id_key  UNIQUE (user_id, topic_id)
CREATE TRIGGER trg_user_topic_progress_set_updated_at BEFORE UPDATE ON public.user_topic_progress FOR EACH ROW EXECUTE FUNCTION set_updated_at()
```

## users

| Column | Type | Nullable | Default or identity |
|---|---|---|---|
| `id` | `uuid` | No | `uuid_generate_v4()` |
| `email` | `citext` | No | — |
| `password_hash` | `text` | Yes | — |
| `status` | `character varying(20)` | No | `'active'::character varying` |
| `onboarding_stage` | `character varying(30)` | No | `'new'::character varying` |
| `last_seen_at` | `timestamp with time zone` | Yes | `CURRENT_TIMESTAMP` |
| `created_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `updated_at` | `timestamp with time zone` | No | `CURRENT_TIMESTAMP` |
| `role` | `character varying(20)` | No | `'user'::character varying` |
| `suspended_until` | `timestamp with time zone` | Yes | — |

```text
users_check  CHECK ((((role)::text <> 'admin'::text) OR ((status)::text = 'active'::text)))
users_check1  CHECK (((suspended_until IS NULL) OR ((status)::text = 'suspended'::text)))
users_email_key  UNIQUE (email)
users_onboarding_stage_check  CHECK (((onboarding_stage)::text = ANY ((ARRAY['new'::character varying, 'profile_done'::character varying, 'topics_done'::character varying, 'completed'::character varying])::text[])))
users_pkey  PRIMARY KEY (id)
users_role_check  CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'admin'::character varying])::text[])))
users_status_check  CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'pending'::character varying, 'suspended'::character varying, 'deleted'::character varying])::text[])))
CREATE TRIGGER trg_users_set_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION set_updated_at()
```
