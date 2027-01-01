# Nexus database design

PostgreSQL 17 · **50 tables** · **370 columns** · **93 foreign keys** · through [`0031_media`](../backend/migrations/0031_media.sql)

This describes a fresh installation of the [SQL migrations](../backend/migrations/) on this branch.
The deployed database may differ. The migration log, Redis state and Supabase system schemas are outside this model.

- [Interactive table explorer](erd/explorer.html) — download and open locally to inspect incoming and outgoing references.
- [Complete Mermaid ERD](erd/nexus.mmd) — all tables and foreign keys in one diagram.
- [DBML for dbdiagram.io](erd/nexus.dbml) — tables, types, defaults, primary and unique keys and FK actions.
- [Data dictionary](erd/dictionary.md) — exact types, nullability, identity, checks, additional indexes and triggers.

## Reading the diagrams

Each section shows the keys of its own tables and every outgoing foreign key. A name without fields refers to a table in another section.
A circle means optional, a bar means one and a fork means many. Solid lines mark foreign keys in a primary key.
Labels name the referencing column. UK marks a single-column unique constraint. See the dictionary for composite and conditional uniqueness.

For example, one user may have zero or one study plan. Each plan requires one user. Deleting the user cascades to the plan.
The plan stores items in JSON. Its `current_id` has no database foreign key.
Similarly, `domain_events` stores identifiers without foreign keys. Only declared relationships appear here.
A group can have many rooms over time. A partial unique index limits each group to one active room.

## Browse by area

| Area | Tables | Foreign keys |
|---|---|---:|
| [Identity and topics](#identity-and-topics) | [`users`](erd/dictionary.md#users), [`user_profiles`](erd/dictionary.md#user_profiles), [`user_settings`](erd/dictionary.md#user_settings), [`topics`](erd/dictionary.md#topics), [`user_topic_progress`](erd/dictionary.md#user_topic_progress), [`share_links`](erd/dictionary.md#share_links) | 5 |
| [Rooms](#rooms) | [`study_rooms`](erd/dictionary.md#study_rooms), [`room_members`](erd/dictionary.md#room_members), [`room_topics`](erd/dictionary.md#room_topics), [`room_invites`](erd/dictionary.md#room_invites) | 8 |
| [Sessions and focus](#sessions-and-focus) | [`room_sessions`](erd/dictionary.md#room_sessions), [`session_participants`](erd/dictionary.md#session_participants), [`session_goals`](erd/dictionary.md#session_goals), [`pomodoro_cycles`](erd/dictionary.md#pomodoro_cycles), [`pomodoro_segments`](erd/dictionary.md#pomodoro_segments) | 10 |
| [Media calls](#media-calls) | [`media_epochs`](erd/dictionary.md#media_epochs), [`media_provider_rooms`](erd/dictionary.md#media_provider_rooms), [`media_provider_participants`](erd/dictionary.md#media_provider_participants) | 2 |
| [Messages and questions](#messages-and-questions) | [`room_messages`](erd/dictionary.md#room_messages), [`message_reactions`](erd/dictionary.md#message_reactions), [`message_mentions`](erd/dictionary.md#message_mentions), [`questions`](erd/dictionary.md#questions), [`question_votes`](erd/dictionary.md#question_votes), [`board_questions`](erd/dictionary.md#board_questions), [`board_answers`](erd/dictionary.md#board_answers) | 21 |
| [Groups and social](#groups-and-social) | [`study_groups`](erd/dictionary.md#study_groups), [`group_members`](erd/dictionary.md#group_members), [`group_invitations`](erd/dictionary.md#group_invitations), [`user_follows`](erd/dictionary.md#user_follows), [`buddy_lists`](erd/dictionary.md#buddy_lists), [`buddy_suggestions`](erd/dictionary.md#buddy_suggestions), [`activity_feed`](erd/dictionary.md#activity_feed), [`activity_sharing`](erd/dictionary.md#activity_sharing) | 14 |
| [Study materials](#study-materials) | [`study_plans`](erd/dictionary.md#study_plans), [`notes`](erd/dictionary.md#notes), [`posts`](erd/dictionary.md#posts), [`post_marks`](erd/dictionary.md#post_marks) | 7 |
| [Progress and challenges](#progress-and-challenges) | [`achievements`](erd/dictionary.md#achievements), [`user_achievements`](erd/dictionary.md#user_achievements), [`user_daily_metrics`](erd/dictionary.md#user_daily_metrics), [`group_weeks`](erd/dictionary.md#group_weeks), [`group_focus`](erd/dictionary.md#group_focus), [`group_challenges`](erd/dictionary.md#group_challenges), [`friend_ranking`](erd/dictionary.md#friend_ranking), [`desks`](erd/dictionary.md#desks), [`surprise_draws`](erd/dictionary.md#surprise_draws) | 10 |
| [Events and moderation](#events-and-moderation) | [`domain_events`](erd/dictionary.md#domain_events), [`notifications`](erd/dictionary.md#notifications), [`reports`](erd/dictionary.md#reports), [`admin_actions`](erd/dictionary.md#admin_actions) | 16 |

## Identity and topics

```mermaid
erDiagram
    users {
        uuid id PK
        citext email UK
    }
    user_profiles {
        uuid user_id PK, FK
        varchar username UK
    }
    user_settings {
        uuid user_id PK, FK
    }
    topics {
        uuid id PK
        varchar slug UK
    }
    user_topic_progress {
        uuid id PK
        uuid user_id FK
        uuid topic_id FK
    }
    share_links {
        varchar code PK
        uuid user_id FK
    }
    users ||..o{ share_links : "user_id"
    users ||--o| user_profiles : "user_id"
    users ||--o| user_settings : "user_id"
    topics ||..o{ user_topic_progress : "topic_id"
    users ||..o{ user_topic_progress : "user_id"
```

## Rooms

```mermaid
erDiagram
    study_rooms {
        uuid id PK
        uuid host_user_id FK
        varchar slug UK
        uuid group_id FK
    }
    room_members {
        uuid id PK
        uuid room_id FK
        uuid user_id FK
    }
    room_topics {
        uuid room_id PK, FK
        uuid topic_id PK, FK
    }
    room_invites {
        uuid id PK
        uuid room_id FK
        text code UK
        uuid created_by FK
    }
    users |o..o{ room_invites : "created_by"
    study_rooms ||..o{ room_invites : "room_id"
    study_rooms ||..o{ room_members : "room_id"
    users ||..o{ room_members : "user_id"
    study_rooms ||--o{ room_topics : "room_id"
    topics ||--o{ room_topics : "topic_id"
    study_groups |o..o{ study_rooms : "group_id"
    users |o..o{ study_rooms : "host_user_id"
```

## Sessions and focus

```mermaid
erDiagram
    room_sessions {
        uuid id PK
        uuid room_id FK
        uuid started_by_user_id FK
    }
    session_participants {
        uuid id PK
        uuid session_id FK
        uuid user_id FK
    }
    session_goals {
        uuid id PK
        uuid session_id FK
        uuid user_id FK
    }
    pomodoro_cycles {
        uuid id PK
        uuid room_id FK
        uuid session_id FK
        uuid started_by_user_id FK
    }
    pomodoro_segments {
        uuid id PK
        uuid cycle_id FK
    }
    study_rooms ||..o{ pomodoro_cycles : "room_id"
    room_sessions |o..o{ pomodoro_cycles : "session_id"
    users |o..o{ pomodoro_cycles : "started_by_user_id"
    pomodoro_cycles ||..o{ pomodoro_segments : "cycle_id"
    study_rooms ||..o{ room_sessions : "room_id"
    users |o..o{ room_sessions : "started_by_user_id"
    room_sessions ||..o{ session_goals : "session_id"
    users ||..o{ session_goals : "user_id"
    room_sessions ||..o{ session_participants : "session_id"
    users ||..o{ session_participants : "user_id"
```

## Media calls

```mermaid
erDiagram
    media_epochs {
        uuid session_id PK, FK
    }
    media_provider_rooms {
        uuid name PK
    }
    media_provider_participants {
        uuid identity PK
        uuid room_name FK
    }
    room_sessions ||--o| media_epochs : "session_id"
    media_provider_rooms ||..o{ media_provider_participants : "room_name"
```

## Messages and questions

```mermaid
erDiagram
    room_messages {
        uuid id PK
        uuid room_id FK
        uuid session_id FK
        uuid sender_user_id FK
        uuid thread_root_message_id FK
        uuid question_id FK
        uuid group_id FK
    }
    message_reactions {
        uuid message_id PK, FK
        uuid user_id PK, FK
        varchar reaction_code PK
    }
    message_mentions {
        uuid message_id PK, FK
        uuid user_id PK, FK
    }
    questions {
        uuid id PK
        uuid room_id FK
        uuid session_id FK
        uuid author_user_id FK
        uuid accepted_message_id FK
    }
    question_votes {
        uuid question_id PK, FK
        uuid user_id PK, FK
    }
    board_questions {
        uuid id PK
        uuid question_id FK, UK
        uuid author_user_id FK
        uuid topic_id FK
    }
    board_answers {
        uuid id PK
        uuid board_question_id FK
        uuid author_user_id FK
    }
    users |o..o{ board_answers : "author_user_id"
    board_questions ||..o{ board_answers : "board_question_id"
    users |o..o{ board_questions : "author_user_id"
    questions |o..o| board_questions : "question_id"
    topics ||..o{ board_questions : "topic_id"
    room_messages ||--o{ message_mentions : "message_id"
    users ||--o{ message_mentions : "user_id"
    room_messages ||--o{ message_reactions : "message_id"
    users ||--o{ message_reactions : "user_id"
    questions ||--o{ question_votes : "question_id"
    users ||--o{ question_votes : "user_id"
    room_messages |o..o{ questions : "accepted_message_id"
    users |o..o{ questions : "author_user_id"
    study_rooms ||..o{ questions : "room_id"
    room_sessions ||..o{ questions : "session_id"
    study_groups |o..o{ room_messages : "group_id"
    questions |o..o{ room_messages : "question_id"
    study_rooms |o..o{ room_messages : "room_id"
    users |o..o{ room_messages : "sender_user_id"
    room_sessions |o..o{ room_messages : "session_id"
    room_messages |o..o{ room_messages : "thread_root_message_id"
```

## Groups and social

```mermaid
erDiagram
    study_groups {
        uuid id PK
        uuid owner_user_id FK
        text invite_code UK
        text challenge_code UK
    }
    group_members {
        uuid group_id PK, FK
        uuid user_id PK, FK
    }
    group_invitations {
        uuid group_id PK, FK
        uuid user_id PK, FK
        uuid invited_by FK
    }
    user_follows {
        uuid follower_user_id PK, FK
        uuid followed_user_id PK, FK
    }
    buddy_lists {
        uuid user_id PK, FK
    }
    buddy_suggestions {
        uuid user_id PK, FK
        uuid suggested_user_id PK, FK
    }
    activity_feed {
        bigint id PK
        uuid user_id FK
        uuid actor_user_id FK
    }
    activity_sharing {
        uuid user_id PK, FK
        varchar kind PK
    }
    users |o..o{ activity_feed : "actor_user_id"
    users ||..o{ activity_feed : "user_id"
    users ||--o{ activity_sharing : "user_id"
    users ||--o| buddy_lists : "user_id"
    users ||--o{ buddy_suggestions : "suggested_user_id"
    users ||--o{ buddy_suggestions : "user_id"
    study_groups ||--o{ group_invitations : "group_id"
    users |o..o{ group_invitations : "invited_by"
    users ||--o{ group_invitations : "user_id"
    study_groups ||--o{ group_members : "group_id"
    users ||--o{ group_members : "user_id"
    users ||..o{ study_groups : "owner_user_id"
    users ||--o{ user_follows : "followed_user_id"
    users ||--o{ user_follows : "follower_user_id"
```

## Study materials

```mermaid
erDiagram
    study_plans {
        uuid user_id PK, FK
    }
    notes {
        uuid id PK
        uuid owner_user_id FK
        uuid message_id FK
        uuid post_id FK
    }
    posts {
        uuid id PK
        uuid author_user_id FK
    }
    post_marks {
        uuid post_id PK, FK
        uuid user_id PK, FK
    }
    room_messages ||..o{ notes : "message_id"
    users ||..o{ notes : "owner_user_id"
    posts |o..o{ notes : "post_id"
    posts ||--o{ post_marks : "post_id"
    users ||--o{ post_marks : "user_id"
    users ||..o{ posts : "author_user_id"
    users ||--o| study_plans : "user_id"
```

## Progress and challenges

```mermaid
erDiagram
    achievements {
        uuid id PK
        varchar code UK
    }
    user_achievements {
        uuid id PK
        uuid user_id FK
        uuid achievement_id FK
    }
    user_daily_metrics {
        uuid user_id PK, FK
        date metric_date PK
    }
    group_weeks {
        uuid group_id PK, FK
        date week_start PK
    }
    group_focus {
        uuid cycle_id PK
        uuid group_id FK
    }
    group_challenges {
        uuid id PK
        uuid challenger_group_id FK
        uuid opponent_group_id FK
    }
    friend_ranking {
        uuid user_id PK, FK
    }
    desks {
        uuid user_id PK, FK
    }
    surprise_draws {
        uuid user_id PK, FK
        date day PK
    }
    users ||--o| desks : "user_id"
    users ||--o| friend_ranking : "user_id"
    study_groups ||..o{ group_challenges : "challenger_group_id"
    study_groups ||..o{ group_challenges : "opponent_group_id"
    study_groups ||..o{ group_focus : "group_id"
    study_groups ||--o{ group_weeks : "group_id"
    users ||--o{ surprise_draws : "user_id"
    achievements ||..o{ user_achievements : "achievement_id"
    users ||..o{ user_achievements : "user_id"
    users ||--o{ user_daily_metrics : "user_id"
```

## Events and moderation

```mermaid
erDiagram
    domain_events {
        bigint id PK
    }
    notifications {
        uuid id PK
        uuid user_id FK
        uuid actor_user_id FK
        uuid room_id FK
        uuid group_id FK
        uuid message_id FK
        uuid question_id FK
        uuid note_id FK
        uuid board_question_id FK
    }
    reports {
        uuid id PK
        uuid room_id FK
        uuid reporter_user_id FK
        uuid reported_user_id FK
        uuid handled_by FK
        uuid group_id FK
    }
    admin_actions {
        uuid id PK
        uuid actor_user_id FK
        uuid target_user_id FK
        uuid report_id FK
    }
    users |o..o{ admin_actions : "actor_user_id"
    reports |o..o{ admin_actions : "report_id"
    users |o..o{ admin_actions : "target_user_id"
    users |o..o{ notifications : "actor_user_id"
    board_questions |o..o{ notifications : "board_question_id"
    study_groups |o..o{ notifications : "group_id"
    room_messages |o..o{ notifications : "message_id"
    notes |o..o{ notifications : "note_id"
    questions |o..o{ notifications : "question_id"
    study_rooms |o..o{ notifications : "room_id"
    users ||..o{ notifications : "user_id"
    study_groups |o..o{ reports : "group_id"
    users |o..o{ reports : "handled_by"
    users |o..o{ reports : "reported_user_id"
    users |o..o{ reports : "reporter_user_id"
    study_rooms |o..o{ reports : "room_id"
```

## Regenerate and verify

Run from the repository root with Python 3 and PostgreSQL 17 utilities on PATH, including the citext and uuid-ossp extensions.
Use a non-root account. The script starts a disposable cluster on a private Unix socket, applies the SQL files in order,
reads PostgreSQL catalogs and shuts down the cluster. It uses no application credentials.

```sh
python3 scripts/erd/generate.py
python3 scripts/erd/generate.py --check
```

When a migration adds or removes a table, update GROUPS in [the generator](../scripts/erd/generate.py).
Commit the generated files with the migration. The check exits nonzero for stale output.
