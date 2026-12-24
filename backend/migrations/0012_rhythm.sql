ALTER TABLE room_sessions DROP CONSTRAINT room_sessions_phase_check,
  ADD CONSTRAINT room_sessions_phase_check CHECK (phase IN ('PROBLEM','DISCUSSION','SOLUTION','SUMMARY'));
ALTER TABLE study_rooms DROP CONSTRAINT study_rooms_room_type_check,
  ADD CONSTRAINT study_rooms_room_type_check CHECK (room_type IN ('focus','discussion','mixed','private','chill'));
