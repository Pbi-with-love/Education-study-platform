import type { Pool } from '../../platform/db.ts';
import type { RoomServer } from '../../platform/socket.ts';
import type { Identity } from '../identity/index.ts';
import type { Pipeline } from '../../platform/pipeline.ts';
import { slidingWindow } from '../../platform/limiter.ts';
import type { Access, Rooms } from '../rooms/index.ts';
import type { Sessions } from '../sessions/index.ts';
import { createQuestionService } from './questions.ts';
import { createDiscussionService } from './service.ts';
import { createDiscussionRepository } from './repository.ts';
import { createRoomRoutes } from './http.ts';
import { registerDiscussion } from './socket.ts';
export function createDiscussionModule({
  pool,
  io,
  identity,
  rooms,
  sessions,
}: {
  pool: Pool;
  io: RoomServer;
  identity: Pick<Identity, 'publicProfiles'>;
  rooms: Pick<Rooms, 'roomTitles' | 'publicRoomIds' | 'readAccess' | 'memberRoles' | 'lockRoom'>;
  sessions: Pick<Sessions, 'lockDiscussion' | 'controller' | 'rhythm'>;
}) {
  const repo = createDiscussionRepository(pool);
  const questions = createQuestionService(repo, identity, sessions, rooms);
  const service = createDiscussionService(repo, identity, questions, rooms);
  const allowAsk = slidingWindow(5, 60_000);
  const allowChat = slidingWindow(5, 5000);
  return {
    reportedContent: (type: 'message' | 'question', id: string, tx: import('../../platform/db.ts').Database) =>
      repo.within(tx).reportedContent(type, id),
    roomQuestions: questions.roomQuestions, questionCounts: questions.questionCounts,
    roomRoutes: createRoomRoutes(service),
    registerSocket: (pipe: Pipeline<Access>) => registerDiscussion(pipe, io, service, sessions.rhythm, allowChat, questions, allowAsk),
    messagesWithReactions: service.messagesWithReactions,
    recentMessages: service.recentMessages,
    countMessages: service.countMessages,
  };
}
export type Discussion = ReturnType<typeof createDiscussionModule>;
