import type { Database } from '../../../platform/db.ts';
type Id = { id: string };

export function topicMethods(db: Database) {
  return {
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
    topics(ids: string[], activeOnly: boolean) {
      return db.query<Id & { name: string; slug: string; category: string }>(
        'SELECT id,name,slug,category FROM topics WHERE id=ANY($1) AND (NOT $2::boolean OR is_active)',
        [ids, activeOnly],
      );
    },
  };
}
