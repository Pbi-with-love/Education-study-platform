-- A post holds only its author's words; every quote stays a note (036) with its consent.
CREATE TABLE posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(120) NOT NULL,
  body VARCHAR(10000) NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  published_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  edited_at TIMESTAMPTZ,
  hidden_at TIMESTAMPTZ
);
CREATE INDEX posts_newest ON posts (published_at DESC, id DESC);
CREATE INDEX posts_author ON posts (author_user_id, published_at DESC, id DESC);

ALTER TABLE notes ADD COLUMN post_id UUID REFERENCES posts(id) ON DELETE SET NULL;
CREATE INDEX notes_post ON notes (post_id) WHERE post_id IS NOT NULL;

CREATE TABLE post_marks (
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_counted BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX post_marks_user ON post_marks (user_id);

ALTER TABLE reports DROP CONSTRAINT report_place,
  ADD CONSTRAINT report_place CHECK (
    (target_type IN ('board_question','board_answer','post') AND num_nonnulls(room_id,group_id)=0)
    OR (target_type IN ('message','question','user') AND num_nonnulls(room_id,group_id)=1));
DROP INDEX board_report_once;
CREATE UNIQUE INDEX board_report_once ON reports(reporter_user_id,target_type,target_id)
  WHERE target_type IN ('board_question','board_answer','post');
