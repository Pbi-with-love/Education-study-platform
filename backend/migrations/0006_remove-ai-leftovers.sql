-- The AI chat messages are deleted for good. Their reactions cascade, replies keep their text.
ALTER TABLE study_rooms DROP COLUMN has_ai_assistant;
ALTER TABLE room_sessions DROP COLUMN ai_summary_status;
ALTER TABLE user_settings DROP COLUMN ai_personalization_enabled;

DELETE FROM room_messages WHERE message_type = 'ai';

ALTER TABLE room_messages
    DROP CONSTRAINT room_messages_message_type_check,
    ADD CONSTRAINT room_messages_message_type_check
        CHECK (message_type IN ('text', 'system', 'file', 'summary'));
