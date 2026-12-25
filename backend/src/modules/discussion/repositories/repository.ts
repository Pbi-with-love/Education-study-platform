import { transactional, type Pool, type Database } from '../../../platform/db.ts';
import { messageMethods, location, type Place } from './messages.ts';
import { questionMethods } from './questions.ts';
import { noteMethods } from './notes.ts';
import { boardMethods } from './board.ts';
import { postMethods } from './posts.ts';
export type { Place } from './messages.ts';
export type { NoteRow } from './notes.ts';
export type { PostRow } from './posts.ts';
export type { BoardQuestionRow, BoardAnswerRow } from './board.ts';

function methods(db: Database) {
  const notes = noteMethods(db);
  return {
    ...notes,
    ...boardMethods(db),
    ...postMethods(db),
    ...messageMethods(db),
    ...questionMethods(db),
    // Erases what the user had already deleted and locks what stays, in lock order.
    async forgetAuthor(userId: string) {
      await db.query('SELECT id FROM questions WHERE author_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM questions WHERE author_user_id=$1 AND deleted_at IS NOT NULL AND hidden_at IS NULL', [userId]);
      await db.query('SELECT id FROM room_messages WHERE sender_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM room_messages WHERE sender_user_id=$1 AND deleted_at IS NOT NULL AND hidden_at IS NULL', [userId]);
      await db.query('SELECT id FROM board_questions WHERE author_user_id=$1 ORDER BY id FOR UPDATE', [userId]);
      await db.query('SELECT id FROM board_answers WHERE author_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM board_answers WHERE author_user_id=$1 AND removed_at IS NOT NULL', [userId]);
    },
    async ownData(userId: string) {
      const rows = async (sql: string) => (await db.query(sql, [userId])).rows;
      // Reactions and votes name only the room: what they point to is usually somebody else's.
      return {
        messages: await rows(`SELECT id,group_id AS "groupId",room_id AS "roomId",body,created_at AS "createdAt",deleted_at AS "deletedAt"
          FROM room_messages WHERE sender_user_id=$1 ORDER BY created_at,id`),
        questions: await rows(`SELECT id,room_id AS "roomId",body,is_anonymous AS "isAnonymous",created_at AS "createdAt",
          deleted_at AS "deletedAt" FROM questions WHERE author_user_id=$1 ORDER BY created_at,id`),
        reactions: await rows(`SELECT m.room_id AS "roomId",r.reaction_code AS reaction,r.created_at AS "createdAt"
          FROM message_reactions r JOIN room_messages m ON m.id=r.message_id WHERE r.user_id=$1 ORDER BY r.created_at,r.message_id`),
        votes: await rows(`SELECT q.room_id AS "roomId",v.created_at AS "createdAt"
          FROM question_votes v JOIN questions q ON q.id=v.question_id WHERE v.user_id=$1 ORDER BY v.created_at,v.question_id`),
        notes: await notes.ownNotes(userId),
        posts: await rows(`SELECT title,body,published_at AS "publishedAt",edited_at AS "editedAt" FROM posts
          WHERE author_user_id=$1 ORDER BY published_at,id`),
        postMarks: await rows('SELECT created_at AS "createdAt" FROM post_marks WHERE user_id=$1 ORDER BY created_at,post_id'),
        boardQuestions: await rows(`SELECT id,body,is_anonymous AS "isAnonymous",created_at AS "createdAt"
          FROM board_questions WHERE author_user_id=$1 ORDER BY created_at,id`),
        boardAnswers: await rows(`SELECT id,body,created_at AS "createdAt" FROM board_answers
          WHERE author_user_id=$1 ORDER BY created_at,id`),
      };
    },
    async reportedContent(type: 'question' | 'message', id: string) {
      const result = await db.query<{ roomId: string | null; groupId: string | null; authorUserId: string | null; text: string; isAnonymous: boolean }>(
        type === 'question'
          ? `SELECT room_id AS "roomId",NULL AS "groupId",author_user_id AS "authorUserId",body AS text,is_anonymous AS "isAnonymous"
             FROM questions WHERE id=$1`
          : `SELECT room_id AS "roomId",group_id AS "groupId",sender_user_id AS "authorUserId",body AS text,false AS "isAnonymous"
             FROM room_messages WHERE id=$1`, [id]);
      return result.rows[0] ?? null;
    },
    async lockContent(place: Place, type: 'question'|'message', id: string) {
      const {column,value} = location(place);
      if (type === 'question') {
        await db.query('SELECT id FROM questions WHERE room_id=$1 AND id=$2 FOR NO KEY UPDATE',[value,id]);
      } else {
        const link = (await this.messageLink(place,id)).rows[0];
        if (link?.question_id) await db.query('SELECT id FROM questions WHERE id=$1 FOR NO KEY UPDATE',[link.question_id]);
        await db.query(`SELECT id FROM room_messages WHERE ${column}=$1 AND id=$2 FOR NO KEY UPDATE`,[value,id]);
      }
      return (await db.query<{ hidden: boolean; deleted: boolean }>(type === 'question'
        ? 'SELECT hidden_at IS NOT NULL AS hidden,deleted_at IS NOT NULL AS deleted FROM questions WHERE room_id=$1 AND id=$2'
        : `SELECT hidden_at IS NOT NULL AS hidden,deleted_at IS NOT NULL AS deleted FROM room_messages WHERE ${column}=$1 AND id=$2`,
      [value,id])).rows[0];
    },
    restoreContent(type: 'question'|'message', id: string) {
      return db.query(type === 'question'
        ? 'UPDATE questions SET hidden_at=NULL,deleted_at=NULL WHERE id=$1 AND hidden_at IS NOT NULL'
        : 'UPDATE room_messages SET hidden_at=NULL,deleted_at=NULL WHERE id=$1 AND hidden_at IS NOT NULL',[id]);
    },
  };
}
export function createDiscussionRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type DiscussionRepository = ReturnType<typeof createDiscussionRepository>;

export async function contentStates(targets: {targetType: string; targetId: string}[], tx: Database) {
  const ids = (type: string) => targets.filter(t=>t.targetType===type).map(t=>t.targetId);
  const { rows } = await tx.query<{ id: string; type: string; state: 'visible'|'hidden'|'gone' }>(
    `SELECT id,type,CASE WHEN hidden_at IS NOT NULL THEN 'hidden' WHEN deleted_at IS NULL THEN 'visible' ELSE 'gone' END AS state
     FROM (SELECT id,'question' AS type,hidden_at,deleted_at FROM questions WHERE id=ANY($1)
       UNION ALL SELECT id,'message',hidden_at,deleted_at FROM room_messages WHERE id=ANY($2)
       UNION ALL SELECT id,'board_question',hidden_at,NULL FROM board_questions WHERE id=ANY($3)
       UNION ALL SELECT id,'board_answer',hidden_at,removed_at FROM board_answers WHERE id=ANY($4)
       UNION ALL SELECT id,'post',hidden_at,NULL FROM posts WHERE id=ANY($5)) texts`,
    [ids('question'),ids('message'),ids('board_question'),ids('board_answer'),ids('post')]);
  return new Map(rows.map(row=>[row.type+row.id,row.state]));
}
