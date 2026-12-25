CREATE TABLE desks (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    slots TEXT[] NOT NULL DEFAULT ARRAY[NULL,NULL,NULL,NULL,NULL,NULL]::text[]
      CHECK (array_ndims(slots) = 1 AND cardinality(slots) = 6),
    is_visible BOOLEAN NOT NULL DEFAULT false,
    surprises_on BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE surprise_draws (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    item_key VARCHAR(40),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, day)
);
CREATE UNIQUE INDEX surprise_draws_item ON surprise_draws (user_id, item_key) WHERE item_key IS NOT NULL;
ALTER TABLE achievements DROP CONSTRAINT achievements_condition_type_check;
ALTER TABLE achievements ADD CONSTRAINT achievements_condition_type_check
    CHECK (condition_type IS NULL OR condition_type IN ('streak', 'hours', 'rooms', 'contributions', 'goals'));
