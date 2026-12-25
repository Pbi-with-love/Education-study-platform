ALTER TABLE study_rooms
    ADD COLUMN group_id UUID REFERENCES study_groups(id) ON DELETE SET NULL,
    ADD CONSTRAINT study_rooms_group_is_private CHECK (group_id IS NULL OR visibility = 'private');
CREATE UNIQUE INDEX study_rooms_one_active_per_group ON study_rooms(group_id) WHERE status = 'active';
CREATE INDEX study_rooms_by_group ON study_rooms(group_id) WHERE group_id IS NOT NULL;

-- Weeks a group reached. Stored, so that leaving members and deleted accounts take nothing away.
CREATE TABLE group_weeks (
    group_id UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    week_start DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (group_id, week_start)
);
