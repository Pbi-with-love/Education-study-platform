import type { Question } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import type { Database } from '../../platform/db.ts';
import { recordEvents } from '../../platform/events.ts';
import { defaultAvatarUrl, type Identity } from '../identity/index.ts';
import type { Sessions } from '../sessions/index.ts';
import { canAccept, canChat, canVote } from './policy.ts';
import type { DiscussionRepository } from './repository.ts';

type Sender = { roomId: string; sessionId: string; user: { id: string } };
type Client = ReturnType<DiscussionRepository['within']>;
const missing = () => new AppError('QUESTION_NOT_FOUND', 'Question not found.', 404);

export function createQuestionService(repo: DiscussionRepository, identity: Pick<Identity, 'publicProfiles'>,
  sessions: Pick<Sessions, 'lockDiscussion' | 'prepareController'>) {
  async function load(sessionId: string, id?: string, tx?: Database): Promise<Question[]> {
    const { rows } = await (tx ? repo.within(tx) : repo).questions(sessionId, id);
    const profiles = await identity.publicProfiles(rows.flatMap(r => [...(r.author ? [r.author] : []),
      ...(r.sender ? [r.sender] : [])]), tx);
    function profile(userId: string | null) {
      const p = userId ? profiles.get(userId) : undefined;
      return { displayName: p?.displayName || p?.username || 'Unknown',
        avatarUrl: p?.avatarUrl || defaultAvatarUrl(userId || 'user') };
    }
    return rows.reverse().map(r => ({
      id: r.id, body: r.body, createdAt: r.created_at.toISOString(), isAnonymous: r.is_anonymous,
      author: r.author ? { userId: r.author, ...profile(r.author) } : null,
      voteCount: r.votes, answerCount: r.answers,
      acceptedAnswer: r.message ? {
        messageId: r.message, body: r.answer, createdAt: r.sent.toISOString(), senderUserId: r.sender,
        senderName: profile(r.sender).displayName, senderAvatarUrl: profile(r.sender).avatarUrl,
      } : null,
    }));
  }

  async function roomQuestions(sessionId: string, userId: string) {
    const [questions, myQuestions] = await Promise.all([load(sessionId), repo.mine(sessionId, userId)]);
    return { questions, myQuestions };
  }

  function command<T>({ roomId, sessionId, user }: Sender, id: string | undefined,
    work: (client: Client, tx: Database, userId: string) => Promise<T>, chat = false) {
    return repo.transaction(async (client, tx) => {
      const phase = await sessions.lockDiscussion(roomId, sessionId, user.id, tx);
      if (!phase || (id && !(await client.lockQuestion(roomId, sessionId, id)).rowCount)) throw missing();
      if (chat && canChat(phase)) throw new AppError('CHAT_LOCKED');
      return work(client, tx, user.id);
    }).catch((error: unknown) => {
      // Database details (including trigger errors) can contain the private author.
      if (error instanceof AppError) throw error;
      console.error('Question command failed', typeof error === 'object' && error && 'code' in error ? error.code : 'UNKNOWN');
      throw new AppError('INTERNAL');
    });
  }

  async function update(client: Client, tx: Database, sessionId: string, id: string, userId?: string) {
    const [question] = await load(sessionId, id, tx);
    return { question, mine: userId ? await client.mine(sessionId, userId) : undefined };
  }

  function ask(sender: Sender, { body, isAnonymous }: { body: string; isAnonymous: boolean }) {
    const { roomId, sessionId } = sender;
    return command(sender, undefined, async (client, tx, userId) => {
      const { id } = (await client.insertQuestion(roomId, sessionId, userId, body, isAnonymous)).rows[0];
      await recordEvents(tx, [{ type: 'question.asked', roomId, sessionId, userId, payload: { questionId: id, isAnonymous } }]);
      return update(client, tx, sessionId, id, userId);
    });
  }

  function vote(sender: Sender, { questionId, vote }: { questionId: string; vote: boolean }) {
    return command(sender, questionId, async (client, tx, userId) => {
      const denial = canVote(await client.isAsker(questionId, userId));
      if (denial) throw new AppError(denial, 'You cannot vote on your own question.', 403);
      if ((await client.vote(questionId, userId, vote)).rowCount)
        return update(client, tx, sender.sessionId, questionId, userId);
    });
  }

  async function accept(sender: Sender, { questionId, messageId }: { questionId: string; messageId: string }) {
    const { roomId, sessionId } = sender;
    const controller = await sessions.prepareController(roomId);
    return command(sender, questionId, async (client, tx, userId) => {
      const denial = canAccept({ isAsker: await client.isAsker(questionId, userId), isController: await controller(tx) === userId });
      if (denial) throw new AppError(denial, 'Only the asker or controller can accept an answer.', 403);
      const answer = (await client.answer(questionId, messageId)).rows[0];
      if (!answer) throw new AppError('MESSAGE_NOT_FOUND');
      if (!(await client.accept(questionId, messageId)).rowCount) return;
      await recordEvents(tx, [{ type: 'answer.accepted', roomId, sessionId, userId: answer.sender_user_id,
        payload: { questionId, messageId } }]);
      return update(client, tx, sessionId, questionId);
    });
  }

  function answer(sender: Sender, id: string, insert: (client: Client) => Promise<{id: string; created_at: Date} | undefined>) {
    return command(sender, id, async (client, tx) => {
      const row = await insert(client);
      if (row) return { row, question: (await load(sender.sessionId, id, tx))[0] };
    }, true);
  }
  return { ask, vote, accept, answer, roomQuestions, questionCounts: repo.questionCounts };
}
export type QuestionService = ReturnType<typeof createQuestionService>;
