CREATE TABLE share_links (
    code VARCHAR(22) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    show_name BOOLEAN NOT NULL,
    badge_codes TEXT[] NOT NULL,
    study_minutes INTEGER,
    focus_minutes INTEGER,
    streak_days INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX share_links_by_user ON share_links(user_id, created_at DESC);

-- Names made from the email at registration that stayed behind when the username changed: a share must not
-- show them. The seed is the one of makeUsernameSeed in identity.
UPDATE user_profiles p SET display_name = p.username
FROM users u
WHERE u.id = p.user_id AND p.display_name <> p.username
  AND p.display_name ~ ('^' || COALESCE(NULLIF(left(
        regexp_replace(lower(split_part(u.email, '@', 1)), '[^a-z0-9_]', '', 'g'), 20), ''), 'learner')
      || '_[0-9a-f]{6}$');
