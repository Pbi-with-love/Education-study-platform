-- Up Migration
CREATE TABLE media_epochs (
  session_id uuid PRIMARY KEY REFERENCES room_sessions(id) ON DELETE CASCADE,
  epoch integer NOT NULL CHECK (epoch > 0)
);

-- Keep a cleanup obligation from before room creation until the provider confirms absence.
-- These records have no account foreign keys, credentials or user identifiers.
CREATE TABLE media_provider_rooms (
  name uuid PRIMARY KEY,
  room_id uuid NOT NULL,
  session_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('main', 'screen')),
  retiring boolean NOT NULL DEFAULT false,
  preview_revocation boolean NOT NULL DEFAULT false
);

CREATE INDEX media_provider_rooms_room ON media_provider_rooms (room_id);

CREATE TABLE media_provider_participants (
  identity uuid PRIMARY KEY,
  room_name uuid NOT NULL REFERENCES media_provider_rooms(name) ON DELETE CASCADE,
  retiring boolean NOT NULL DEFAULT false
);

-- Down Migration
DROP TABLE media_provider_participants;
DROP TABLE media_provider_rooms;
DROP TABLE media_epochs;
