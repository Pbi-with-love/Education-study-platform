import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import type {
  CreateGroupPayload,
  Group,
  GroupInviteLinkResponse,
  GroupLastSessionResponse,
  GroupMessageInput,
  GroupMessageResponse,
  GroupMessagesResponse,
  GroupPreviewResponse,
  GroupResponse,
  GroupRoomResponse,
  GroupStreakResponse,
  GroupWeekResponse,
  GroupChallengeResponse,
  GroupChallenge,
  ChallengeLink,
  GroupsResponse,
  RoomReportsResponse,
} from '@nexus/contracts';
import { msUntil } from '../lib/date';
import { http, type HttpError } from '../lib/http';

const at = (groupId: string) => `/api/groups/${encodeURIComponent(groupId)}`;
const send = <T = unknown>(path: string, method: string, body?: object): Promise<T> =>
  http<T>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

export const getGroup = (groupId: string) => http<GroupResponse>(at(groupId));
export const createGroup = (payload: CreateGroupPayload) =>
  send<GroupResponse>('/api/groups', 'POST', payload);
export const updateGroup = (groupId: string, payload: Partial<CreateGroupPayload>) =>
  send<GroupResponse>(at(groupId), 'PATCH', payload);
export const joinGroup = (groupId: string, inviteCode?: string) =>
  send<GroupResponse>(`${at(groupId)}/join`, 'POST', inviteCode ? { inviteCode } : {});
export const leaveGroup = (groupId: string) => send(`${at(groupId)}/leave`, 'POST');
export const setGroupOwner = (groupId: string, userId: string) =>
  send(`${at(groupId)}/owner`, 'PUT', { userId });
export const setGroupRole = (groupId: string, userId: string, role: 'moderator' | 'member') =>
  send(`${at(groupId)}/members/${encodeURIComponent(userId)}`, 'PATCH', { role });
export const removeGroupMember = (groupId: string, userId: string) =>
  send(`${at(groupId)}/members/${encodeURIComponent(userId)}`, 'DELETE');
export const createGroupLink = (groupId: string) =>
  send<GroupInviteLinkResponse>(`${at(groupId)}/invite-link`, 'POST');
export const withdrawGroupLink = (groupId: string) => send(`${at(groupId)}/invite-link`, 'DELETE');
export const sendGroupInvitation = (groupId: string, username: string) =>
  send(`${at(groupId)}/invitations`, 'POST', { username });
/** Takes an invitation back, or declines my own. */
export const deleteGroupInvitation = (groupId: string, userId: string) =>
  send(`${at(groupId)}/invitations/${encodeURIComponent(userId)}`, 'DELETE');
export const openGroupRoom = (groupId: string) =>
  send<GroupRoomResponse>(`${at(groupId)}/room`, 'POST');
export const getGroupMessages = (groupId: string, before?: string, signal?: AbortSignal) => {
  const qs = before ? `?before=${encodeURIComponent(before)}` : '';
  return http<GroupMessagesResponse>(`${at(groupId)}/messages${qs}`, { signal });
};
export const sendGroupMessage = (
  groupId: string,
  payload: GroupMessageInput,
  signal?: AbortSignal,
) =>
  http<GroupMessageResponse>(`${at(groupId)}/messages`, {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });
export const deleteGroupMessage = (groupId: string, messageId: string) =>
  send<{ ok: true }>(`${at(groupId)}/messages/${encodeURIComponent(messageId)}`, 'DELETE');
export const getGroupReports = (groupId: string) =>
  http<RoomReportsResponse>(`${at(groupId)}/reports`);

export type GroupEntry =
  | { kind: 'member'; group: Group }
  | { kind: 'guest'; preview: GroupPreviewResponse };

/** One load for both screens: a member gets the group, anyone with a way in gets the preview. */
export async function loadGroupEntry(groupId: string, inviteCode?: string): Promise<GroupEntry> {
  try {
    const res = await http<GroupResponse>(at(groupId));
    return { kind: 'member', group: res.group };
  } catch (error) {
    if ((error as HttpError).status !== 404) throw error;
    const query = inviteCode ? `?inviteCode=${encodeURIComponent(inviteCode)}` : '';
    return {
      kind: 'guest',
      preview: await http<GroupPreviewResponse>(`${at(groupId)}/preview${query}`),
    };
  }
}

export const groupsQueryOptions = queryOptions({
  queryKey: ['groups'],
  queryFn: () => http<GroupsResponse>('/api/groups'),
});

// gcTime 0 everywhere below: nothing of a group stays in memory once I leave its page.
export const groupQueryOptions = (groupId: string, inviteCode?: string) =>
  queryOptions({
    // The code is not in the key, so taking it out of the address loads nothing again.
    queryKey: ['groups', groupId],
    queryFn: () => loadGroupEntry(groupId, inviteCode),
    gcTime: 0,
  });

export const groupRoomQueryOptions = (groupId: string) =>
  queryOptions({
    queryKey: ['groups', groupId, 'room'],
    queryFn: () => http<GroupRoomResponse>(`${at(groupId)}/room`),
    gcTime: 0,
    refetchInterval: 5_000,
  });

export const groupLastSessionQueryOptions = (groupId: string) =>
  queryOptions({
    queryKey: ['groups', groupId, 'last-session'],
    queryFn: () => http<GroupLastSessionResponse>(`${at(groupId)}/last-session`),
    gcTime: 0,
  });

export const groupStreakQueryOptions = (groupId: string) =>
  queryOptions({
    queryKey: ['groups', groupId, 'streak'],
    queryFn: () => http<GroupStreakResponse>(`${at(groupId)}/streak`),
    gcTime: 0,
  });

export interface GroupMessagesPage extends GroupMessagesResponse {
  nextBefore?: string;
}

export const groupMessagesQueryKey = (groupId: string) => ['groups', groupId, 'messages'] as const;

export const groupMessagesQueryOptions = (groupId: string) =>
  infiniteQueryOptions({
    queryKey: groupMessagesQueryKey(groupId),
    queryFn: async ({ pageParam, signal }): Promise<GroupMessagesPage> => {
      const res = await getGroupMessages(groupId, pageParam, signal);
      return { ...res, nextBefore: res.messages[0]?.id };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.nextBefore : undefined),
  });

export const groupReportsQueryOptions = (groupId: string) =>
  queryOptions({
    queryKey: ['groups', groupId, 'reports'],
    queryFn: () => getGroupReports(groupId),
    gcTime: 0,
  });

/** Everything of every group, again. The cancel matters: a first load still running would win with its older answer. */
export async function reloadGroups(client: QueryClient): Promise<void> {
  await client.cancelQueries({ queryKey: ['groups'] });
  await client.invalidateQueries({ queryKey: ['groups'] });
}

export const groupWeekQueryOptions = (groupId: string) =>
  queryOptions({
    queryKey: ['groups', groupId, 'week'],
    queryFn: ({ signal }) => http<GroupWeekResponse>(`${at(groupId)}/week`, { signal }),
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: ({ state }) => state.data ? msUntil(state.data.week.endsAt) : false,
  });

export const saveGroupGoal = (groupId: string, minutes: number | null) =>
  send<GroupWeekResponse>(`${at(groupId)}/weekly-goal`, 'PUT', { minutes });

export const groupChallengeQueryOptions = (groupId: string) =>
  queryOptions({
    queryKey: ['groups', groupId, 'challenge'],
    queryFn: ({ signal }) => http<GroupChallengeResponse>(`${at(groupId)}/challenge`, { signal }),
    gcTime: 0,
    refetchInterval: ({ state }) => {
      const challenge = state.data?.challenge;
      if (challenge?.state !== 'running') return false;
      const next = new Date(Date.parse(challenge.asOf) + 24 * 60 * 60_000 + 60_000);
      return msUntil(next.toISOString());
    },
  });

export const makeChallengeLink = (groupId: string) =>
  send<{ ok: true; link: ChallengeLink }>(`${at(groupId)}/challenge/link`, 'POST');

export const withdrawChallengeLink = (groupId: string) =>
  send<{ ok: true }>(`${at(groupId)}/challenge/link`, 'DELETE');

export const previewChallenge = (groupId: string, code: string) =>
  http<{ ok: true; from: Pick<Group, 'name' | 'icon' | 'color'> }>(
    `${at(groupId)}/challenge/preview?${new URLSearchParams({ code })}`,
  );

export const acceptChallenge = (groupId: string, code: string) =>
  send<{ ok: true; challenge: GroupChallenge }>(`${at(groupId)}/challenge/accept`, 'POST', { code });

export const stopChallenge = (groupId: string) =>
  send<{ ok: true; challenge: GroupChallenge }>(`${at(groupId)}/challenge/stop`, 'POST');
