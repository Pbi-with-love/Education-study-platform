ALTER TABLE activity_feed
  ADD COLUMN source_key VARCHAR(100),
  ADD UNIQUE (user_id, source_key);
