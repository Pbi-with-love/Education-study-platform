-- A note points to a message and holds no copy of its text.
CREATE TABLE notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE,
  is_shared BOOLEAN NOT NULL DEFAULT false,
  public_status VARCHAR(10) NOT NULL DEFAULT 'none' CHECK (public_status IN ('none','asked','agreed','declined')),
  public_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_user_id, message_id)
);
CREATE INDEX notes_message ON notes (message_id);
CREATE INDEX notes_owner_newest ON notes (owner_user_id, created_at DESC, id DESC);
CREATE INDEX notes_public_newest ON notes (public_at DESC, id DESC) WHERE public_status = 'agreed';

ALTER TABLE notifications ADD COLUMN note_id UUID REFERENCES notes(id) ON DELETE CASCADE;
