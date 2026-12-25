import { CommandFailure } from '../../../platform/logger.ts';
import type { BoardReportPayload, BoardTarget, PostReportPayload, NoteReportPayload, ReportPayload, RoomReportsResponse } from '@nexus/contracts';
import { countsAsEstablished, type Identity } from '../../identity/index.ts';
import type { Groups } from '../../groups/index.ts';
import { AppError } from '../../../platform/appError.ts';
import type { Database } from '../../../platform/db.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import { canListReports, canReport } from '../policies/policy.ts';
import type { RoomRepository } from '../repositories/repository.ts';
import { checkManagement, entryError } from './service.ts';

// `messageId` is set for type `note`: the report is stored about that message.
export type ReportedContent = (type: 'message' | 'question' | 'note' | 'post' | BoardTarget, id: string, tx?: Database) =>
  Promise<{ roomId: string | null; groupId: string | null; authorUserId: string | null; text: string; isAnonymous: boolean;
    messageId?: string } | null>;

function failure(error: unknown): never {
  if (error instanceof AppError) throw error;
  throw new CommandFailure('Report command failed', error);
}

export function createReportService(repo: RoomRepository, identity: Pick<Identity, 'requireAccount' | 'publicProfiles'>,
  reportedContent: ReportedContent, groups: Pick<Groups, 'isMember'|'lock'|'requireMember'>,
  watching: (roomId: string, userId: string) => boolean) {
  const allow = slidingWindow(10, 10 * 60_000);

  /** Anyone who sees a note as public may report it, without any way into its room or group. */
  function createForNote(userId: string, { noteId, reason }: NoteReportPayload) {
    const missing = () => new AppError('NOTE_NOT_FOUND', 'Note not found.', 404);
    return repo.transaction(async (client, tx) => {
      const place = await reportedContent('note', noteId, tx);
      if (!place) throw missing();
      if (place.groupId) await groups.lock(place.groupId, tx);
      else await client.lockForEntry(place.roomId!);
      await identity.requireAccount(userId, tx);
      const target = await reportedContent('note', noteId, tx);
      if (!target) throw missing();
      if (target.authorUserId === userId) throw new AppError('INVALID_TARGET', 'You cannot report yourself.', 403);
      const stored = { roomId: target.roomId ?? undefined, groupId: target.groupId ?? undefined,
        targetType: 'message' as const, targetId: target.messageId!, reason } as ReportPayload;
      return !!(await client.insertReport(userId, stored, target.authorUserId, target.text, false)).rowCount;
    }).catch(failure);
  }

  /** Board texts and posts: no room or group, and the reporter's age decides whether it counts. */
  function createForBoard(userId: string, input: BoardReportPayload | PostReportPayload) {
    const [type, id, missing] = 'postId' in input
      ? ['post' as const, input.postId, () => new AppError('POST_NOT_FOUND','Post not found.',404)]
      : 'boardQuestionId' in input
        ? ['board_question' as const, input.boardQuestionId, () => new AppError('QUESTION_NOT_FOUND','Question not found.',404)]
        : ['board_answer' as const, input.boardAnswerId, () => new AppError('ANSWER_NOT_FOUND','Answer not found.',404)];
    return repo.transaction(async (client, tx) => {
      const target = await reportedContent(type, id, tx);
      if (!target) throw missing();
      if (target.authorUserId === userId) throw new AppError('INVALID_TARGET','You cannot report yourself.',403);
      await identity.requireAccount(userId, tx);
      return !!(await client.insertBoardReport(userId, await countsAsEstablished(userId, tx), type, id, input.reason, target)).rowCount;
    }).catch(failure);
  }

  function create(userId: string, input: ReportPayload | NoteReportPayload | BoardReportPayload | PostReportPayload) {
    if (!allow(userId)) throw new AppError('RATE_LIMITED', 'Too many reports. Try again later.', 429);
    if (!('noteId' in input) && !('targetType' in input)) return createForBoard(userId, input);
    if (input.noteId !== undefined) return createForNote(userId, input);
    const { roomId, groupId, targetType, targetId } = input;
    return repo.transaction(async (client, tx) => {
      if (groupId !== undefined) {
        await groups.lock(groupId,tx);
        await groups.requireMember(groupId,userId,tx);
        await identity.requireAccount(userId,tx);
      } else {
        await client.lockForEntry(roomId);
        const room = (await client.findRoom(roomId)).rows[0];
        await identity.requireAccount(userId, tx);
        const member = (await client.membership(roomId, userId)).rows[0];
        const inGroup = !!room?.group_id && await groups.isMember(room.group_id, userId, tx);
        const denial = canReport(room, userId, member?.member_status, inGroup, watching(roomId, userId));
        if (denial) throw entryError(denial);
      }
      let reported: string | null = targetId;
      let content: string | null = null;
      let anonymous = false;
      if (targetType === 'user') {
        if (groupId !== undefined) {
          if (!await groups.isMember(groupId,targetId,tx))
            throw new AppError('MEMBER_NOT_FOUND','This user is not a member of the group.',404);
        } else if (!(await client.membership(roomId, targetId)).rowCount)
          throw new AppError('MEMBER_NOT_FOUND', 'This user is not a member of the room.', 404);
      } else {
        const target = await reportedContent(targetType, targetId, tx);
        if (!target || (groupId ? target.groupId !== groupId : target.roomId !== roomId)) {
          if (targetType === 'question') throw new AppError('QUESTION_NOT_FOUND', 'Question not found.', 404);
          throw new AppError('MESSAGE_NOT_FOUND', 'Message not found.', 404);
        }
        reported = target.authorUserId;
        content = target.text;
        anonymous = target.isAnonymous;
      }
      if (reported === userId) throw new AppError('INVALID_TARGET', 'You cannot report yourself.', 403);
      return !!(await client.insertReport(userId, input, reported, content, anonymous)).rowCount;
    }).catch(failure);
  }

  function list(userId: string, place: {roomId:string}|{groupId:string}): Promise<RoomReportsResponse> {
    return repo.transaction(async (client, tx) => {
      if ('groupId' in place) {
        await groups.lock(place.groupId,tx);
        if (!await groups.isMember(place.groupId,userId,tx)) checkManagement('NOT_MODERATOR');
        const members = await groups.requireMember(place.groupId,userId,tx);
        if (!members.some(m=>m.userId===userId && m.role!=='member')) checkManagement('NOT_MODERATOR');
      } else {
        const {roomId} = place;
        await client.lockForEntry(roomId);
        const room = (await client.findRoom(roomId)).rows[0];
        const caller = (await client.membership(roomId, userId)).rows[0];
        const denial = canListReports(room, { userId, role: caller?.role, memberStatus: caller?.member_status });
        checkManagement(denial);
      }
      const rows = (await client.reports(place, userId)).rows;
      const people = await identity.publicProfiles(rows.flatMap(row => row.subject ?? []), tx);
      const reports = rows.map(({ subject, ...report }) => {
        const profile = subject ? people.get(subject) : undefined;
        const reportedUser = subject && profile ? { userId: subject, username: profile.username,
          displayName: profile.displayName, avatarUrl: profile.avatarUrl } : null;
        return { ...report, createdAt: report.createdAt.toISOString(), reportedUser };
      });
      return { ok: true as const, reports };
    }).catch(failure);
  }
  return { create, list };
}
