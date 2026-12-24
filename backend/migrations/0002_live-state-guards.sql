LOCK TABLE room_sessions, session_participants, room_messages IN ACCESS EXCLUSIVE MODE;

WITH ranked AS (
    SELECT id, row_number() OVER (PARTITION BY room_id ORDER BY started_at, id) AS position
    FROM room_sessions
    WHERE ended_at IS NULL
)
UPDATE room_sessions s
SET ended_at = GREATEST(s.started_at, (
    SELECT max(COALESCE(p.left_at, p.joined_at))
    FROM session_participants p
    WHERE p.session_id = s.id
))
FROM ranked r
WHERE s.id = r.id AND r.position > 1;

WITH ranked AS (
    SELECT id, session_id,
           row_number() OVER (PARTITION BY session_id, user_id ORDER BY joined_at, id) AS position
    FROM session_participants
    WHERE left_at IS NULL
)
UPDATE session_participants p
SET left_at = p.joined_at
FROM ranked r JOIN room_sessions s ON s.id = r.session_id
WHERE p.id = r.id AND (s.ended_at IS NOT NULL OR r.position > 1);

CREATE UNIQUE INDEX uq_room_sessions_open
    ON room_sessions (room_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX uq_session_participants_open
    ON session_participants (session_id, user_id) WHERE left_at IS NULL;

ALTER TABLE session_participants ADD COLUMN last_seen_at TIMESTAMPTZ;
UPDATE session_participants SET last_seen_at = COALESCE(left_at, joined_at);
ALTER TABLE session_participants
    ALTER COLUMN last_seen_at SET DEFAULT now(),
    ALTER COLUMN last_seen_at SET NOT NULL;

UPDATE room_messages m SET room_id = s.room_id
FROM room_sessions s
WHERE m.room_id IS NULL AND s.id = m.session_id;
DELETE FROM room_messages WHERE room_id IS NULL;
ALTER TABLE room_messages ALTER COLUMN room_id SET NOT NULL;
