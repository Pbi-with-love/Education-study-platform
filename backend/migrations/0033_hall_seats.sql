-- Up Migration
-- Quiesce old writers before cutover. Attendance IDs are the hold generations.
LOCK TABLE study_rooms, room_sessions, session_participants IN ACCESS EXCLUSIVE MODE;

ALTER TABLE room_sessions ADD UNIQUE (id, room_id);
ALTER TABLE session_participants ADD COLUMN room_id uuid, ADD COLUMN seat_number smallint,
  ADD COLUMN legacy_owner boolean NOT NULL DEFAULT true,
  ADD FOREIGN KEY (session_id, room_id) REFERENCES room_sessions (id, room_id);

WITH eligible AS (
  SELECT p.id, s.room_id, p.joined_at, r.max_capacity,
    row_number() OVER (PARTITION BY p.user_id
      ORDER BY (p.last_seen_at > p.joined_at) DESC, p.last_seen_at DESC, s.room_id, p.id) AS account_rank
  FROM session_participants p
  JOIN room_sessions s ON s.id=p.session_id
  JOIN study_rooms r ON r.id=s.room_id
  JOIN users u ON u.id=p.user_id
  JOIN room_members m ON m.room_id=r.id AND m.user_id=p.user_id
  WHERE p.left_at IS NULL AND s.ended_at IS NULL AND r.status='active'
    AND m.member_status='active'
    AND (u.status='active' OR (u.status='suspended' AND u.suspended_until <= statement_timestamp()))
    AND p.last_seen_at > statement_timestamp()-interval '30 seconds'
    AND (r.group_id IS NULL OR EXISTS (
      SELECT 1 FROM group_members g WHERE g.group_id=r.group_id AND g.user_id=p.user_id
    ))
), chairs AS (
  SELECT *, row_number() OVER (PARTITION BY room_id ORDER BY joined_at,id) AS chair
  FROM eligible WHERE account_rank=1
)
UPDATE session_participants p SET room_id=c.room_id, seat_number=c.chair
FROM chairs c WHERE p.id=c.id AND c.chair <= least(20,c.max_capacity);

-- Finish what the runtime would have finished, and record the events its writers record.
-- Times are written the way the runtime serialises a Date.
WITH done AS (
  UPDATE pomodoro_cycles SET sync_status='completed', ended_at=ends_at
  WHERE sync_status='running' AND ends_at<=statement_timestamp()
  RETURNING id,room_id,session_id,cycle_type,started_at,ended_at
), segments AS (
  UPDATE pomodoro_segments g SET ended_at=done.ended_at FROM done WHERE g.cycle_id=done.id AND g.ended_at IS NULL
)
INSERT INTO domain_events (type,room_id,session_id,payload)
SELECT 'focus.completed',room_id,session_id,jsonb_build_object('cycleId',id,
  'startedAt',to_char(started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'endedAt',to_char(ended_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
FROM done WHERE cycle_type='focus';

WITH closed AS (
  UPDATE session_participants SET left_at=greatest(joined_at,last_seen_at)
  WHERE left_at IS NULL AND seat_number IS NULL
  RETURNING session_id,user_id,joined_at,left_at
)
INSERT INTO domain_events (type,room_id,session_id,user_id,payload)
SELECT 'session.left',s.room_id,s.id,c.user_id,jsonb_build_object(
  'joinedAt',to_char(c.joined_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'leftAt',to_char(c.left_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
FROM closed c JOIN room_sessions s ON s.id=c.session_id ORDER BY c.left_at,s.id,c.user_id;

WITH ended AS (
UPDATE room_sessions s
SET ended_at=greatest(started_at, coalesce(
  (SELECT max(p.left_at) FROM session_participants p WHERE p.session_id=s.id), statement_timestamp()))
WHERE ended_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM session_participants p WHERE p.session_id=s.id AND p.left_at IS NULL
)
RETURNING id,room_id,ended_at
)
INSERT INTO domain_events (type,room_id,session_id,payload)
SELECT 'session.ended',room_id,id,jsonb_build_object('endedAt',
  to_char(ended_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
FROM ended ORDER BY ended_at,id;

UPDATE pomodoro_segments g SET ended_at=greatest(g.started_at,s.ended_at)
FROM pomodoro_cycles c JOIN room_sessions s ON s.id=c.session_id
WHERE g.cycle_id=c.id AND g.ended_at IS NULL AND s.ended_at IS NOT NULL;
UPDATE pomodoro_cycles c
SET sync_status='cancelled', ended_at=greatest(c.started_at,s.ended_at), ends_at=NULL, remaining_ms=NULL
FROM room_sessions s WHERE c.session_id=s.id AND s.ended_at IS NOT NULL AND c.sync_status IN ('running','paused');

-- Provider retirement records are drained by the existing media reconciler.
UPDATE media_provider_rooms SET retiring=true;

ALTER TABLE session_participants ADD CONSTRAINT open_attendance_has_chair CHECK (
  left_at IS NOT NULL OR (room_id IS NOT NULL AND seat_number IS NOT NULL AND seat_number BETWEEN 1 AND 20)
);
CREATE UNIQUE INDEX uq_live_seat_account ON session_participants (user_id) WHERE left_at IS NULL;
CREATE UNIQUE INDEX uq_live_room_chair ON session_participants (room_id, seat_number) WHERE left_at IS NULL;

CREATE FUNCTION verify_chair_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.left_at IS NULL AND NEW.seat_number > (
    SELECT r.max_capacity FROM study_rooms r WHERE r.id=NEW.room_id
  ) THEN
    RAISE EXCEPTION 'Chair exceeds room capacity' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER verify_chair_capacity BEFORE INSERT OR UPDATE OF seat_number, room_id, left_at ON session_participants
FOR EACH ROW EXECUTE FUNCTION verify_chair_capacity();

CREATE TABLE room_seat_revisions (
  room_id uuid PRIMARY KEY REFERENCES study_rooms(id) ON DELETE CASCADE,
  revision bigint NOT NULL CHECK (revision BETWEEN 0 AND 9007199254740991)
);
INSERT INTO room_seat_revisions (room_id, revision)
SELECT id, 0 FROM study_rooms;

CREATE TABLE room_entry_attempts (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  room_id uuid REFERENCES study_rooms(id) ON DELETE SET NULL,
  hold_id uuid REFERENCES session_participants(id) ON DELETE SET NULL,
  action text CHECK (action IN ('join','create','socket')),
  input text,
  cancelled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, request_id)
);
CREATE INDEX room_entry_attempts_hold ON room_entry_attempts (hold_id) WHERE hold_id IS NOT NULL;
CREATE INDEX room_entry_attempts_room ON room_entry_attempts (room_id) WHERE room_id IS NOT NULL;

CREATE TABLE hall_table_placements (
  room_id uuid NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  map_version integer NOT NULL,
  anchor smallint CHECK (anchor BETWEEN 1 AND 8),
  PRIMARY KEY (room_id,map_version),
  UNIQUE (map_version,anchor)
);
INSERT INTO hall_table_placements (room_id,map_version,anchor)
SELECT id, 1, CASE WHEN position <= 8 THEN position END
FROM (
  SELECT id, row_number() OVER (ORDER BY created_at,id) AS position FROM study_rooms
  WHERE visibility='public' AND status='active' AND group_id IS NULL
) eligible;

CREATE FUNCTION sync_hall_placement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.visibility='public' AND NEW.status='active' AND NEW.group_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM hall_table_placements WHERE room_id=NEW.id AND map_version=1) THEN
      RETURN NEW;
    END IF;
    PERFORM pg_advisory_xact_lock(9133,1);
    INSERT INTO hall_table_placements (room_id,map_version,anchor)
    VALUES (NEW.id,1,(
      SELECT n FROM generate_series(1,8) n
      WHERE NOT EXISTS (SELECT 1 FROM hall_table_placements WHERE map_version=1 AND anchor=n)
      ORDER BY n LIMIT 1
    ));
  ELSIF EXISTS (SELECT 1 FROM hall_table_placements WHERE room_id=NEW.id AND map_version=1) THEN
    PERFORM pg_advisory_xact_lock(9133,1);
    DELETE FROM hall_table_placements WHERE room_id=NEW.id AND map_version=1;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sync_hall_placement AFTER INSERT OR UPDATE OF visibility, status, group_id ON study_rooms
FOR EACH ROW EXECUTE FUNCTION sync_hall_placement();

-- Down Migration
DROP TRIGGER sync_hall_placement ON study_rooms;
DROP FUNCTION sync_hall_placement();
DROP TABLE hall_table_placements, room_entry_attempts, room_seat_revisions;
DROP TRIGGER verify_chair_capacity ON session_participants;
DROP FUNCTION verify_chair_capacity();
DROP INDEX uq_live_room_chair, uq_live_seat_account;
ALTER TABLE session_participants DROP CONSTRAINT open_attendance_has_chair, DROP COLUMN seat_number, DROP COLUMN room_id, DROP COLUMN legacy_owner;
ALTER TABLE room_sessions DROP CONSTRAINT room_sessions_id_room_id_key;
