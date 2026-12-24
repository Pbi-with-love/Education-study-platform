import type { Database } from '../platform/db.ts';
export function createTopicRepository(db: Database) {
  return {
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
       LEFT JOIN room_members rm ON rm.room_id = rt.room_id
       WHERE t.is_active = true
       GROUP BY t.id
       ORDER BY room_count DESC, learner_count DESC
       LIMIT 12`);
    },
  };
}
export type TopicRepository = ReturnType<typeof createTopicRepository>;
