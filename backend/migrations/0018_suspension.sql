ALTER TABLE users ADD COLUMN suspended_until TIMESTAMPTZ,
    ADD CHECK (suspended_until IS NULL OR status = 'suspended');

ALTER TABLE admin_actions ADD COLUMN expires_at TIMESTAMPTZ;
