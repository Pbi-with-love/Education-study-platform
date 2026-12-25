ALTER TABLE room_messages
    ALTER COLUMN room_id DROP NOT NULL,
    ADD COLUMN group_id UUID REFERENCES study_groups(id) ON DELETE CASCADE,
    ADD CONSTRAINT message_place CHECK (num_nonnulls(room_id,group_id)=1);
CREATE INDEX group_message_page ON room_messages(group_id,created_at DESC,id DESC)
    WHERE group_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS message_mentions (
    message_id UUID REFERENCES room_messages(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (message_id,user_id)
);
CREATE INDEX IF NOT EXISTS message_mentions_user ON message_mentions(user_id);

ALTER TABLE reports
    ALTER COLUMN room_id DROP NOT NULL,
    ADD COLUMN group_id UUID REFERENCES study_groups(id) ON DELETE CASCADE,
    ADD CHECK (num_nonnulls(room_id,group_id)=1),
    ADD UNIQUE (reporter_user_id,group_id,target_type,target_id);
CREATE INDEX group_reports ON reports(group_id) WHERE group_id IS NOT NULL;
