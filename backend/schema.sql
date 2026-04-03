BEGIN;

CREATE EXTENSION IF NOT EXISTS "citext";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 4.1 Identity and access
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email CITEXT UNIQUE NOT NULL,
    password_hash TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    onboarding_stage VARCHAR(30) NOT NULL DEFAULT 'new',
    last_seen_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (status IN ('active', 'pending', 'suspended', 'deleted')),
    CHECK (onboarding_stage IN ('new', 'profile_done', 'topics_done', 'completed'))
);

CREATE TABLE IF NOT EXISTS user_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    username VARCHAR(50) UNIQUE NOT NULL,
    display_name VARCHAR(100),
    avatar_url TEXT,
    bio TEXT,
    headline VARCHAR(150),
    timezone VARCHAR(80),
    locale VARCHAR(20),
    level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
    reputation_score NUMERIC(8,2) NOT NULL DEFAULT 0,
    visibility VARCHAR(20) NOT NULL DEFAULT 'public',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (visibility IN ('public', 'friends', 'private'))
);

CREATE TABLE IF NOT EXISTS auth_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(30) NOT NULL,
    provider_user_id VARCHAR(255) NOT NULL,
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (provider, provider_user_id)
);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme VARCHAR(20) NOT NULL DEFAULT 'dark',
    allow_dm BOOLEAN NOT NULL DEFAULT true,
    allow_room_invites BOOLEAN NOT NULL DEFAULT true,
    focus_mode_auto_mute BOOLEAN NOT NULL DEFAULT false,
    notification_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    ai_personalization_enabled BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (theme IN ('dark', 'system'))
);

-- 4.2 Taxonomy and learning graph
CREATE TABLE IF NOT EXISTS topics (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    slug VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    category VARCHAR(50),
    level_hint VARCHAR(20),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (level_hint IS NULL OR level_hint IN ('beginner', 'intermediate', 'advanced'))
);

CREATE TABLE IF NOT EXISTS topic_relations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    source_topic_id UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    target_topic_id UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    relation_type VARCHAR(30) NOT NULL,
    weight NUMERIC(5,2) NOT NULL DEFAULT 1.0,
    UNIQUE (source_topic_id, target_topic_id, relation_type),
    CHECK (source_topic_id <> target_topic_id),
    CHECK (relation_type IN ('prerequisite', 'related', 'advanced_from'))
);

CREATE TABLE IF NOT EXISTS user_topic_progress (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    topic_id UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    proficiency_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    confidence_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    total_minutes INTEGER NOT NULL DEFAULT 0,
    sessions_joined INTEGER NOT NULL DEFAULT 0,
    last_studied_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, topic_id),
    CHECK (proficiency_score >= 0 AND proficiency_score <= 100),
    CHECK (confidence_score >= 0 AND confidence_score <= 100),
    CHECK (total_minutes >= 0),
    CHECK (sessions_joined >= 0)
);

-- 4.3 Rooms and membership
CREATE TABLE IF NOT EXISTS study_rooms (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    host_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    title VARCHAR(160) NOT NULL,
    slug VARCHAR(180) UNIQUE NOT NULL,
    description TEXT,
    room_type VARCHAR(30) NOT NULL DEFAULT 'focus',
    difficulty_level VARCHAR(20),
    max_capacity INTEGER NOT NULL DEFAULT 10,
    visibility VARCHAR(20) NOT NULL DEFAULT 'public',
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    has_video BOOLEAN NOT NULL DEFAULT true,
    has_whiteboard BOOLEAN NOT NULL DEFAULT true,
    has_ai_assistant BOOLEAN NOT NULL DEFAULT true,
    language_code VARCHAR(10) NOT NULL DEFAULT 'en',
    cover_image_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (room_type IN ('focus', 'discussion', 'mixed', 'private')),
    CHECK (difficulty_level IS NULL OR difficulty_level IN ('beginner', 'intermediate', 'advanced')),
    CHECK (visibility IN ('public', 'private', 'unlisted')),
    CHECK (status IN ('active', 'paused', 'archived')),
    CHECK (max_capacity > 0)
);

CREATE TABLE IF NOT EXISTS room_topics (
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    topic_id UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    is_primary BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (room_id, topic_id)
);

CREATE TABLE IF NOT EXISTS room_members (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL DEFAULT 'member',
    member_status VARCHAR(20) NOT NULL DEFAULT 'active',
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notification_level VARCHAR(20) NOT NULL DEFAULT 'all',
    UNIQUE (room_id, user_id),
    CHECK (role IN ('host', 'moderator', 'member')),
    CHECK (member_status IN ('active', 'muted', 'banned', 'left')),
    CHECK (notification_level IN ('all', 'mentions', 'none'))
);

CREATE TABLE IF NOT EXISTS room_invites (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    inviter_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    invite_code VARCHAR(64) UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ,
    max_uses INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (max_uses IS NULL OR max_uses > 0),
    CHECK (used_count >= 0)
);

-- 4.4 Live room sessions
CREATE TABLE IF NOT EXISTS room_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    started_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    title VARCHAR(160),
    session_mode VARCHAR(20) NOT NULL DEFAULT 'focus',
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ,
    peak_participants INTEGER NOT NULL DEFAULT 0,
    total_messages INTEGER NOT NULL DEFAULT 0,
    total_focus_minutes INTEGER NOT NULL DEFAULT 0,
    ai_summary_status VARCHAR(20) NOT NULL DEFAULT 'none',
    CHECK (session_mode IN ('focus', 'discussion', 'break', 'pairing')),
    CHECK (ai_summary_status IN ('none', 'queued', 'done', 'failed')),
    CHECK (peak_participants >= 0),
    CHECK (total_messages >= 0),
    CHECK (total_focus_minutes >= 0),
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE TABLE IF NOT EXISTS session_participants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID NOT NULL REFERENCES room_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    left_at TIMESTAMPTZ,
    participation_role VARCHAR(20) NOT NULL DEFAULT 'viewer',
    focus_minutes INTEGER NOT NULL DEFAULT 0,
    contribution_score NUMERIC(8,2) NOT NULL DEFAULT 0,
    CHECK (participation_role IN ('viewer', 'speaker', 'host')),
    CHECK (focus_minutes >= 0),
    CHECK (left_at IS NULL OR left_at >= joined_at)
);

-- 4.5 Realtime collaboration and room content
CREATE TABLE IF NOT EXISTS room_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID REFERENCES study_rooms(id) ON DELETE CASCADE,
    session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    sender_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    thread_root_message_id UUID REFERENCES room_messages(id) ON DELETE SET NULL,
    message_type VARCHAR(20) NOT NULL DEFAULT 'text',
    body TEXT,
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_edited BOOLEAN NOT NULL DEFAULT false,
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (message_type IN ('text', 'system', 'ai', 'file', 'summary'))
);

CREATE TABLE IF NOT EXISTS message_reactions (
    message_id UUID NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reaction_code VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (message_id, user_id, reaction_code)
);

CREATE TABLE IF NOT EXISTS shared_notes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    current_version INTEGER NOT NULL DEFAULT 1,
    title VARCHAR(160),
    content_markdown TEXT,
    last_edited_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (current_version >= 1)
);

CREATE TABLE IF NOT EXISTS shared_note_revisions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shared_note_id UUID NOT NULL REFERENCES shared_notes(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    editor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    content_markdown TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (shared_note_id, version),
    CHECK (version >= 1)
);

CREATE TABLE IF NOT EXISTS whiteboards (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    active_session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    title VARCHAR(160),
    latest_snapshot_url TEXT,
    last_edited_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS whiteboard_events (
    id BIGSERIAL PRIMARY KEY,
    whiteboard_id UUID NOT NULL REFERENCES whiteboards(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    event_type VARCHAR(30) NOT NULL,
    event_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (event_type IN ('draw', 'erase', 'move', 'text'))
);

-- 4.6 Focus mode and pomodoro
CREATE TABLE IF NOT EXISTS pomodoro_cycles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    started_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    cycle_type VARCHAR(20) NOT NULL,
    duration_minutes INTEGER NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ,
    sync_status VARCHAR(20) NOT NULL DEFAULT 'running',
    CHECK (cycle_type IN ('focus', 'short_break', 'long_break')),
    CHECK (sync_status IN ('running', 'paused', 'completed', 'cancelled')),
    CHECK (duration_minutes > 0),
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE TABLE IF NOT EXISTS pomodoro_participants (
    pomodoro_cycle_id UUID NOT NULL REFERENCES pomodoro_cycles(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed BOOLEAN NOT NULL DEFAULT false,
    focus_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    PRIMARY KEY (pomodoro_cycle_id, user_id),
    CHECK (focus_score >= 0 AND focus_score <= 100)
);

-- 4.7 AI layer
CREATE TABLE IF NOT EXISTS ai_interactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    room_id UUID REFERENCES study_rooms(id) ON DELETE SET NULL,
    session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    interaction_type VARCHAR(30) NOT NULL,
    prompt_text TEXT,
    response_text TEXT,
    source_context JSONB NOT NULL DEFAULT '{}'::jsonb,
    model_name VARCHAR(80),
    token_input INTEGER,
    token_output INTEGER,
    latency_ms INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (interaction_type IN ('hint', 'summary', 'facilitation', 'reply_suggestion', 'insight')),
    CHECK (token_input IS NULL OR token_input >= 0),
    CHECK (token_output IS NULL OR token_output >= 0),
    CHECK (latency_ms IS NULL OR latency_ms >= 0)
);

CREATE TABLE IF NOT EXISTS ai_room_summaries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    generated_for_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    summary_type VARCHAR(20) NOT NULL,
    summary_text TEXT NOT NULL,
    action_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    key_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (summary_type IN ('discussion', 'solution', 'meeting_notes'))
);

CREATE TABLE IF NOT EXISTS ai_user_insights (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    insight_type VARCHAR(30) NOT NULL,
    title VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    related_topic_id UUID REFERENCES topics(id) ON DELETE SET NULL,
    score NUMERIC(5,2),
    valid_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    valid_to TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (insight_type IN ('progress', 'recommendation', 'comparison', 'stuck_pattern')),
    CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
    CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

CREATE TABLE IF NOT EXISTS ai_stuck_signals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    room_id UUID REFERENCES study_rooms(id) ON DELETE SET NULL,
    session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    signal_source VARCHAR(30) NOT NULL,
    signal_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    detected_topic_id UUID REFERENCES topics(id) ON DELETE SET NULL,
    severity VARCHAR(20) NOT NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (signal_source IN ('editor', 'chat', 'timing', 'manual')),
    CHECK (severity IN ('low', 'medium', 'high'))
);

-- 4.8 Social graph and messaging
CREATE TABLE IF NOT EXISTS user_connections (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    requester_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    connection_type VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at TIMESTAMPTZ,
    UNIQUE (requester_user_id, addressee_user_id, connection_type),
    CHECK (requester_user_id <> addressee_user_id),
    CHECK (connection_type IN ('follow', 'friend', 'study_buddy')),
    CHECK (status IN ('pending', 'accepted', 'blocked'))
);

CREATE TABLE IF NOT EXISTS direct_conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_type VARCHAR(20) NOT NULL DEFAULT 'dm',
    created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (conversation_type IN ('dm', 'group'))
);

CREATE TABLE IF NOT EXISTS direct_conversation_members (
    conversation_id UUID NOT NULL REFERENCES direct_conversations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_read_message_id UUID,
    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS direct_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID NOT NULL REFERENCES direct_conversations(id) ON DELETE CASCADE,
    sender_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    thread_root_message_id UUID REFERENCES direct_messages(id) ON DELETE SET NULL,
    message_type VARCHAR(20) NOT NULL DEFAULT 'text',
    body TEXT,
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_edited BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    CHECK (message_type IN ('text', 'system', 'ai', 'file'))
);

ALTER TABLE direct_conversation_members
    DROP CONSTRAINT IF EXISTS direct_conversation_members_last_read_message_id_fkey;

ALTER TABLE direct_conversation_members
    ADD CONSTRAINT direct_conversation_members_last_read_message_id_fkey
    FOREIGN KEY (last_read_message_id) REFERENCES direct_messages(id) ON DELETE SET NULL;

-- 4.9 Profile, contribution, achievements
CREATE TABLE IF NOT EXISTS user_contributions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    contribution_type VARCHAR(30) NOT NULL,
    title VARCHAR(180) NOT NULL,
    description TEXT,
    content_url TEXT,
    room_id UUID REFERENCES study_rooms(id) ON DELETE SET NULL,
    topic_id UUID REFERENCES topics(id) ON DELETE SET NULL,
    views_count INTEGER NOT NULL DEFAULT 0,
    saves_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (contribution_type IN ('article', 'tool', 'resource', 'guide', 'answer')),
    CHECK (views_count >= 0),
    CHECK (saves_count >= 0)
);

CREATE TABLE IF NOT EXISTS achievements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    icon_name VARCHAR(50),
    rarity VARCHAR(20),
    condition_type VARCHAR(30),
    condition_value INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (rarity IS NULL OR rarity IN ('common', 'rare', 'epic')),
    CHECK (condition_type IS NULL OR condition_type IN ('streak', 'hours', 'rooms', 'contributions')),
    CHECK (condition_value IS NULL OR condition_value >= 0)
);

CREATE TABLE IF NOT EXISTS user_achievements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_id UUID NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
    earned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    context_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (user_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS activity_feed (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    activity_type VARCHAR(40) NOT NULL,
    entity_type VARCHAR(40) NOT NULL,
    entity_id UUID,
    summary TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4.10 Notifications and search
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notification_type VARCHAR(40) NOT NULL,
    title VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    action_url TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at TIMESTAMPTZ
);

-- 4.11 Analytics and reporting
CREATE TABLE IF NOT EXISTS event_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    room_id UUID REFERENCES study_rooms(id) ON DELETE SET NULL,
    event_name VARCHAR(80) NOT NULL,
    event_source VARCHAR(30) NOT NULL,
    event_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_daily_metrics (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    metric_date DATE NOT NULL,
    total_study_minutes INTEGER NOT NULL DEFAULT 0,
    focus_minutes INTEGER NOT NULL DEFAULT 0,
    collaboration_minutes INTEGER NOT NULL DEFAULT 0,
    rooms_joined INTEGER NOT NULL DEFAULT 0,
    messages_sent INTEGER NOT NULL DEFAULT 0,
    contributions_made INTEGER NOT NULL DEFAULT 0,
    topics_covered INTEGER NOT NULL DEFAULT 0,
    streak_day_hit BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (user_id, metric_date),
    CHECK (total_study_minutes >= 0),
    CHECK (focus_minutes >= 0),
    CHECK (collaboration_minutes >= 0),
    CHECK (rooms_joined >= 0),
    CHECK (messages_sent >= 0),
    CHECK (contributions_made >= 0),
    CHECK (topics_covered >= 0)
);

CREATE TABLE IF NOT EXISTS user_weekly_summaries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week_start_date DATE NOT NULL,
    total_hours NUMERIC(6,2) NOT NULL DEFAULT 0,
    top_topic_id UUID REFERENCES topics(id) ON DELETE SET NULL,
    best_session_id UUID REFERENCES room_sessions(id) ON DELETE SET NULL,
    streak_at_week_end INTEGER NOT NULL DEFAULT 0,
    wrap_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, week_start_date),
    CHECK (total_hours >= 0),
    CHECK (streak_at_week_end >= 0)
);

CREATE TABLE IF NOT EXISTS room_daily_metrics (
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    metric_date DATE NOT NULL,
    unique_participants INTEGER NOT NULL DEFAULT 0,
    peak_concurrency INTEGER NOT NULL DEFAULT 0,
    total_focus_minutes INTEGER NOT NULL DEFAULT 0,
    total_messages INTEGER NOT NULL DEFAULT 0,
    join_rate NUMERIC(8,2) NOT NULL DEFAULT 0,
    recommendation_score NUMERIC(8,2) NOT NULL DEFAULT 0,
    PRIMARY KEY (room_id, metric_date),
    CHECK (unique_participants >= 0),
    CHECK (peak_concurrency >= 0),
    CHECK (total_focus_minutes >= 0),
    CHECK (total_messages >= 0)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_topics_name ON topics(name);
CREATE INDEX IF NOT EXISTS idx_study_rooms_host_user_id ON study_rooms(host_user_id);
CREATE INDEX IF NOT EXISTS idx_study_rooms_status_visibility ON study_rooms(status, visibility);
CREATE INDEX IF NOT EXISTS idx_room_members_room_id ON room_members(room_id);
CREATE INDEX IF NOT EXISTS idx_room_members_user_id ON room_members(user_id);
CREATE INDEX IF NOT EXISTS idx_room_sessions_room_id_started_at ON room_sessions(room_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_session_participants_session_id ON session_participants(session_id);
CREATE INDEX IF NOT EXISTS idx_session_participants_user_id ON session_participants(user_id);
CREATE INDEX IF NOT EXISTS idx_room_messages_room_created_at ON room_messages(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_room_messages_thread_created_at ON room_messages(thread_root_message_id, created_at);
CREATE INDEX IF NOT EXISTS idx_room_messages_session_created_at ON room_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_shared_notes_room_id ON shared_notes(room_id);
CREATE INDEX IF NOT EXISTS idx_pomodoro_cycles_room_id_started_at ON pomodoro_cycles(room_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_user_id_created_at ON ai_interactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_room_id_created_at ON ai_interactions(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id_created_at ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_logs_user_id_occurred_at ON event_logs(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_logs_room_id_occurred_at ON event_logs(room_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_daily_metrics_date ON user_daily_metrics(metric_date);
CREATE INDEX IF NOT EXISTS idx_room_daily_metrics_date ON room_daily_metrics(metric_date);
CREATE INDEX IF NOT EXISTS idx_activity_feed_user_id_created_at ON activity_feed(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_contributions_user_id_created_at ON user_contributions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_direct_messages_conversation_id_created_at ON direct_messages(conversation_id, created_at DESC);

-- updated_at triggers
DROP TRIGGER IF EXISTS trg_users_set_updated_at ON users;
CREATE TRIGGER trg_users_set_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_profiles_set_updated_at ON user_profiles;
CREATE TRIGGER trg_user_profiles_set_updated_at
BEFORE UPDATE ON user_profiles
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_auth_accounts_set_updated_at ON auth_accounts;
CREATE TRIGGER trg_auth_accounts_set_updated_at
BEFORE UPDATE ON auth_accounts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_settings_set_updated_at ON user_settings;
CREATE TRIGGER trg_user_settings_set_updated_at
BEFORE UPDATE ON user_settings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_topic_progress_set_updated_at ON user_topic_progress;
CREATE TRIGGER trg_user_topic_progress_set_updated_at
BEFORE UPDATE ON user_topic_progress
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_study_rooms_set_updated_at ON study_rooms;
CREATE TRIGGER trg_study_rooms_set_updated_at
BEFORE UPDATE ON study_rooms
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_shared_notes_set_updated_at ON shared_notes;
CREATE TRIGGER trg_shared_notes_set_updated_at
BEFORE UPDATE ON shared_notes
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_whiteboards_set_updated_at ON whiteboards;
CREATE TRIGGER trg_whiteboards_set_updated_at
BEFORE UPDATE ON whiteboards
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
