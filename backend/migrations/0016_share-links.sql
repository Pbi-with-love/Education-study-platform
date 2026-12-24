CREATE TABLE share_links (
    code VARCHAR(22) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    show_name BOOLEAN NOT NULL,
    badge_codes TEXT[] NOT NULL,
    study_minutes INTEGER,
    focus_minutes INTEGER,
    streak_days INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX share_links_by_user ON share_links(user_id, created_at DESC);
