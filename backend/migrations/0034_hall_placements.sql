-- Up Migration
-- Code places rooms from here on: a room without a table has no row.
DROP TRIGGER sync_hall_placement ON study_rooms;
DROP FUNCTION sync_hall_placement();
DELETE FROM hall_table_placements WHERE anchor IS NULL;
ALTER TABLE hall_table_placements
  DROP CONSTRAINT hall_table_placements_pkey,
  DROP CONSTRAINT hall_table_placements_map_version_anchor_key,
  DROP CONSTRAINT hall_table_placements_anchor_check,
  ADD COLUMN hall text NOT NULL DEFAULT 'library';
ALTER TABLE hall_table_placements
  ALTER COLUMN hall DROP DEFAULT,
  ALTER COLUMN anchor TYPE text USING 'T' || anchor,
  ALTER COLUMN anchor SET NOT NULL,
  ADD CONSTRAINT hall_table_placements_pkey PRIMARY KEY (room_id),
  ADD CONSTRAINT hall_table_placements_slot_key UNIQUE (hall, map_version, anchor);

-- Down Migration
DELETE FROM hall_table_placements WHERE hall <> 'library' OR anchor !~ '^T[1-8]$';
ALTER TABLE hall_table_placements
  DROP CONSTRAINT hall_table_placements_pkey,
  DROP CONSTRAINT hall_table_placements_slot_key,
  DROP COLUMN hall,
  ALTER COLUMN anchor DROP NOT NULL,
  ALTER COLUMN anchor TYPE smallint USING substr(anchor, 2)::smallint;
ALTER TABLE hall_table_placements
  ADD CONSTRAINT hall_table_placements_anchor_check CHECK (anchor BETWEEN 1 AND 8),
  ADD CONSTRAINT hall_table_placements_pkey PRIMARY KEY (room_id, map_version),
  ADD CONSTRAINT hall_table_placements_map_version_anchor_key UNIQUE (map_version, anchor);
INSERT INTO hall_table_placements (room_id, map_version, anchor)
SELECT id, 1, NULL FROM study_rooms r
WHERE visibility='public' AND status='active' AND group_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM hall_table_placements p WHERE p.room_id=r.id);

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
