ALTER TABLE room_sessions ADD COLUMN phase TEXT NOT NULL DEFAULT 'PROBLEM'
    CHECK (phase IN ('PROBLEM','DISCUSSION','SOLUTION'));

ALTER TABLE pomodoro_cycles ADD COLUMN ends_at TIMESTAMPTZ, ADD COLUMN remaining_ms INTEGER;

UPDATE pomodoro_cycles SET sync_status='cancelled', ended_at=started_at
    WHERE sync_status IN ('running','paused');

ALTER TABLE pomodoro_cycles
    ADD CHECK (sync_status <> 'running' OR (ends_at IS NOT NULL AND remaining_ms IS NULL)),
    ADD CHECK (sync_status <> 'paused' OR (remaining_ms IS NOT NULL AND ends_at IS NULL));

CREATE UNIQUE INDEX uq_pomodoro_cycles_live ON pomodoro_cycles(room_id)
    WHERE sync_status IN ('running','paused');
CREATE INDEX idx_pomodoro_cycles_due ON pomodoro_cycles(ends_at) WHERE sync_status='running';

CREATE TABLE pomodoro_segments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cycle_id UUID NOT NULL REFERENCES pomodoro_cycles(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    CHECK (ended_at >= started_at)
);

CREATE INDEX idx_pomodoro_segments_cycle ON pomodoro_segments(cycle_id);
CREATE UNIQUE INDEX uq_pomodoro_segments_open ON pomodoro_segments(cycle_id) WHERE ended_at IS NULL;
