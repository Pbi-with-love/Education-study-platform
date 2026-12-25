import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MemberCommand, ReportPayload, RoomInvite } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import {
  commandMember,
  createInvite,
  getRoomAccess,
  getRoomReports,
  revokeInvite,
  sendReport,
} from '../../../services/moderationService';
import type { CommandResult } from '../state/RoomProvider';

const REPORT_ERROR_OVERRIDES = {
  RATE_LIMITED: 'You sent many reports. Wait 10 minutes and try again.',
  MESSAGE_NOT_FOUND: 'This message has been deleted.',
  QUESTION_NOT_FOUND: 'This question is no longer available.',
} as const;

interface UseRoomAccessOptions {
  roomId: string | null;
  isStaff: boolean;
  accessEnabled: boolean;
  reportsEnabled: boolean;
}

export function useRoomAccess({
  roomId,
  isStaff,
  accessEnabled,
  reportsEnabled,
}: UseRoomAccessOptions) {
  const queryClient = useQueryClient();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (!roomId || !isStaff) {
      if (roomId) {
        queryClient.removeQueries({ queryKey: ['rooms', roomId, 'access'] });
        queryClient.removeQueries({ queryKey: ['rooms', roomId, 'reports'] });
      }
      setActionError('');
      setBusyKey(null);
    }
    return () => {
      if (roomId) {
        queryClient.removeQueries({ queryKey: ['rooms', roomId, 'access'] });
        queryClient.removeQueries({ queryKey: ['rooms', roomId, 'reports'] });
      }
    };
  }, [isStaff, queryClient, roomId]);

  const accessQuery = useQuery({
    queryKey: ['rooms', roomId ?? '', 'access'] as const,
    queryFn: () => getRoomAccess(roomId ?? ''),
    enabled: Boolean(roomId && isStaff && accessEnabled),
  });

  const reportsQuery = useQuery({
    queryKey: ['rooms', roomId ?? '', 'reports'] as const,
    queryFn: () => getRoomReports(roomId ?? ''),
    enabled: Boolean(roomId && isStaff && reportsEnabled),
  });

  const createInviteLink = useCallback(async (): Promise<
    { ok: true; invite: RoomInvite } | { ok: false; message: string }
  > => {
    if (!roomId) return { ok: false, message: 'We could not find this room.' };
    setBusyKey('create-invite');
    setActionError('');
    try {
      const res = await createInvite(roomId);
      await queryClient.invalidateQueries({ queryKey: ['rooms', roomId, 'access'] });
      return { ok: true, invite: res.invite };
    } catch (error) {
      const message = errorText(error);
      setActionError(message);
      return { ok: false, message };
    } finally {
      setBusyKey(null);
    }
  }, [queryClient, roomId]);

  const withdrawInvite = useCallback(
    async (inviteId: string): Promise<CommandResult> => {
      if (!roomId) return { ok: false, message: 'We could not find this room.' };
      setBusyKey(`revoke:${inviteId}`);
      setActionError('');
      try {
        await revokeInvite(inviteId);
        await queryClient.invalidateQueries({ queryKey: ['rooms', roomId, 'access'] });
        return { ok: true };
      } catch (error) {
        const message = errorText(error);
        setActionError(message);
        return { ok: false, message };
      } finally {
        setBusyKey(null);
      }
    },
    [queryClient, roomId],
  );

  const runMemberCommand = useCallback(
    async (
      userId: string,
      command: MemberCommand,
      key?: string,
    ): Promise<CommandResult> => {
      if (!roomId) return { ok: false, message: 'We could not find this room.' };
      const nextKey = key ?? `member:${userId}`;
      setBusyKey(nextKey);
      setActionError('');
      try {
        await commandMember(roomId, userId, command);
        if (isStaff) {
          await Promise.allSettled([
            queryClient.invalidateQueries({ queryKey: ['rooms', roomId, 'access'] }),
            queryClient.invalidateQueries({ queryKey: ['rooms', roomId, 'reports'] }),
          ]);
        }
        return { ok: true };
      } catch (error) {
        const message = errorText(error);
        setActionError(message);
        return { ok: false, message };
      } finally {
        setBusyKey(null);
      }
    },
    [isStaff, queryClient, roomId],
  );

  const submitReport = useCallback(async (payload: ReportPayload): Promise<CommandResult> => {
    try {
      await sendReport(payload);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: errorText(error, REPORT_ERROR_OVERRIDES) };
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setActionError('');
    await Promise.allSettled([accessQuery.refetch(), reportsQuery.refetch()]);
  }, [accessQuery, reportsQuery]);

  return {
    invites: accessQuery.data?.invites ?? [],
    moderators: accessQuery.data?.moderators ?? [],
    banned: accessQuery.data?.banned ?? [],
    isAccessLoading: accessQuery.isLoading,
    accessError: accessQuery.error ? errorText(accessQuery.error) : null,
    refetchAccess: () => void accessQuery.refetch(),
    reports: reportsQuery.data?.reports ?? [],
    isReportsLoading: reportsQuery.isLoading,
    reportsError: reportsQuery.error ? errorText(reportsQuery.error) : null,
    refetchReports: () => void reportsQuery.refetch(),
    refreshAll,
    busyKey,
    actionError,
    setActionError,
    createInviteLink,
    withdrawInvite,
    runMemberCommand,
    submitReport,
  };
}
