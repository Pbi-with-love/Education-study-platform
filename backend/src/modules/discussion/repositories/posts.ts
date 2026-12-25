import type { Database } from '../../../platform/db.ts';
import { liveNotes, isPublic, type NoteRow } from './notes.ts';
import { utcBoard } from './board.ts';
type Id = { id: string };

export type PostRow = {
  id: string; authorId: string; title: string; body: string; version: number; hidden: boolean;
  editedAt: Date | null; publishedAt: Date; at: string;
};

const postFields = `p.id,p.author_user_id AS "authorId",p.title,p.body,p.version,p.hidden_at IS NOT NULL AS hidden,
  p.edited_at AS "editedAt",p.published_at AS "publishedAt",to_char(p.published_at AT TIME ZONE 'UTC',${utcBoard}) AS at`;
const marks = `(SELECT count(*)::int FROM post_marks k WHERE k.post_id=p.id AND k.is_counted)`;

export function postMethods(db: Database) {
  const notes = async (tail: string, values: unknown[]) => (await db.query<NoteRow>(`${liveNotes} ${tail}`, values)).rows;
  const posts = async (tail: string, values: unknown[]) =>
    (await db.query<PostRow>(`SELECT ${postFields} FROM posts p ${tail}`, values)).rows;
  return {
    // Read again after the wait, in a second statement.
    async lockPost(id: string, mode: 'share' | 'update') {
      await db.query(`SELECT id FROM posts WHERE id=$1 FOR ${mode === 'share' ? 'SHARE' : 'UPDATE'}`, [id]);
      return (await posts('WHERE p.id=$1', [id]))[0];
    },
    async post(id: string) {
      return (await posts('WHERE p.id=$1', [id]))[0];
    },
    async postOfNote(noteId: string) {
      return (await db.query<{ id: string | null }>('SELECT post_id AS id FROM notes WHERE id=$1', [noteId])).rows[0]?.id ?? null;
    },
    /** Messages first, then notes by id; the live ones are read again after the wait. */
    async lockNotes(ids: string[], postId: string | null) {
      const wanted = '(n.id=ANY($1) OR n.post_id=$2)';
      await db.query(`SELECT m.id FROM notes n JOIN room_messages m ON m.id=n.message_id WHERE ${wanted}
        ORDER BY m.id FOR SHARE OF m`, [ids, postId]);
      const locked = await db.query<{ id: string; postId: string | null }>(
        `SELECT n.id,n.post_id AS "postId" FROM notes n WHERE ${wanted} ORDER BY n.id FOR NO KEY UPDATE`, [ids, postId]);
      return { attached: locked.rows.filter(row => postId && row.postId === postId).map(row => row.id),
        rows: await notes(`WHERE ${wanted}`, [ids, postId]) };
    },
    attachedNotes(postId: string) {
      return notes('WHERE n.post_id=$1 ORDER BY m.created_at,m.id', [postId]);
    },
    quotes(postId: string) {
      return notes(`WHERE ${isPublic} AND n.post_id=$1 ORDER BY m.created_at,m.id`, [postId]);
    },
    async insertPost(authorId: string, title: string, body: string) {
      return (await db.query<Id>('INSERT INTO posts(author_user_id,title,body) VALUES($1,$2,$3) RETURNING id',
        [authorId, title, body])).rows[0].id;
    },
    rewritePost(id: string, title: string, body: string) {
      return db.query('UPDATE posts SET title=$2,body=$3,version=version+1,edited_at=clock_timestamp() WHERE id=$1',
        [id, title, body]);
    },
    attachNote(noteId: string, postId: string) {
      return db.query('UPDATE notes SET post_id=$2 WHERE id=$1', [noteId, postId]);
    },
    // A "no" stays; everything else is taken back.
    detachNotes(ids: string[]) {
      return db.query(`UPDATE notes SET post_id=NULL,
        public_status=CASE WHEN public_status='declined' THEN public_status ELSE 'none' END WHERE id=ANY($1)`, [ids]);
    },
    async askAgain(postId: string) {
      return (await db.query<{ id: string; senderId: string | null }>(`UPDATE notes n SET public_status='asked'
        FROM room_messages m WHERE n.post_id=$1 AND m.id=n.message_id AND n.public_status='agreed'
          AND m.sender_user_id IS DISTINCT FROM n.owner_user_id RETURNING n.id,m.sender_user_id AS "senderId"`,
        [postId])).rows;
    },
    deletePost(id: string) {
      return db.query('DELETE FROM posts WHERE id=$1', [id]);
    },
    // shortcut: every author of a post, to leave out the suspended ones; join a view above about 10,000.
    async postAuthors() {
      return (await db.query<Id>('SELECT DISTINCT author_user_id AS id FROM posts WHERE hidden_at IS NULL'))
        .rows.map(row => row.id);
    },
    postPage(authorId: string | null, without: string[], limit: number, before?: string) {
      const [at, id] = before?.split('_') ?? [];
      return posts(`WHERE p.hidden_at IS NULL AND ($1::uuid IS NULL OR p.author_user_id=$1) AND NOT p.author_user_id=ANY($2)
        AND ($3::timestamptz IS NULL OR (p.published_at,p.id)<($3,$4::uuid))
        ORDER BY p.published_at DESC,p.id DESC LIMIT $5`, [authorId, without, at ?? null, id ?? null, limit]);
    },
    async notableCandidates() {
      return (await db.query<PostRow & { marks: number }>(`SELECT ${postFields},${marks} AS marks FROM posts p
        WHERE p.hidden_at IS NULL AND p.published_at>=clock_timestamp()-interval '7 days' AND ${marks}>=5
        ORDER BY marks DESC,p.published_at DESC,p.id DESC LIMIT 100`)).rows;
    },
    async feedPosts(people: {userId: string; since: string}[], before: {at: string; id: string} | null, limit: number) {
      return (await db.query<PostRow & { feedId: string }>(`
        SELECT x.* FROM jsonb_to_recordset($1) who("userId" uuid,since timestamptz)
        CROSS JOIN LATERAL (
          SELECT ${postFields},key."feedId" FROM posts p
          CROSS JOIN LATERAL (SELECT md5(concat_ws(':','notes',p.author_user_id,p.id)) COLLATE "C" AS "feedId") key
          WHERE p.author_user_id=who."userId" AND p.published_at>=who.since AND p.hidden_at IS NULL
            AND ($2::timestamptz IS NULL OR (p.published_at,key."feedId")<($2,$3))
          ORDER BY p.published_at DESC,key."feedId" DESC LIMIT $4
        ) x ORDER BY x.at DESC,x."feedId" DESC LIMIT $4`,
        [JSON.stringify(people), before?.at, before?.id, limit])).rows;
    },
    async markStats(ids: string[], userId: string | null) {
      const { rows } = await db.query<{ id: string; count: number; mine: boolean | null }>(`SELECT post_id AS id,
        count(*) FILTER (WHERE is_counted)::int AS count,bool_or(is_counted) FILTER (WHERE user_id=$2) AS mine
        FROM post_marks WHERE post_id=ANY($1) GROUP BY post_id`, [ids, userId]);
      return new Map(rows.map(row => [row.id, row]));
    },
    async insertMark(postId: string, userId: string, counted: boolean) {
      return !!(await db.query(`INSERT INTO post_marks(post_id,user_id,is_counted) VALUES($1,$2,$3)
        ON CONFLICT DO NOTHING`, [postId, userId, counted])).rowCount;
    },
    deleteMark(postId: string, userId: string) {
      return db.query('DELETE FROM post_marks WHERE post_id=$1 AND user_id=$2', [postId, userId]);
    },
    setPostHidden(id: string, hide: boolean) {
      return db.query('UPDATE posts SET hidden_at=CASE WHEN $2 THEN clock_timestamp() END WHERE id=$1', [id, hide]);
    },
  };
}
