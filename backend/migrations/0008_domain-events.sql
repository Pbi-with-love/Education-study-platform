-- Run `npm run progress:rebuild` once after this migration (see README.md).
CREATE TABLE domain_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type TEXT NOT NULL,
    room_id UUID,
    session_id UUID,
    user_id UUID,
    payload JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    processed_at TIMESTAMPTZ,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
);
CREATE INDEX idx_domain_events_waiting ON domain_events(id) WHERE processed_at IS NULL;
CREATE INDEX idx_pomodoro_cycles_session ON pomodoro_cycles(session_id);
