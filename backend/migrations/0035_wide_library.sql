-- Up Migration
UPDATE hall_table_placements
SET map_version = 2, anchor = 'L' || substr(anchor, 2)
WHERE hall = 'library' AND map_version = 1;

-- Down Migration
DELETE FROM hall_table_placements
WHERE hall = 'library' AND map_version = 2 AND anchor IN ('L9', 'L10');

UPDATE hall_table_placements
SET map_version = 1, anchor = 'T' || substr(anchor, 2)
WHERE hall = 'library' AND map_version = 2;
