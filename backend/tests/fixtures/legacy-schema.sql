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

-- 4.9 Profile, contribution, achievements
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

-- 4.11 Analytics and reporting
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
CREATE INDEX IF NOT EXISTS idx_pomodoro_cycles_room_id_started_at ON pomodoro_cycles(room_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_daily_metrics_date ON user_daily_metrics(metric_date);
CREATE INDEX IF NOT EXISTS idx_activity_feed_user_id_created_at ON activity_feed(user_id, created_at DESC);

-- updated_at triggers
DROP TRIGGER IF EXISTS trg_users_set_updated_at ON users;
CREATE TRIGGER trg_users_set_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_user_profiles_set_updated_at ON user_profiles;
CREATE TRIGGER trg_user_profiles_set_updated_at
BEFORE UPDATE ON user_profiles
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

COMMIT;
