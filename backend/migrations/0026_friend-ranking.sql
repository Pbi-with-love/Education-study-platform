CREATE TABLE friend_ranking (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    since TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
