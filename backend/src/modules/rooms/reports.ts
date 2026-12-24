import type { ReportPayload, RoomReportsResponse } from '@nexus/contracts';
import type { Identity } from '../identity/index.ts';
import { AppError } from '../../platform/appError.ts';
import type { Database } from '../../platform/db.ts';
import { slidingWindow } from '../../platform/limiter.ts';
import { canListReports, canReport } from './policy.ts';
import type { RoomRepository } from './repository.ts';
import { entryError } from './service.ts';

export type ReportedContent = (type: 'message' | 'question', id: string, tx?: Database) =>
  Promise<{ roomId: string; authorUserId: string | null; text: string; isAnonymous: boolean } | null>;

function failure(error: unknown): never {
  if (error instanceof AppError) throw error;
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
  console.error('Report command failed', typeof code === 'string' && /^[A-Z0-9]{5}$/.test(code) ? code : 'UNKNOWN');
  throw new AppError('INTERNAL');
}

export function createReportService(repo: RoomRepository, identity: Pick<Identity, 'publicProfiles'>,
  reportedContent: ReportedContent) {
  const allow = slidingWindow(10, 10 * 60_000);

  function create(userId: string, input: ReportPayload) {
    if (!allow(userId)) throw new AppError('RATE_LIMITED', 'Too many reports. Try again later.', 429);
    const { roomId, targetType, targetId } = input;
    return repo.transaction(async (client, tx) => {
      await client.lockForEntry(roomId);
      const room = (await client.findRoom(roomId)).rows[0];
      const member = (await client.membership(roomId, userId)).rows[0];
      const denial = canReport(room, userId, member?.member_status);
      if (denial) throw entryError(denial);
      let reported: string | null = targetId;
      let content: string | null = null;
      let anonymous = false;
      if (targetType === 'user') {
        if (!(await client.membership(roomId, targetId)).rowCount)
          throw new AppError('MEMBER_NOT_FOUND', 'This user is not a member of the room.', 404);
      } else {
        const target = await reportedContent(targetType, targetId, tx);
        if (!target || target.roomId !== roomId) {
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

  function list(userId: string, roomId: string): Promise<RoomReportsResponse> {
    return repo.transaction(async (client, tx) => {
      await client.lockForEntry(roomId);
      const room = (await client.findRoom(roomId)).rows[0];
      const caller = (await client.membership(roomId, userId)).rows[0];
      const denial = canListReports(room, { userId, role: caller?.role, memberStatus: caller?.member_status });
      if (denial === 'NOT_MODERATOR') throw new AppError(denial, 'Only the host or a moderator can do this.', 403);
      if (denial) throw new AppError(denial);
      const rows = (await client.reports(roomId, userId)).rows;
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
