-- One row per message a client writes, however often it is sent.
ALTER TABLE room_messages ADD COLUMN client_message_id UUID;

CREATE UNIQUE INDEX idx_room_messages_client_id ON room_messages (sender_user_id, client_message_id)
    WHERE client_message_id IS NOT NULL;
