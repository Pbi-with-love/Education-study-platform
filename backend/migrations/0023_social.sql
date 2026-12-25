CREATE TABLE user_follows (
    follower_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    followed_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    removed_at TIMESTAMPTZ,
    PRIMARY KEY (follower_user_id, followed_user_id),
    CHECK (follower_user_id <> followed_user_id)
);
CREATE INDEX followers_by_time ON user_follows (followed_user_id, created_at DESC);

CREATE TABLE activity_sharing (
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) CHECK (kind IN ('sessions','goals','achievements','notes')),
    since TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, kind)
);
CREATE INDEX reached_goals ON session_goals (user_id, first_done_at) WHERE is_done;
