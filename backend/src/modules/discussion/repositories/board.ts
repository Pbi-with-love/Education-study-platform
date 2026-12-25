import type { BoardQuery, BoardPublish, BoardTarget } from '@nexus/contracts';
import { type Database } from '../../../platform/db.ts';
type Id = { id: string };

type BoardRow = { id: string; body: string; author: string | null; at: string };
export type BoardQuestionRow = BoardRow & {
  topicId: string; isAnonymous: boolean; isMine: boolean; answerCount: number; acceptedId: string | null;
};
export type BoardAnswerRow = BoardRow & { isAccepted: boolean };
export const utcBoard = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const liveAnswer = 'removed_at IS NULL AND hidden_at IS NULL';
const answerFields = `id,body,author_user_id AS author,is_accepted AS "isAccepted",
  to_char(created_at AT TIME ZONE 'UTC',${utcBoard}) AS at`;

export function boardMethods(db: Database) {
  return {
    boardSnapshot() {
      return db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    },
    async candidates(me: string) {
      return (await db.query<{ questionId: string; roomId: string; sessionId: string; body: string;
        isAnonymous: boolean; askedAt: Date; answerCount: number }>(`
        SELECT q.id AS "questionId",q.room_id AS "roomId",q.session_id AS "sessionId",q.body,
          q.is_anonymous AS "isAnonymous",q.created_at AS "askedAt",
          (SELECT count(*)::int FROM room_messages m WHERE m.question_id=q.id AND m.deleted_at IS NULL) AS "answerCount"
        FROM questions q WHERE q.author_user_id=$1 AND q.deleted_at IS NULL AND q.accepted_message_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM board_questions b WHERE b.question_id=q.id)
        ORDER BY q.created_at DESC,q.id DESC`, [me])).rows;
    },
    async sourceQuestion(me: string, id: string) {
      await db.query('SELECT id FROM questions WHERE id=$1 AND author_user_id=$2 FOR NO KEY UPDATE', [id,me]);
      return (await db.query<{ sessionId: string; anonymous: boolean; accepted: boolean; boardId: string | null; hidden: boolean }>(
        `SELECT q.session_id AS "sessionId",q.is_anonymous AS anonymous,q.accepted_message_id IS NOT NULL AS accepted,
          b.id AS "boardId",b.hidden_at IS NOT NULL AS hidden FROM questions q
          LEFT JOIN board_questions b ON b.question_id=q.id WHERE q.id=$1 AND q.author_user_id=$2 AND q.deleted_at IS NULL`,
        [id,me])).rows[0];
    },
    async publish(me: string, input: BoardPublish, anonymous: boolean) {
      return (await db.query<Id>(`INSERT INTO board_questions(question_id,author_user_id,is_anonymous,topic_id,body)
        VALUES($1,$2,$3,$4,$5) RETURNING id`,[input.questionId,me,anonymous,input.topicId,input.body])).rows[0].id;
    },
    async boardPage(me: string, query: BoardQuery, id?: string) {
      const [at,key] = query.before?.split('_') ?? [];
      return (await db.query<BoardQuestionRow>(`
        SELECT q.id,q.body,q.topic_id AS "topicId",q.is_anonymous AS "isAnonymous",
          CASE WHEN q.is_anonymous THEN NULL ELSE q.author_user_id END AS author,
          coalesce(q.author_user_id=$1,false) AS "isMine",to_char(q.created_at AT TIME ZONE 'UTC',${utcBoard}) AS at,
          (SELECT count(*)::int FROM board_answers WHERE board_question_id=q.id AND ${liveAnswer}) AS "answerCount",
          (SELECT id FROM board_answers WHERE board_question_id=q.id AND is_accepted AND ${liveAnswer}) AS "acceptedId"
        FROM board_questions q WHERE q.hidden_at IS NULL AND ($2::uuid IS NULL OR q.id=$2)
          AND ($3::uuid IS NULL OR q.topic_id=$3) AND (NOT $4 OR q.author_user_id=$1)
          AND (NOT $5 OR NOT EXISTS (SELECT 1 FROM board_answers WHERE board_question_id=q.id AND ${liveAnswer}))
          AND ($6::timestamptz IS NULL OR (q.created_at,q.id)<($6,$7::uuid))
        ORDER BY q.created_at DESC,q.id DESC LIMIT 21`,[me,id,query.topicId,!!query.mine,!!query.unanswered,at,key])).rows;
    },
    async boardAnswers(id: string, before?: string) {
      const [at,key] = before?.split('_') ?? [];
      return (await db.query<BoardAnswerRow>(`SELECT ${answerFields} FROM board_answers
        WHERE board_question_id=$1 AND ${liveAnswer} AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid))
        ORDER BY created_at DESC,id DESC LIMIT 21`, [id,at,key])).rows;
    },
    async acceptedAnswers(ids: string[]) {
      return (await db.query<BoardAnswerRow>(`SELECT ${answerFields} FROM board_answers
        WHERE id=ANY($1) AND is_accepted AND ${liveAnswer}`,[ids])).rows;
    },
    async lockBoard(id: string, mode: 'answer'|'withdraw'|'edit') {
      const lock = mode==='answer' ? 'KEY SHARE' : mode==='withdraw' ? 'UPDATE' : 'NO KEY UPDATE';
      await db.query(`SELECT id FROM board_questions WHERE id=$1 FOR ${lock}`,[id]);
    },
    async boardOwner(id: string, me: string) {
      return (await db.query<{ mine: boolean }>(`SELECT author_user_id=$2 AS mine FROM board_questions
        WHERE id=$1 AND hidden_at IS NULL`,[id,me])).rows[0];
    },
    async recipient(id: string) {
      return (await db.query<{ asker: string | null }>(`SELECT author_user_id AS asker FROM board_questions
        WHERE id=$1 AND hidden_at IS NULL`,[id])).rows[0];
    },
    async addAnswer(id: string, me: string, body: string) {
      return (await db.query<BoardAnswerRow>(`INSERT INTO board_answers(board_question_id,author_user_id,body)
        VALUES($1,$2,$3) ON CONFLICT(board_question_id,author_user_id) DO NOTHING RETURNING ${answerFields}`,[id,me,body])).rows[0];
    },
    async answerParent(answer: string) {
      return (await db.query<{ id: string }>('SELECT board_question_id AS id FROM board_answers WHERE id=$1',[answer])).rows[0]?.id;
    },
    async answerToEdit(id: string, answer: string, me: string) {
      return (await db.query<{ mine: boolean; accepted: boolean }>(`SELECT author_user_id=$3 AS mine,is_accepted AS accepted
        FROM board_answers WHERE board_question_id=$1 AND id=$2 AND ${liveAnswer}`,[id,answer,me])).rows[0];
    },
    async acceptBoard(id: string, answer: string) {
      await db.query('UPDATE board_answers SET is_accepted=false WHERE board_question_id=$1 AND is_accepted',[id]);
      await db.query('UPDATE board_answers SET is_accepted=true WHERE id=$1',[answer]);
    },
    removeBoardAnswer(id: string, erase: boolean) {
      return db.query(erase ? 'DELETE FROM board_answers WHERE id=$1' :
        'UPDATE board_answers SET is_accepted=false,removed_at=clock_timestamp() WHERE id=$1',[id]);
    },
    withdraw(id: string) {
      return db.query('DELETE FROM board_questions WHERE id=$1',[id]);
    },
    async boardAnswerAuthor(id: string) {
      return (await db.query<{ author: string | null }>(`SELECT a.author_user_id AS author FROM board_answers a
        JOIN board_questions q ON q.id=a.board_question_id WHERE a.id=$1 AND a.removed_at IS NULL
        AND a.hidden_at IS NULL AND q.hidden_at IS NULL`,[id])).rows[0]?.author;
    },
    async boardReport(type: BoardTarget, id: string) {
      const question = type==='board_question';
      await db.query(question ? 'SELECT id FROM board_questions WHERE id=$1 FOR SHARE' :
        'SELECT q.id FROM board_questions q JOIN board_answers a ON a.board_question_id=q.id WHERE a.id=$1 FOR SHARE OF q',[id]);
      const row = (await db.query<{ authorUserId: string | null; text: string; isAnonymous: boolean }>(question
        ? `SELECT author_user_id AS "authorUserId",body AS text,is_anonymous AS "isAnonymous"
          FROM board_questions WHERE id=$1 AND hidden_at IS NULL`
        : `SELECT a.author_user_id AS "authorUserId",a.body AS text,false AS "isAnonymous" FROM board_answers a
          JOIN board_questions q ON q.id=a.board_question_id WHERE a.id=$1 AND a.removed_at IS NULL
          AND a.hidden_at IS NULL AND q.hidden_at IS NULL`,[id])).rows[0];
      return row ? { ...row, roomId: null, groupId: null } : null;
    },
    async hiddenBoard(type: BoardTarget, id: string) {
      return (await db.query<{hidden: boolean}>(type==='board_question'
        ? 'SELECT hidden_at IS NOT NULL AS hidden FROM board_questions WHERE id=$1'
        : 'SELECT hidden_at IS NOT NULL AS hidden FROM board_answers WHERE id=$1 AND removed_at IS NULL',[id])).rows[0];
    },
    moderateBoard(type: BoardTarget, id: string, hide: boolean) {
      return db.query(type==='board_question'
        ? 'UPDATE board_questions SET hidden_at=CASE WHEN $2 THEN clock_timestamp() END WHERE id=$1'
        : 'UPDATE board_answers SET hidden_at=CASE WHEN $2 THEN clock_timestamp() END,is_accepted=false WHERE id=$1',[id,hide]);
    },
  };
}
