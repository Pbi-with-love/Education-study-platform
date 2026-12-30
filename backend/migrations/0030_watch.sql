ALTER TABLE study_rooms
    ADD COLUMN preview_enabled BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN preview_revision INTEGER NOT NULL DEFAULT 0 CHECK (preview_revision >= 0);

CREATE FUNCTION revise_room_preview() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.preview_enabled IS DISTINCT FROM OLD.preview_enabled OR
       NEW.visibility IS DISTINCT FROM OLD.visibility THEN
        NEW.preview_revision := OLD.preview_revision + 1;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER room_preview_revision BEFORE UPDATE OF preview_enabled, visibility ON study_rooms
    FOR EACH ROW EXECUTE FUNCTION revise_room_preview();
