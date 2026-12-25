import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GroupChallengeResponse } from '@nexus/contracts';
import {
  acceptChallenge,
  groupChallengeQueryOptions,
  groupWeekQueryOptions,
  makeChallengeLink,
  previewChallenge,
  saveGroupGoal,
  stopChallenge,
  withdrawChallengeLink,
} from '../../services/groupService';

export function useGroupWeek(groupId: string) {
  const options = groupWeekQueryOptions(groupId);
  const query = useQuery(options);
  const client = useQueryClient();

  async function save(minutes: number | null) {
    const answer = await saveGroupGoal(groupId, minutes);
    await client.cancelQueries({ queryKey: options.queryKey, exact: true });
    client.setQueryData(options.queryKey, answer);
  }

  return { ...query, save };
}

export function useGroupChallenge(groupId: string) {
  const options = groupChallengeQueryOptions(groupId);
  const query = useQuery(options);
  const client = useQueryClient();

  async function write(patch: Partial<Pick<GroupChallengeResponse, 'link' | 'challenge'>>) {
    await client.cancelQueries({ queryKey: options.queryKey, exact: true });
    client.setQueryData(options.queryKey, (previous) => previous ? { ...previous, ...patch } : undefined);
  }

  return {
    ...query,
    async make() {
      const { link } = await makeChallengeLink(groupId);
      await write({ link });
    },
    async withdraw() {
      await withdrawChallengeLink(groupId);
      await write({ link: null });
    },
    preview: (code: string) => previewChallenge(groupId, code),
    async accept(code: string) {
      const { challenge } = await acceptChallenge(groupId, code);
      await write({ challenge });
    },
    async stop() {
      const { challenge } = await stopChallenge(groupId);
      await write({ challenge });
    },
  };
}
