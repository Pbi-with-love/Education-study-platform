import { weeklyGoalSchema, type GroupChallenge } from '@nexus/contracts';
import { formatMinutes } from '../progress';

export function parseGoal(value: string): number | undefined {
  if (!/^\d+$/.test(value.trim())) return undefined;
  const result = weeklyGoalSchema.safeParse({ minutes: Number(value) });
  return result.success ? result.data.minutes ?? undefined : undefined;
}

export function showTotals(challenge: GroupChallenge): boolean {
  return challenge.state === 'ended' || Date.parse(challenge.asOf) > Date.parse(challenge.startsAt);
}

export function outcomeText({ state, outcome, us, them }: GroupChallenge): string {
  if (state === 'stopped') return 'This challenge was stopped early, so there is no result.';
  if (state !== 'ended') return '';
  switch (outcome) {
    case 'won':
      return 'Your group had more timer time together in these 7 days.';
    case 'lost': {
      const result = `${them.name} had more timer time together in these 7 days.`;
      return us.minutes ? `${result} Your group studied together for ${formatMinutes(us.minutes)}.` : result;
    }
    case 'tie':
      return us.minutes ? 'Both groups had the same timer time together.' : 'Neither group completed a timer together in these 7 days.';
    default:
      return '';
  }
}
