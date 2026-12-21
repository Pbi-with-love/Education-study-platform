import type { TopicRepository } from '../repositories/topicRepository.ts';

export function createTopicService({ repo }: { repo: TopicRepository }) {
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
  return { trending };
}
export type TopicService = ReturnType<typeof createTopicService>;
