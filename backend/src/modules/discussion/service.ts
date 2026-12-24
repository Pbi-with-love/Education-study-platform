import { AppError } from '../../platform/appError.ts';
import type { Database } from '../../platform/db.ts';
import { defaultAvatarUrl, type Identity } from '../identity/index.ts';
import { entryError, type Rooms } from '../rooms/index.ts';
import type { CurrentUser } from '../../platform/currentUser.ts';
import type { QuestionService } from './questions.ts';
import { canChat } from './policy.ts';
import type { JoinMessage } from '../sessions/index.ts';
import type { DiscussionRepository } from './repository.ts';
const pageSize = 50;
export function createDiscussionService(
  repo: DiscussionRepository,
  identity: Pick<Identity, 'publicProfiles'>,
  questions: QuestionService,
  rooms: Pick<Rooms, 'roomTitles' | 'publicRoomIds' | 'readAccess'>,
) {
  const senderName = (profile?: { displayName: string | null; username: string }) =>
    profile?.displayName || profile?.username || 'Unknown';
  type MessageRows = Awaited<ReturnType<DiscussionRepository['messages']>>['rows'];
  // The rows come newest first; the messages go out oldest first.
  async function toMessages(rows: MessageRows, tx?: Database): Promise<JoinMessage[]> {
    const profiles = await identity.publicProfiles(
      rows.flatMap((row) => row.sender_user_id ?? []),
      tx,
    );
    return rows.reverse().map((message) => {
      const profile = message.sender_user_id ? profiles.get(message.sender_user_id) : undefined;
      return {
        id: message.id, questionId: message.question_id,
        body: message.body,
        messageType: message.message_type,
        createdAt: message.created_at,
        senderUserId: message.sender_user_id,
        senderName: senderName(profile),
        senderAvatarUrl: profile?.avatarUrl || defaultAvatarUrl(message.sender_user_id || 'user'),
      };
    });
  }
  async function recentMessages(roomId: string, tx?: Database) {
    const { rows } = await (tx ? repo.within(tx) : repo).messages(roomId, pageSize);
    return toMessages(rows, tx);
  }
  async function withReactions(messages: JoinMessage[]) {
    const { rows } = await repo.reactions(messages.map((m) => m.id));
    const profiles = await identity.publicProfiles(rows.map((r) => r.user_id));
    return messages.map((message) => ({
      ...message,
      createdAt: message.createdAt.toISOString(),
      reactions: rows.filter((r) => r.message_id === message.id).map((r) => ({
        reaction: r.reaction_code, userId: r.user_id, username: profiles.get(r.user_id)!.username,
      })),
    }));
  }
  async function history(roomId: string, userId: string, before?: string, inviteCode?: string) {
    const denial = await rooms.readAccess(roomId, userId, inviteCode);
    if (denial) throw entryError(denial);
    if (before && !(await repo.inRoom(roomId, before)).rowCount)
      throw new AppError('MESSAGE_NOT_FOUND', undefined, 404);
    const { rows } = await repo.messages(roomId, pageSize + 1, before);
    const messages = await withReactions(await toMessages(rows.slice(0, pageSize)));
    return { ok: true, messages, hasMore: rows.length > pageSize };
  }
  async function sendChat(
    { roomId, sessionId, user }: { roomId: string; sessionId: string; user: CurrentUser },
    { body, clientMessageId, questionId }: { body: string; clientMessageId?: string; questionId?: string },
    rhythm: () => Promise<Parameters<typeof canChat>[0]>,
  ) {
    const message = (row: { question_id: string | null; id: string; session_id: string; body: string; created_at: Date }) => ({
      id: row.id, questionId: row.question_id,
      roomId,
      sessionId: row.session_id,
      body: row.body,
      createdAt: row.created_at.toISOString(),
      senderUserId: user.id,
      senderName: user.display_name || user.username || user.email,
      senderAvatarUrl: user.avatar_url || defaultAvatarUrl(user.id),
      messageType: 'text' as const,
      clientMessageId: clientMessageId ?? null,
    });
    async function firstSend() {
      if (!clientMessageId) return;
      const row = (await repo.byClientId(user.id, clientMessageId)).rows[0];
      if (!row) return;
      if (row.room_id !== roomId) throw new AppError('INVALID_INPUT');
      if (row.deleted_at) throw new AppError('MESSAGE_NOT_FOUND', undefined, 404);
      return { message: message(row), isNew: false, question: undefined };
    }
    // Before the lock: a saved message is confirmed even when chat has been locked since.
    const saved = await firstSend();
    if (saved) return saved;
    const insert = async (client: ReturnType<DiscussionRepository['within']>) =>
      (await client.persistChat(roomId, sessionId, user.id, body, clientMessageId, questionId)).rows[0];
    if (!questionId) {
      const denial = canChat(await rhythm());
      if (denial) throw new AppError(denial);
    }
    const result = questionId ? await questions.answer({ roomId, sessionId, user }, questionId, insert)
      : { row: await insert(repo), question: undefined };
    if (result?.row) return {
      message: message({ ...result.row, session_id: sessionId, body, question_id: questionId ?? null }),
      isNew: true, question: result.question,
    };
    // The same id was inserted meanwhile. A new statement sees that row.
    const first = await firstSend();
    if (!first) throw new AppError('INTERNAL');
    return first;
  }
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
        senderName: senderName(r.sender_user_id ? profiles.get(r.sender_user_id) : undefined),
        reactionCount: Number(r.reaction_count || 0),
      })),
    };
  }

  return {
    recentMessages,
    messagesWithReactions: async (roomId: string) => withReactions(await recentMessages(roomId)),
    history,
    sendChat,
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
