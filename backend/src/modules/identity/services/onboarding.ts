import type { OnboardingPayload, OnboardingResponse } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { Database } from '../../../platform/db.ts';
import { recordEvents } from '../../../platform/events.ts';
import { validTimeZone } from './profile.ts';
import { zoneKnown, changeZone, holdUser, type AuthRepository } from '../repositories/repository.ts';

export type ActiveTopics = (ids: string[], tx?: Database) => Promise<Map<string, { name: string; slug: string }>>;

export async function saveTimeZone(userId: string, zone: string, tx: Database) {
  if (validTimeZone(zone) !== zone || !await zoneKnown(tx, zone)) return false;
  // A deletion under way holds this row: wait for it, and write nothing for a user who is gone.
  if (!(await holdUser(tx, userId)).rowCount) return true;
  if ((await changeZone(tx, userId, zone)).rowCount)
    await recordEvents(tx, [{ type: 'user.timezone_changed', userId }]);
  return true;
}

export function createOnboardingService(repo: AuthRepository, activeTopics: ActiveTopics) {
  async function get(userId: string, tx?: Database): Promise<OnboardingResponse> {
    const row = (await (tx ? repo.within(tx) : repo).onboarding(userId)).rows[0];
    const byId = await activeTopics(row.topic_ids, tx);
    const topics = row.topic_ids.flatMap(id => {
      const topic = byId.get(id);
      return topic ? [{ id, name: topic.name, slug: topic.slug }] : [];
    });
    return { ok: true, onboarding: { done: row.done, topics, level: row.study_level,
      goal: row.study_goal, timeZone: row.timezone } };
  }
  function put(userId: string, input: OnboardingPayload) {
    return repo.transaction(async (client, tx) => {
      await client.complete(userId);
      if ('topicIds' in input) {
        const { topicIds, level, goal } = input;
        await client.answers(userId, topicIds, level, goal || null);
      }
      if (input.timeZone !== undefined && !await saveTimeZone(userId, input.timeZone, tx))
        throw new AppError('INVALID_INPUT');
      // Validate against the same active topics returned to the caller. A mismatch rolls back every change.
      const saved = await get(userId, tx);
      if ('topicIds' in input && saved.onboarding.topics.length !== input.topicIds.length)
        throw new AppError('INVALID_INPUT');
      return saved;
    });
  }
  async function topicIds(userId: string) {
    return (await repo.onboarding(userId)).rows[0].topic_ids;
  }
  return { get, put, topicIds };
}
