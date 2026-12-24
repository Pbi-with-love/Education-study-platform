UPDATE room_members AS m
SET role = 'host'
FROM study_rooms AS r
WHERE m.room_id = r.id AND m.user_id = r.host_user_id AND m.role IS DISTINCT FROM 'host';
