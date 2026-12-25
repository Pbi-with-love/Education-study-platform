import type { BoardAnswer, BoardPublish, BoardQuery, BoardQuestion, BoardTarget, PublishableQuestion } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import type { Database } from '../../platform/db.ts';
import { recordEvents } from '../../platform/events.ts';
import { slidingWindow } from '../../platform/limiter.ts';
import type { Identity } from '../identity/index.ts';
import type { Rooms } from '../rooms/index.ts';
import type { Sessions } from '../sessions/index.ts';
import { canPublish, canRemoveAnswer, isCovered, senderOf } from './policy.ts';
import type { BoardAnswerRow, BoardQuestionRow, DiscussionRepository } from './repository.ts';

export type BoardPorts = {
  identity: Pick<Identity, 'publicProfiles'|'suspendedIds'|'requireAccount'>;
  rooms: Pick<Rooms, 'placesFor'|'primaryTopics'|'listedTopicIds'|'topicsByIds'|'reportCounts'>;
  sessions: Pick<Sessions, 'openSessionIds'>;
};
const missing = () => new AppError('QUESTION_NOT_FOUND','Question not found.',404);
const noAnswer = () => new AppError('ANSWER_NOT_FOUND','Answer not found.',404);
const invalid = () => new AppError('INVALID_STATE','This question cannot be published.',409);
const page = <T extends { at: string; id: string }>(rows: T[]) => ({
  items: rows.slice(0,20),
  nextCursor: rows.length > 20 ? rows[19].at+'_'+rows[19].id.replaceAll('-','') : null,
});

export function createBoardService(repo: DiscussionRepository, { identity, rooms, sessions }: BoardPorts) {
  const publishLimit = slidingWindow(5,24*60*60_000);
  const answerLimit = slidingWindow(10,10*60_000);

  async function publishable(me: string): Promise<PublishableQuestion[]> {
    const all = await repo.candidates(me);
    const open = await sessions.openSessionIds([...new Set(all.map(q=>q.sessionId))]);
    const rows = all.filter(q=>!open.has(q.sessionId)).slice(0,50);
    const ids = [...new Set(rows.map(q=>q.roomId))];
    const places = await rooms.placesFor(me,ids);
    const primary = await rooms.primaryTopics(ids);
    const listed = await rooms.listedTopicIds([...primary.values()]);
    const topics = await rooms.topicsByIds([...listed]);
    return rows.map(({ questionId,body,isAnonymous,askedAt,answerCount,roomId }) => {
      const id = primary.get(roomId);
      return { questionId,body,isAnonymous,askedAt:askedAt.toISOString(),answerCount,room:places.get(roomId) ?? null,
        topic: id && topics.has(id) ? {id,name:topics.get(id)!.name} : null };
    });
  }

  // Only the repository sees the identity behind an anonymous question.
  async function render(me: string, questions: BoardQuestionRow[], answers: BoardAnswerRow[], tx: Database) {
    const client = repo.within(tx);
    const accepted = await client.acceptedAnswers(questions.flatMap(q=>q.acceptedId ?? []));
    const rows = [...questions,...answers,...accepted];
    const ids = [...new Set(rows.flatMap(r=>r.author ?? []))];
    const suspended = await identity.suspendedIds(ids,tx);
    const people = await identity.publicProfiles(ids.filter(id=>!suspended.has(id)),tx);
    const counts = await rooms.reportCounts(rows.map(r=>r.id),tx);
    const topics = await rooms.topicsByIds(questions.map(q=>q.topicId),false,tx);
    function contributor(id: string | null) {
      const userId = id && people.has(id) ? id : null;
      const sender = senderOf(userId,userId ? people.get(userId) : undefined);
      return {userId,displayName:sender.name,avatarUrl:sender.avatarUrl};
    }
    const covered = (id: string) => isCovered(counts.get(id) ?? 0);
    const answer = (a: BoardAnswerRow): BoardAnswer => ({
      id:a.id,body:a.body,author:contributor(a.author),createdAt:a.at,isAccepted:a.isAccepted,
      isMine:a.author===me,isCovered:covered(a.id),
    });
    const byId = new Map(accepted.map(a=>[a.id,answer(a)]));
    const question = (q: BoardQuestionRow): BoardQuestion => ({
      id:q.id,body:q.body,topic:{id:q.topicId,name:topics.get(q.topicId)!.name},isAnonymous:q.isAnonymous,
      author:q.isAnonymous ? null : contributor(q.author),publishedAt:q.at,answerCount:q.answerCount,
      acceptedAnswer:q.acceptedId ? byId.get(q.acceptedId) ?? null : null,isMine:q.isMine,isCovered:covered(q.id),
    });
    return { questions:questions.map(question), answers:answers.map(answer) };
  }

  async function one(me: string, id: string, tx: Database) {
    const rows = await repo.within(tx).boardPage(me,{},id);
    if (!rows.length) throw missing();
    return (await render(me,rows,[],tx)).questions[0];
  }

  function publish(me: string, input: BoardPublish) {
    return repo.transaction(async (client,tx) => {
      const source = await client.sourceQuestion(me,input.questionId);
      const open = source && (await sessions.openSessionIds([source.sessionId],tx)).has(source.sessionId);
      const denial = canPublish(!!source,open,source?.accepted);
      if (denial==='QUESTION_NOT_FOUND') throw missing();
      if (denial || source.hidden) throw invalid();
      if (source.boardId) return { created:false, question:await one(me,source.boardId,tx) };
      if (!(await rooms.listedTopicIds([input.topicId],tx)).has(input.topicId)) throw new AppError('INVALID_INPUT');
      await identity.requireAccount(me,tx);
      if (!publishLimit(me)) throw new AppError('RATE_LIMITED');
      const id = await client.publish(me,input,source.anonymous);
      return { created:true, question:await one(me,id,tx) };
    });
  }

  function answer(me: string, id: string, body: string) {
    return repo.transaction(async (client,tx) => {
      await client.lockBoard(id,'answer');
      const target = await client.recipient(id);
      if (!target) throw missing();
      await identity.requireAccount(me,tx);
      const row = await client.addAnswer(id,me,body);
      if (!row) throw new AppError('ALREADY_ANSWERED','You cannot add another answer to this question.',409);
      if (!answerLimit(me)) throw new AppError('RATE_LIMITED');
      if (target.asker && target.asker!==me)
        await recordEvents(tx,[{type:'board.answered',userId:target.asker,payload:{boardQuestionId:id,answerId:row.id}}]);
      return (await render(me,[],[row],tx)).answers[0];
    });
  }

  function accept(me: string, id: string, answerId: string) {
    return repo.transaction(async (client,tx) => {
      await client.lockBoard(id,'edit');
      const q = await client.boardOwner(id,me);
      if (!q) throw missing();
      if (!q.mine) throw new AppError('NOT_ASKER','Only the asker can accept an answer.',403);
      const a = await client.answerToEdit(id,answerId,me);
      if (!a) throw noAnswer();
      if (!a.accepted) await client.acceptBoard(id,answerId);
      return one(me,id,tx);
    });
  }

  function remove(me: string, answerId: string) {
    return repo.transaction(async client => {
      const id = await client.answerParent(answerId);
      if (!id) throw noAnswer();
      await client.lockBoard(id,'edit');
      const q = await client.boardOwner(id,me);
      const a = await client.answerToEdit(id,answerId,me);
      if (!q || !a) throw noAnswer();
      if (!canRemoveAnswer(a.mine,q.mine)) throw new AppError('NOT_YOUR_ANSWER','You cannot delete this answer.',403);
      await client.removeBoardAnswer(answerId,a.mine || a.mine===null);
    });
  }

  function withdraw(me: string, id: string) {
    return repo.transaction(async client => {
      await client.lockBoard(id,'withdraw');
      const q = await client.boardOwner(id,me);
      if (!q) throw missing();
      if (!q.mine) throw new AppError('NOT_YOUR_QUESTION','Only the asker can withdraw a question.',403);
      await client.withdraw(id);
    });
  }

  async function moderate(type: BoardTarget, id: string, hide: boolean, tx: Database) {
    const client = repo.within(tx);
    const parent = type==='board_question' ? id : await client.answerParent(id);
    if (!parent) throw noAnswer();
    await client.lockBoard(parent,'withdraw');
    const row = await client.hiddenBoard(type,id);
    if (!row) throw type==='board_question' ? missing() : noAnswer();
    if (row.hidden===hide) return;
    await client.moderateBoard(type,id,hide);
    return () => {};
  }

  return {
    publishable,publish,answer,accept,remove,withdraw,moderate,
    list: (me: string, query: BoardQuery) => repo.transaction(async (client,tx) => {
      await client.boardSnapshot();
      const {items,nextCursor} = page(await client.boardPage(me,query));
      return {questions:(await render(me,items,[],tx)).questions,nextCursor};
    }),
    detail: (me: string, id: string, before?: string) => repo.transaction(async (client,tx) => {
      await client.boardSnapshot();
      const rows = await client.boardPage(me,{},id);
      if (!rows.length) throw missing();
      const {items,nextCursor} = page(await client.boardAnswers(id,before));
      const {questions,answers} = await render(me,rows,items,tx);
      return {question:questions[0],answers,nextCursor};
    }),
  };
}
