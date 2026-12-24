ALTER TABLE user_profiles
    ADD COLUMN topic_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(topic_ids) <= 5),
    ADD COLUMN study_level VARCHAR(20) CHECK (study_level IN ('beginner','intermediate','advanced')),
    ADD COLUMN study_goal VARCHAR(300);

ALTER TABLE questions ADD COLUMN deleted_at TIMESTAMPTZ;

CREATE TABLE reports (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    reporter_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    reported_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('message','question','user')),
    target_id UUID NOT NULL,
    reason VARCHAR(500) NOT NULL,
    content TEXT,
    is_anonymous BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (reporter_user_id,room_id,target_type,target_id)
);
CREATE INDEX reports_by_room ON reports(room_id,created_at);
