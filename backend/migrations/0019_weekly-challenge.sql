ALTER TABLE study_groups
    ADD COLUMN weekly_goal_minutes INTEGER,
    ADD COLUMN challenge_code TEXT UNIQUE,
    ADD COLUMN challenge_expires_at TIMESTAMPTZ;

-- One row per completed focus timer of a group room. It never changes; it holds nothing about a person.
CREATE TABLE group_focus (
    cycle_id UUID PRIMARY KEY,
    group_id UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    seconds INTEGER NOT NULL CHECK (seconds > 0)
);
CREATE INDEX group_focus_by_group ON group_focus(group_id, ended_at);

CREATE TABLE group_challenges (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    challenger_group_id UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    opponent_group_id UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    stopped_at TIMESTAMPTZ,
    CHECK (challenger_group_id <> opponent_group_id)
);
CREATE INDEX group_challenges_by_challenger ON group_challenges(challenger_group_id, starts_at DESC);
CREATE INDEX group_challenges_by_opponent ON group_challenges(opponent_group_id, starts_at DESC);
