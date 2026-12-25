ALTER TABLE user_profiles ADD COLUMN suggest_since TIMESTAMPTZ;
CREATE INDEX suggested_topics ON user_profiles USING gin(topic_ids) WHERE suggest_since IS NOT NULL;

CREATE TABLE buddy_lists (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    next_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE buddy_suggestions (
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    suggested_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    topic_ids UUID[] NOT NULL,
    study_level VARCHAR(20),
    day_part VARCHAR(20),
    made_at TIMESTAMPTZ NOT NULL,
    dismissed_at TIMESTAMPTZ,
    position SMALLINT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, suggested_user_id)
);
CREATE INDEX suggested_people ON buddy_suggestions(suggested_user_id);
CREATE INDEX current_buddies ON buddy_suggestions(user_id,position) WHERE dismissed_at IS NULL;
CREATE INDEX reported_people ON reports(reported_user_id) WHERE NOT is_anonymous;
