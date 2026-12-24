ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'user'
    CHECK (role IN ('user','admin')), ADD CHECK (role <> 'admin' OR status = 'active');

ALTER TABLE reports
    ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
    ADD COLUMN handled_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN handled_at TIMESTAMPTZ,
    ADD COLUMN note VARCHAR(500),
    ADD CHECK ((handled_at IS NULL) = (status = 'open'));
CREATE INDEX reports_by_status ON reports(status,created_at DESC,id DESC);

ALTER TABLE room_messages ADD COLUMN hidden_at TIMESTAMPTZ,
    ADD CHECK (hidden_at IS NULL OR deleted_at IS NOT NULL);
ALTER TABLE questions ADD COLUMN hidden_at TIMESTAMPTZ,
    ADD CHECK (hidden_at IS NULL OR deleted_at IS NOT NULL);

CREATE TABLE admin_actions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(40) NOT NULL,
    target_type VARCHAR(20) NOT NULL,
    target_id UUID,
    target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    report_id UUID REFERENCES reports(id) ON DELETE SET NULL,
    reason VARCHAR(500) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX admin_actions_by_date ON admin_actions(created_at DESC,id DESC);
