import type { Database, Pool } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import type { RoomServer } from '../../platform/socket.ts';
import type { Pipeline } from '../../platform/pipeline.ts';
import { slidingWindow } from '../../platform/limiter.ts';
import type { Access, Rooms } from '../rooms/index.ts';
import type { Sessions } from '../sessions/index.ts';
import { AppError } from '../../platform/appError.ts';
import { createQuestionService } from './services/questions.ts';
import { createDiscussionService } from './services/service.ts';
import { createDiscussionRepository } from './repositories/repository.ts';
import { createMessages } from './services/messages.ts';
import { groupChat } from './services/groupChat.ts';
import type { Groups } from '../groups/index.ts';
import type { createEmitToUsers } from '../../platform/socket.ts';
import { createBoardService, type BoardPorts } from './services/board.ts';
import type { Identity } from '../identity/index.ts';
import type { BoardTarget } from '@nexus/contracts';
import { createBoardRoutes, createGroupRoutes, createNoteRoutes, createPostRoutes, createRoomRoutes } from './routes/http.ts';
import { createNoteService, type NotePorts } from './services/notes.ts';
import { registerDiscussion } from './routes/socket.ts';
import { createPostService } from './services/posts.ts';
export function createDiscussionModule({
  pool,
  io,
  identity,
  rooms,
  sessions, groups, emitToUsers, logger,
}: {
  pool: Pool;
  logger?: Logger;
  groups: Groups;
  emitToUsers: ReturnType<typeof createEmitToUsers>;
  io: RoomServer;
  identity: BoardPorts['identity'] & Pick<Identity, 'suspendedIds'>;
  rooms: BoardPorts['rooms'] & NotePorts['rooms'] & Pick<Rooms, 'roomTitles' | 'publicRoomIds' | 'memberRoles' | 'lockRoom' | 'mentionable'>;
  sessions: BoardPorts['sessions'] & Pick<Sessions, 'lockCurrentSession' | 'lockDiscussion' | 'controller' | 'rhythm'>;
}) {
  const repo = createDiscussionRepository(pool);
  const questions = createQuestionService(repo, identity, sessions, rooms);
  const allowAsk = slidingWindow(5, 60_000);
  const allowChat = slidingWindow(5, 5000);
  const messages = createMessages(repo,identity,questions,rooms,groups,allowChat);
  const service = createDiscussionService(repo,identity,messages,rooms);
  const chat = groupChat(service,groups,emitToUsers,logger);
  const notes = createNoteService(repo, { identity, rooms, groups });
  const board = createBoardService(repo,{identity,rooms,sessions});
  const posts = createPostService(repo, { identity, rooms }, notes);
  type Text = { roomId: string | null; groupId: string | null; type: 'message'|'question'|'post'|BoardTarget; id: string };
  async function moderate({roomId,groupId,type,id}: Text, hide: boolean, tx: Database) {
    const client = repo.within(tx);
    if (type==='board_question' || type==='board_answer') return board.moderate(type,id,hide,tx);
    if (type==='post') return posts.moderate(id,hide,tx);
    if (groupId && type === 'message') {
      const place = {groupId};
      const row = await client.lockContent(place,type,id);
      if (!row || (row.deleted && !row.hidden)) throw new AppError('MESSAGE_NOT_FOUND',undefined,404);
      if (row.hidden === hide) return;
      if (hide) {
        await client.deleteMessage(place,id,true);
        return () => chat.deleted(groupId,id);
      }
      await client.restoreContent(type,id);
      return () => {};
    }
    if (!roomId) throw new AppError('INVALID_INPUT');
    await rooms.lockRoom(roomId,tx);
    const current = await sessions.lockCurrentSession(roomId,tx);
    const row = await client.lockContent({roomId},type,id);
    if (!row || (row.deleted && !row.hidden)) {
      if (type === 'question') throw new AppError('QUESTION_NOT_FOUND','Question not found.',404);
      throw new AppError('MESSAGE_NOT_FOUND',undefined,404);
    }
    if (row.hidden === hide) return;
    if (!hide) {
      await client.restoreContent(type,id);
      return () => {};
    }
    if (type === 'question') {
      await client.deleteQuestion(id,true);
      return () => { io.to(roomId).emit('question:deleted',{roomId,questionId:id}); };
    }
    const { question_id } = (await client.deleteMessage({roomId},id,true)).rows[0];
    const question = current && question_id ? (await questions.load(current,question_id,tx))[0] : undefined;
    return () => {
      io.to(roomId).emit('message:deleted',{roomId,messageId:id});
      if (question) io.to(roomId).emit('question:updated',{roomId,question});
    };
  }
  return {
    hideContent: (text: Text, tx: Database) => moderate(text,true,tx),
    restoreContent: (text: Text, tx: Database) => moderate(text,false,tx),
    exportData: (userId: string, tx: Database) => repo.within(tx).ownData(userId),
    async clearGroupNoteShares(groupId: string, userId: string, tx: Database) {
      const client = repo.within(tx);
      const roomIds: string[] = [];
      for (const id of await client.sharedNoteRoomIds(userId))
        if (await rooms.groupIdOf(id, tx) === groupId) roomIds.push(id);
      await client.clearGroupShares(userId, groupId, roomIds);
    },
    async prepareRelease(userId: string, tx: Database) {
      await repo.within(tx).forgetAuthor(userId);
      return () => {};
    },
    async release(userId: string, tx: Database) {
      const rooms = await repo.within(tx).visibleRoomMessagesBy(userId);
      return () => {
        for (const { roomId, messageIds } of rooms) {
          for (let offset = 0; offset < messageIds.length; offset += 100)
            io.to(roomId).emit('room:authors-cleared', { roomId, messageIds: messageIds.slice(offset, offset + 100) });
        }
      };
    },
    boardRoutes: createBoardRoutes(board),
    postRoutes: createPostRoutes(posts),
    boardAnswerAuthor: (id: string, tx: Database) => repo.within(tx).boardAnswerAuthor(id),
    reportedContent: (type: 'message' | 'question' | 'note' | 'post' | BoardTarget, id: string, tx?: Database) =>
      type==='post' ? posts.reported(id,tx) :
      type==='board_question' || type==='board_answer' ? (tx ? repo.within(tx) : repo).boardReport(type,id) :
      type === 'note' ? notes.reported(id, tx) : (tx ? repo.within(tx) : repo).reportedContent(type, id),
    askedNote: notes.asked,
    async publicNotesBy(people: {userId: string; since: string}[], before: {at: string; id: string} | null, limit: number) {
      const contributors = await repo.publicContributors(people.map(row => row.userId));
      const hidden = await identity.suspendedIds(contributors);
      const rows = await repo.publicNotesBy(people,before,limit,[...hidden]);
      const written = await repo.feedPosts(people,before,limit);
      const card = await posts.cards(written);
      type Profiles = Awaited<ReturnType<Identity['publicProfiles']>>;
      return [...rows.map(row => ({
        userId: row.ownerId, senderId: row.senderId!, id: row.feedId, at: row.at,
        render: (profiles: Profiles) => ({ note: notes.publicNote(row,profiles), post: null }),
      })), ...written.map(row => ({
        userId: row.authorId, senderId: row.authorId, id: row.feedId, at: row.at,
        render: (profiles: Profiles) => ({ note: null, post: card(row,profiles) }),
      }))];
    },
    noteRoutes: createNoteRoutes(notes),
    async messageSender(messageId: string, tx: Database) {
      return (await repo.within(tx).messageSender(messageId)).rows[0];
    },
    async asker(questionId: string, tx: Database) {
      return (await repo.within(tx).askerOf(questionId)).rows[0]?.userId ?? null;
    },
    roomQuestions: questions.roomQuestions, questionCounts: questions.questionCounts,
    groupRoutes: createGroupRoutes(chat, notes),
    roomRoutes: createRoomRoutes(service),
    registerSocket: (pipe: Pipeline<Access>) => registerDiscussion(pipe, io, service, sessions.rhythm, allowChat, questions, allowAsk),
    messagesWithReactions: service.messagesWithReactions,
    recentMessages: service.recentMessages,
    countMessages: service.countMessages,
  };
}
export type Discussion = ReturnType<typeof createDiscussionModule>;
export { contentStates } from './repositories/repository.ts';
