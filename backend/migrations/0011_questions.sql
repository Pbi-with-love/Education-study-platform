CREATE TABLE questions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
    session_id UUID NOT NULL REFERENCES room_sessions(id) ON DELETE CASCADE,
    author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    body VARCHAR(1000) NOT NULL,
    is_anonymous BOOLEAN NOT NULL,
    accepted_message_id UUID REFERENCES room_messages(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX questions_by_session ON questions(session_id, created_at);
CREATE INDEX questions_by_author ON questions(author_user_id);
CREATE INDEX questions_by_accepted_message ON questions(accepted_message_id);

CREATE TABLE question_votes (
    question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (question_id, user_id)
);

ALTER TABLE room_messages ADD COLUMN question_id UUID REFERENCES questions(id) ON DELETE SET NULL;
CREATE INDEX answers_by_question ON room_messages(question_id) WHERE question_id IS NOT NULL;
