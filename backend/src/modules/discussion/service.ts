import { AppError } from '../../platform/appError.ts';
import type { Database } from '../../platform/db.ts';
import { defaultAvatarUrl, type Identity } from '../identity/index.ts';
import type { Rooms } from '../rooms/index.ts';
import type { JoinMessage } from '../sessions/index.ts';
import type { DiscussionRepository } from './repository.ts';
export function createDiscussionService(
  repo: DiscussionRepository,
  identity: Pick<Identity, 'publicProfiles'>,
  rooms: Pick<Rooms, 'roomTitles' | 'publicRoomIds'>,
) {
  const senderName = (profile?: { displayName: string | null; username: string }) =>
    profile?.displayName || profile?.username || 'Unknown';
  async function recentMessages(roomId: string, tx?: Database): Promise<JoinMessage[]> {
    const { rows } = await (tx ? repo.within(tx) : repo).messages(roomId);
    const profiles = await identity.publicProfiles(
      rows.flatMap((row) => row.sender_user_id ?? []),
      tx,
    );
    return rows.reverse().map((message) => {
      const profile = message.sender_user_id ? profiles.get(message.sender_user_id) : undefined;
      return {
        id: message.id,
        body: message.body,
        messageType: message.message_type,
        createdAt: message.created_at,
        senderUserId: message.sender_user_id,
        senderName: senderName(profile),
        senderAvatarUrl: profile?.avatarUrl || defaultAvatarUrl(message.sender_user_id || 'user'),
      };
    });
  }
  async function countMessages(userId: string) {
    return Number((await repo.countMessages(userId)).rows[0].count);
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
        senderName: senderName(r.sender_user_id ? profiles.get(r.sender_user_id) : undefined),
        reactionCount: Number(r.reaction_count || 0),
      })),
    };
  }

  return {
    recentMessages,
    async messagesWithReactions(roomId: string) {
      const messages = await recentMessages(roomId);
      const { rows } = await repo.reactions(messages.map((m) => m.id));
      const profiles = await identity.publicProfiles(rows.map((r) => r.user_id));
      return messages.map((message) => ({
        ...message,
        createdAt: message.createdAt.toISOString(),
        reactions: rows.filter((r) => r.message_id === message.id).map((r) => ({
          reaction: r.reaction_code, userId: r.user_id, username: profiles.get(r.user_id)!.username,
        })),
      }));
    },
    countMessages,
    getKnowledgeFeed,
    recordChat: repo.persistChat,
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
