import { useQuery, useQueryClient } from '@tanstack/react-query';
import { groupChallengeQueryOptions, groupWeekQueryOptions, saveGroupGoal } from '../../services/groupService';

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
  return useQuery(groupChallengeQueryOptions(groupId));
}
