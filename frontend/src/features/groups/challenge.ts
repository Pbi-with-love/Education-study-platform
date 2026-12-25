import { weeklyGoalSchema } from '@nexus/contracts';

export function parseGoal(value: string): number | undefined {
  if (!/^\d+$/.test(value.trim())) return undefined;
  const result = weeklyGoalSchema.safeParse({ minutes: Number(value) });
  return result.success ? result.data.minutes ?? undefined : undefined;
}
