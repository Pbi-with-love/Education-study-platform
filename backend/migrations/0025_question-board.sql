CREATE TABLE board_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID UNIQUE REFERENCES questions(id) ON DELETE SET NULL,
  author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_anonymous BOOLEAN NOT NULL,
  topic_id UUID NOT NULL REFERENCES topics(id),
  body VARCHAR(1000) NOT NULL,
  hidden_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX board_questions_newest ON board_questions(created_at DESC,id DESC);
CREATE INDEX board_questions_topic ON board_questions(topic_id,created_at DESC,id DESC);
CREATE INDEX board_questions_author ON board_questions(author_user_id);

CREATE TABLE board_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_question_id UUID NOT NULL REFERENCES board_questions(id) ON DELETE CASCADE,
  author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  body VARCHAR(4000) NOT NULL,
  is_accepted BOOLEAN NOT NULL DEFAULT false,
  removed_at TIMESTAMPTZ,
  hidden_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(board_question_id,author_user_id)
);
CREATE UNIQUE INDEX board_answers_accepted ON board_answers(board_question_id) WHERE is_accepted;
CREATE INDEX board_answers_newest ON board_answers(board_question_id,created_at DESC,id DESC);
CREATE INDEX board_answers_author ON board_answers(author_user_id);

ALTER TABLE reports DROP CONSTRAINT reports_check1, DROP CONSTRAINT reports_target_type_check,
  ADD CONSTRAINT report_place CHECK (
    (target_type IN ('board_question','board_answer') AND num_nonnulls(room_id,group_id)=0)
    OR (target_type IN ('message','question','user') AND num_nonnulls(room_id,group_id)=1)),
  ADD COLUMN is_counted BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX board_report_once ON reports(reporter_user_id,target_type,target_id)
  WHERE target_type IN ('board_question','board_answer');
CREATE INDEX counted_reports ON reports(target_type,target_id) WHERE is_counted;

ALTER TABLE notifications ADD COLUMN board_question_id UUID REFERENCES board_questions(id) ON DELETE CASCADE;
