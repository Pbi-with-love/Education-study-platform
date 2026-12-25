import type { ReportPayload, RoomsQuery, RoomState } from '@nexus/contracts';
import { transactional, type Pool, type Database } from '../../platform/db.ts';
type Invite = { id: string; code: string; expiresAt: Date };
type Id = { id: string };
export type LiveRooms = Map<string, { sessionId: string; online: number; state: RoomState }>;
export interface RoomRow extends Id {
  title: string;
  slug: string;
  description: string | null;
  room_type: string;
  difficulty_level: string;
  visibility: string;
  max_capacity: number;
  status: string;
  host_user_id: string;
  group_id?: string | null;
  host_name?: string | null;
  topic_name?: string | null;
  state?: RoomState;
  participant_count?: string | number;
  joined_at?: Date;
  last_joined_at?: Date;
  cover_image_url: string | null;
  active_session_id?: string | null;
  created_at: Date;
}
function methods(db: Database) {
  return {
    activeHosted(userId: string) {
      return db.query<Id>("SELECT id FROM study_rooms WHERE host_user_id=$1 AND status='active' ORDER BY id", [userId]);
    },
    lockRooms(ids: string[]) {
      return db.query('SELECT id FROM study_rooms WHERE id=ANY($1) ORDER BY id FOR NO KEY UPDATE', [ids]);
    },
    // The moderator who has been a member longest.
    successor(roomId: string, userId: string) {
      return db.query<{ user_id: string }>(
        `SELECT user_id FROM room_members WHERE room_id=$1 AND user_id<>$2 AND role='moderator' AND member_status='active'
         ORDER BY joined_at,user_id LIMIT 1`, [roomId, userId]);
    },
    async passOn(roomId: string, userId: string) {
      await db.query('UPDATE study_rooms SET host_user_id=$2 WHERE id=$1', [roomId, userId]);
      await db.query("UPDATE room_members SET role='member' WHERE room_id=$1 AND role='host' AND user_id<>$2", [roomId, userId]);
      await db.query("UPDATE room_members SET role='host', member_status='active' WHERE room_id=$1 AND user_id=$2",
        [roomId, userId]);
    },
    // The group's active room, locked.
    lockGroupRoom(groupId: string) {
      return db.query<RoomRow>(
        "SELECT * FROM study_rooms WHERE group_id=$1 AND status='active' FOR NO KEY UPDATE", [groupId]);
    },
    groupRoom(groupId: string) {
      return db.query<RoomRow>("SELECT * FROM study_rooms WHERE group_id=$1 AND status='active'", [groupId]);
    },
    groupRoomIds(groupId: string) {
      return db.query<Id>('SELECT id FROM study_rooms WHERE group_id=$1', [groupId]);
    },
    groupOfRoom(roomId: string) {
      return db.query<{ group_id: string | null }>('SELECT group_id FROM study_rooms WHERE id=$1', [roomId]);
    },
    retitle(roomId: string, title: string) {
      return db.query('UPDATE study_rooms SET title=$2 WHERE id=$1 AND title<>$2', [roomId, title]);
    },
    leaveMember(roomId: string, userId: string) {
      return db.query(
        "UPDATE room_members SET role='member', member_status='left' WHERE room_id=$1 AND user_id=$2 AND member_status='active'",
        [roomId, userId]);
    },
    deleteReportsAbout(userId: string) {
      return db.query("DELETE FROM reports WHERE target_type='user' AND (target_id=$1 OR reported_user_id=$1)", [userId]);
    },
    ownRooms(userId: string) {
      return db.query(`SELECT id,title,description,slug,room_type AS "roomType",visibility,status,created_at AS "createdAt"
        FROM study_rooms WHERE host_user_id=$1 ORDER BY created_at,id`, [userId]);
    },
    ownMemberships(userId: string) {
      return db.query(`SELECT room_id AS "roomId",role,member_status AS status,joined_at AS "joinedAt",
        last_joined_at AS "lastJoinedAt" FROM room_members WHERE user_id=$1 ORDER BY joined_at,room_id`, [userId]);
    },
    // Only what the caller sent: a report about them would expose its sender.
    ownReports(userId: string) {
      return db.query(`SELECT target_type AS "targetType",reason,created_at AS "createdAt"
        FROM reports WHERE reporter_user_id=$1 ORDER BY created_at,id`, [userId]);
    },
    insertBoardReport(userId: string, joined: string, type: import('@nexus/contracts').BoardTarget, id: string,
      reason: string, target: { authorUserId: string | null; text: string; isAnonymous: boolean }) {
      return db.query(`INSERT INTO reports(reporter_user_id,reported_user_id,target_type,target_id,reason,content,is_anonymous,is_counted,created_at)
        SELECT $1,$2,$3,$4,$5,$6,$7,sent >= $8::timestamptz + interval '168 hours',sent
        FROM (SELECT clock_timestamp() AS sent) stamp ON CONFLICT DO NOTHING`,
        [userId,target.authorUserId,type,id,reason,target.text,target.isAnonymous,joined]);
    },
    insertReport(userId: string, input: ReportPayload, reported: string | null, content: string | null, anonymous: boolean) {
      return db.query(`INSERT INTO reports(room_id,group_id,reporter_user_id,reported_user_id,target_type,target_id,reason,content,is_anonymous)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [input.roomId,input.groupId,userId,reported,input.targetType,input.targetId,input.reason,content,anonymous]);
    },
    reports(place: {roomId:string}|{groupId:string}, userId: string) {
      const room = 'roomId' in place;
      return db.query<Omit<ReportPayload, 'roomId'|'groupId'> & {
        id: string; createdAt: Date; content: string | null; isAnonymous: boolean; subject: string | null;
      }>(`SELECT id,target_type AS "targetType",target_id AS "targetId",reason,content,is_anonymous AS "isAnonymous",
          CASE WHEN NOT is_anonymous THEN reported_user_id END AS subject,created_at AS "createdAt"
        FROM reports WHERE ${room ? 'room_id' : 'group_id'}=$1 AND reported_user_id IS DISTINCT FROM $2
        ORDER BY created_at DESC,id DESC LIMIT 100`, [room ? place.roomId : place.groupId,userId]);
    },
    upsertMember(roomId: string, userId: string, role: string) {
      return db.query<Record<string, never>>(
        `
      INSERT INTO room_members (
        room_id,
        user_id,
        role,
        member_status,
        joined_at,
        last_joined_at
      )
      VALUES ($1, $2, $3, 'active', clock_timestamp(), clock_timestamp())
      ON CONFLICT (room_id, user_id) DO UPDATE
      SET member_status = 'active', last_joined_at = EXCLUDED.last_joined_at
    `,
        [roomId, userId, role],
      );
    },
    publicRooms(live: LiveRooms, { topic, level, state, q, page }: RoomsQuery, preferred: string[]) {
      // shortcut: sends all live rooms to the query, revisit at thousands of live rooms
      const values = [...live.values()];
      return db.query<RoomRow>(
        `
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.difficulty_level,
        sr.visibility,
        sr.max_capacity,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        t.name AS topic_name
      FROM study_rooms sr
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      LEFT JOIN unnest($1::uuid[], $2::int[], $3::text[]) AS live(room_id, online, state) ON live.room_id=sr.id
      WHERE sr.visibility='public' AND sr.status='active'
        AND ($4::text IS NULL OR t.slug=$4)
        AND ($5::text IS NULL OR sr.difficulty_level=$5)
        AND ($6::text IS NULL OR coalesce(live.state,'open')=$6)
        AND ($7::text IS NULL OR strpos(lower(sr.title),lower($7))>0
          OR strpos(lower(sr.description),lower($7))>0 OR strpos(lower(t.name),lower($7))>0)
      ORDER BY coalesce(rt.topic_id=ANY($9::uuid[]),false) DESC, coalesce(live.online,0) DESC, sr.created_at DESC, sr.id
      LIMIT 13 OFFSET $8
    `,
        [[...live.keys()], values.map(v => v.online), values.map(v => v.state), topic, level, state, q, (page-1)*12, preferred],
      );
    },
    allRooms({q,status,page}: import('@nexus/contracts').AdminRoomsQuery) {
      return db.query<RoomRow>(`SELECT sr.*,t.name AS topic_name FROM study_rooms sr
        LEFT JOIN room_topics rt ON rt.room_id=sr.id AND rt.is_primary
        LEFT JOIN topics t ON t.id=rt.topic_id
        WHERE sr.status=$1 AND ($2::text IS NULL OR strpos(lower(sr.title),lower($2))>0)
        ORDER BY sr.created_at DESC,sr.id DESC LIMIT 21 OFFSET $3`,
        [status === 'closed' ? 'archived' : 'active',q,(page-1)*20]);
    },
    history(userId: string) {
      return db.query<RoomRow>(
        `
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.difficulty_level,
        sr.visibility,
        sr.max_capacity,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        rm.joined_at,
        rm.last_joined_at,
        t.name AS topic_name
      FROM room_members rm
      JOIN study_rooms sr ON sr.id = rm.room_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      WHERE rm.user_id = $1 AND rm.member_status = 'active'
      ORDER BY rm.last_joined_at DESC
      LIMIT 8
    `,
        [userId],
      );
    },
    insertRoom(
      userId: string,
      title: string,
      slug: string,
      description: string | null,
      roomType: string,
      difficulty: string,
      visibility: string,
      maxCapacity: number,
      groupId: string | null = null,
    ) {
      return db.query<RoomRow>(
        `
        INSERT INTO study_rooms (
          host_user_id,
          title,
          slug,
          description,
          room_type,
          difficulty_level,
          visibility,
          max_capacity,
          status,
          group_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9)
        RETURNING *
      `,
        [userId, title, slug, description, roomType, difficulty, visibility, maxCapacity, groupId],
      );
    },
    topicByName(name: string) {
      return db.query<Id & { name: string }>(
        'SELECT id,name FROM topics WHERE lower(name)=lower($1) ORDER BY created_at,id LIMIT 1', [name],
      );
    },
    upsertTopic(slug: string, name: string, rename: boolean) {
      return db.query<Id & { name: string }>(
        `
          INSERT INTO topics (slug, name, category)
          VALUES ($1, $2, 'programming')
          ON CONFLICT (slug)
          DO UPDATE SET name = CASE WHEN $3 THEN EXCLUDED.name ELSE topics.name END
          RETURNING id, name
        `,
        [slug, name, rename],
      );
    },
    linkTopic(roomId: string, topicId: string) {
      return db.query<Record<string, never>>(
        `
          INSERT INTO room_topics (room_id, topic_id, is_primary)
          VALUES ($1, $2, true)
          ON CONFLICT (room_id, topic_id)
          DO UPDATE SET is_primary = true
        `,
        [roomId, topicId],
      );
    },
    lockForEntry(roomId: string) {
      return db.query<RoomRow>(
        `
        SELECT
          sr.*,
          t.name AS topic_name
        FROM study_rooms sr
        LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
        LEFT JOIN topics t ON t.id = rt.topic_id
        WHERE sr.id = $1
        FOR NO KEY UPDATE OF sr
      `,
        [roomId],
      );
    },
    roomCount(userId: string) {
      return db.query<{ count: string }>(
        `SELECT COUNT(DISTINCT room_id) as count FROM room_members WHERE user_id = $1`,
        [userId],
      );
    },
    touchMember(roomId: string, userId: string) {
      return db.query<Record<string, never>>(
        `
      UPDATE room_members
      SET last_joined_at = clock_timestamp()
      WHERE room_id = $1
        AND user_id = $2
    `,
        [roomId, userId],
      );
    },
    socketAccess(roomId: string, userId: string) {
      return db.query<{ status: string; member_status: string | null }>(
        `SELECT r.status, m.member_status FROM study_rooms r
         LEFT JOIN room_members m ON m.room_id=r.id AND m.user_id=$2 WHERE r.id=$1`,
        [roomId, userId],
      );
    },
    insertInvite(roomId: string, userId: string, code: string) {
      return db.query<Invite>(
        `INSERT INTO room_invites (room_id, created_by, code, expires_at)
         VALUES ($1, $2, $3, statement_timestamp() + interval '168 hours')
         ON CONFLICT (code) DO NOTHING RETURNING id, code, expires_at AS "expiresAt"`,
        [roomId, userId, code],
      );
    },
    inviteRoom(inviteId: string) {
      return db.query<{ room_id: string }>('SELECT room_id FROM room_invites WHERE id=$1', [inviteId]);
    },
    revokeInvite(inviteId: string) {
      return db.query(
        'UPDATE room_invites SET revoked_at=clock_timestamp() WHERE id=$1 AND revoked_at IS NULL',
        [inviteId],
      );
    },
    validInvite(roomId: string, code: string) {
      return db.query<Id>(
        `SELECT id FROM room_invites WHERE room_id=$1 AND code=$2
         AND revoked_at IS NULL AND expires_at > clock_timestamp()`,
        [roomId, code],
      );
    },
    liveInvites(roomId: string) {
      return db.query<Invite>(
        `SELECT id, code, expires_at AS "expiresAt" FROM room_invites
         WHERE room_id=$1 AND revoked_at IS NULL AND expires_at > clock_timestamp()
         ORDER BY created_at DESC`,
        [roomId],
      );
    },
    managedMembers(roomId: string) {
      return db.query<{ user_id: string; member_status: string }>(
        `SELECT user_id, member_status FROM room_members WHERE room_id=$1 AND
         (member_status='banned' OR (member_status='active' AND role='moderator'))`,
        [roomId],
      );
    },
    updateMember(roomId: string, userId: string, role: string, status: string) {
      return db.query(
        'UPDATE room_members SET role=$3, member_status=$4 WHERE room_id=$1 AND user_id=$2',
        [roomId, userId, role, status],
      );
    },
    roles(ids: string[]) {
      return db.query<{ room_id: string; user_id: string; role: 'host' | 'moderator' | 'member' }>(
        "SELECT room_id,user_id,role FROM room_members WHERE room_id=ANY($1) AND member_status='active'",
        [ids],
      );
    },
    mentionCandidates(roomId: string, ids: string[]) {
      return db.query<{user_id:string; member_status:string}>(
        'SELECT user_id,member_status FROM room_members WHERE room_id=$1 AND user_id=ANY($2)',[roomId,ids]);
    },
    membership(roomId: string, userId: string) {
      return db.query<{ member_status: string; role: string }>(
        'SELECT member_status, role FROM room_members WHERE room_id = $1 AND user_id = $2',
        [roomId, userId],
      );
    },
    places(userId: string, roomIds: string[]) {
      return db.query<{ id: string; slug: string; title: string; groupId: string | null; isHost: boolean;
        status: string | null }>(
        `SELECT sr.id,sr.slug,sr.title,sr.group_id AS "groupId",sr.host_user_id=$1 AS "isHost",
           rm.member_status AS status FROM study_rooms sr
         LEFT JOIN room_members rm ON rm.room_id=sr.id AND rm.user_id=$1
         WHERE sr.id=ANY($2)`, [userId, roomIds]);
    },
    async reportConnections(userId: string, only?: string[] | null) {
      const {rows} = await db.query<Id>(`
        SELECT reported_user_id AS id FROM reports WHERE reporter_user_id=$1
          AND reported_user_id IS NOT NULL AND NOT is_anonymous
          AND ($2::uuid[] IS NULL OR reported_user_id=ANY($2))
        UNION SELECT reporter_user_id FROM reports WHERE reported_user_id=$1
          AND reporter_user_id IS NOT NULL AND NOT is_anonymous
          AND ($2 IS NULL OR reporter_user_id=ANY($2))`, [userId,only]);
      return rows.map(row => row.id);
    },
    publicRoomIds() {
      return db.query<Id>(
        "SELECT id FROM study_rooms WHERE visibility='public' AND status IN ('active', 'archived')",
      );
    },
    preview(key: string) {
      const byId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key);
      return db.query<RoomRow>(
        `SELECT sr.*,t.name AS topic_name FROM study_rooms sr
         LEFT JOIN room_topics rt ON rt.room_id=sr.id AND rt.is_primary
         LEFT JOIN topics t ON t.id=rt.topic_id
         WHERE sr.id=$1 OR sr.slug=$2`, byId ? [key, null] : [null, key],
      );
    },
    findRoom(roomId: string) {
      return db.query<RoomRow>(`SELECT * FROM study_rooms WHERE id = $1 LIMIT 1`, [roomId]);
    },
    archive(roomId: string) {
      return db.query<Record<string, never>>(
        `UPDATE study_rooms SET status = 'archived' WHERE id = $1`,
        [roomId],
      );
    },
    lastSession(userId: string) {
      return db.query<RoomRow>(
        `
      SELECT
        sr.*,
        rm.last_joined_at,
        t.name AS topic_name
      FROM room_members rm
      JOIN study_rooms sr ON sr.id = rm.room_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      WHERE rm.user_id = $1 AND rm.member_status = 'active'
        AND sr.status = 'active'
      ORDER BY rm.last_joined_at DESC
      LIMIT 1
    `,
        [userId],
      );
    },
    async reportCounts(ids: string[]) {
      const { rows } = await db.query<{ id: string; n: number }>(`SELECT target_id AS id,count(*)::int AS n FROM reports
        WHERE is_counted AND status<>'dismissed' AND target_id=ANY($1) GROUP BY target_id`, [ids]);
      return new Map(rows.map(row => [row.id, row.n]));
    },
    listTopics(ids?: string[]) {
      return db.query<Id & { name: string; slug: string; category: string | null; level_hint: string | null }>(
        `SELECT t.id,t.slug,t.name,t.category,t.level_hint FROM topics t
         LEFT JOIN room_topics rt ON rt.topic_id=t.id
         LEFT JOIN study_rooms sr ON sr.id=rt.room_id
         WHERE t.is_active AND (rt.room_id IS NULL OR sr.visibility='public') AND ($1::uuid[] IS NULL OR t.id=ANY($1))
         GROUP BY t.id ORDER BY count(*) FILTER (WHERE sr.status='active') DESC,t.name,t.id LIMIT CASE WHEN $1 IS NULL THEN 100 END`, [ids],
      );
    },
    trending() {
      return db.query<{
        id: string;
        name: string;
        category: string;
        slug: string;
        level_hint: string | null;
        room_count: string;
        learner_count: string;
      }>(`SELECT t.id, t.name, t.category, t.slug, t.level_hint,
              COUNT(DISTINCT rt.room_id) AS room_count,
              COUNT(DISTINCT rm.user_id) AS learner_count
       FROM topics t
       LEFT JOIN room_topics rt ON rt.topic_id = t.id
       LEFT JOIN study_rooms sr ON sr.id = rt.room_id
       LEFT JOIN room_members rm ON rm.room_id = rt.room_id
       WHERE t.is_active = true AND (rt.room_id IS NULL OR sr.visibility = 'public')
       GROUP BY t.id
       ORDER BY room_count DESC, learner_count DESC
       LIMIT 12`);
    },
    primaryTopics(ids: string[]) {
      return db.query<{ room_id: string; topic_id: string }>(
        'SELECT room_id,topic_id FROM room_topics WHERE room_id=ANY($1) AND is_primary', [ids],
      );
    },
    titles(ids: string[]) {
      return db.query<Id & { title: string }>('SELECT id,title FROM study_rooms WHERE id=ANY($1)', [
        ids,
      ]);
    },
    topics(ids: string[], activeOnly: boolean) {
      return db.query<Id & { name: string; slug: string; category: string }>(
        'SELECT id,name,slug,category FROM topics WHERE id=ANY($1) AND (NOT $2::boolean OR is_active)',
        [ids, activeOnly],
      );
    },
  };
}
export function createRoomRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type RoomRepository = ReturnType<typeof createRoomRepository>;

type AdminRow = Omit<import('@nexus/contracts').AdminReport,
  'group'|'contentState'|'reportedUser'|'handledBy'|'handledAt'|'createdAt'> & {
  groupId: string | null; subject: string | null; handler: string | null; handledAt: Date | null; createdAt: Date;
};

export async function reportsAbout(userId: string, tx: Database) {
  return (await tx.query<Id>('SELECT id FROM reports WHERE reported_user_id=$1',[userId])).rows.map(r=>r.id);
}

export async function adminReports(userId: string, query: import('@nexus/contracts').AdminReportsQuery | Id, tx: Database) {
  const before = 'before' in query ? query.before : undefined;
  if (before && !(await tx.query('SELECT 1 FROM reports WHERE id=$1 AND reported_user_id IS DISTINCT FROM $2',
    [before,userId])).rowCount) return;
  return (await tx.query<AdminRow>(`SELECT r.id,r.status,r.target_type AS "targetType",r.target_id AS "targetId",
    r.reason,r.content,r.is_anonymous AS "isAnonymous",CASE WHEN NOT r.is_anonymous THEN r.reported_user_id END AS subject,
    r.group_id AS "groupId",CASE WHEN s.id IS NOT NULL THEN json_build_object('id',s.id,'slug',s.slug,'title',s.title,'visibility',s.visibility,'status',s.status) END AS room,
    r.created_at AS "createdAt",r.handled_by AS handler,r.handled_at AS "handledAt",r.note
    FROM reports r LEFT JOIN study_rooms s ON s.id=r.room_id
    WHERE r.reported_user_id IS DISTINCT FROM $1 AND (r.id=$2 OR r.status=$3)
      AND ($4::uuid IS NULL OR (r.created_at,r.id)<(SELECT created_at,id FROM reports WHERE id=$4))
    ORDER BY r.created_at DESC,r.id DESC LIMIT 21`,
  [userId,'id' in query ? query.id : null,'status' in query ? query.status : null,before])).rows;
}

export async function reportForUpdate(userId: string, id: string, tx: Database) {
  await tx.query('SELECT id FROM reports WHERE id=$1 FOR UPDATE',[id]);
  return (await tx.query<Pick<AdminRow,'targetId'|'targetType'|'status'|'isAnonymous'> & { roomId: string | null; groupId: string | null; isSelf: boolean }>(
    `SELECT target_type AS "targetType",target_id AS "targetId",status,room_id AS "roomId",group_id AS "groupId",is_anonymous AS "isAnonymous",
      reported_user_id IS NOT DISTINCT FROM $2 AS "isSelf" FROM reports WHERE id=$1`, [id,userId])).rows[0];
}

export function handleReport(userId: string, id: string, input: import('@nexus/contracts').AdminHandle, tx: Database) {
  return tx.query('UPDATE reports SET status=$2,note=$3,handled_by=$4,handled_at=clock_timestamp() WHERE id=$1',
    [id,input.status,input.note,userId]);
}
