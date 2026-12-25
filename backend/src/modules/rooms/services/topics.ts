import type { RoomRepository } from '../repositories/repository.ts';

export function createTopicService({ repo }: { repo: Pick<RoomRepository, 'trending' | 'listTopics'> }) {
  async function trending() {
    const result = await repo.trending();

    return {
      ok: true,
      topics: result.rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        slug: r.slug,
        levelHint: r.level_hint,
        roomCount: Number(r.room_count || 0),
        learnerCount: Number(r.learner_count || 0),
      })),
    };
  }
  async function list() {
    const { rows } = await repo.listTopics();
    return { ok: true, topics: rows.map(({ level_hint, ...topic }) => ({ ...topic, levelHint: level_hint })) };
  }
  return { list, trending };
}
export type TopicService = ReturnType<typeof createTopicService>;
