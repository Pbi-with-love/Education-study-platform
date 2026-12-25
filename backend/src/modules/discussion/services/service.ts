import { AppError } from '../../../platform/appError.ts';
import type { Database } from '../../../platform/db.ts';
import type { Identity } from '../../identity/index.ts';
import type { Rooms } from '../../rooms/index.ts';
import { senderOf } from '../policies/policy.ts';
import type { DiscussionRepository } from '../repositories/repository.ts';
import type { createMessages } from './messages.ts';

export function createDiscussionService(
  repo: DiscussionRepository,
  identity: Pick<Identity, 'publicProfiles'>,
  messages: ReturnType<typeof createMessages>,
  rooms: Pick<Rooms, 'roomTitles' | 'publicRoomIds'>,
) {
  async function countMessages(userId: string, tx?: Database) {
    return Number((await (tx ? repo.within(tx) : repo).countMessages(userId)).rows[0].count);
  }
  async function getKnowledgeFeed() {
    const result = await repo.knowledgeFeed(await rooms.publicRoomIds());
    const profiles = await identity.publicProfiles(
      result.rows.flatMap((row) => row.sender_user_id ?? []),
    );
    const titles = await rooms.roomTitles(result.rows.flatMap((row) => row.room_id ?? []));

    return {
      ok: true,
      feed: result.rows.map((r) => ({
        id: r.id,
        body: r.body,
        createdAt: r.created_at,
        messageType: r.message_type,
        roomId: r.room_id,
        roomTitle: r.room_id ? (titles.get(r.room_id) ?? null) : null,
        senderName: senderOf(r.sender_user_id, r.sender_user_id ? profiles.get(r.sender_user_id) : undefined).name,
        reactionCount: Number(r.reaction_count || 0),
      })),
    };
  }

  return {
    ...messages,
    countMessages,
    getKnowledgeFeed,
    async react(
      action: 'addReaction' | 'removeReaction',
      roomId: string,
      messageId: string,
      userId: string,
      reaction: string,
    ) {
      await repo.transaction(async (client) => {
        if (!(await client.liveMessage(roomId, messageId)).rowCount)
          throw new AppError('MESSAGE_NOT_FOUND');
        await client[action](messageId, userId, reaction);
      });
    },
  };
}
export type DiscussionService = ReturnType<typeof createDiscussionService>;
