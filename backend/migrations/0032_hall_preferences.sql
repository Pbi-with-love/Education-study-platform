CREATE TABLE hall_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    visibility TEXT CHECK (visibility IN ('public', 'private')),
    visibility_revision BIGINT NOT NULL DEFAULT 0 CHECK (visibility_revision >= 0),
    catalog_version INTEGER NOT NULL DEFAULT 1,
    appearance JSONB,
    appearance_revision BIGINT NOT NULL DEFAULT 0 CHECK (appearance_revision >= 0),
    CHECK (visibility_revision + appearance_revision <= 9007199254740991)
);
