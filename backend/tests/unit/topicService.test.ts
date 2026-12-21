import { expect, test } from 'vitest';
import { createTopicService } from '../../src/services/topicService.ts';
import { rows } from './fakes.ts';
test('converts trending counts to numbers', async () => {
  const topic = { id: 't', slug: 'trees', name: 'Trees', category: 'programming' };
  const service = createTopicService({
    repo: { trending: () => rows({ ...topic, room_count: '2', learner_count: '5', level_hint: null }) },
  });
  expect(await service.trending()).toEqual({
    ok: true,
    topics: [{ ...topic, roomCount: 2, learnerCount: 5, levelHint: null }],
  });
});
