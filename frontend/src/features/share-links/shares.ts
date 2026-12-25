import type { CreateSharePayload, Share, UserAchievement, UserMetricsResponse } from '@nexus/contracts';
import { counted, formatMinutes } from '../progress';

export const shareLimitText = 'You have 10 links, the most possible. Take one back first.';
export const blankShare: CreateSharePayload = {
  showName: false, badges: [], studyMinutes: false, focusMinutes: false, streakDays: false,
};

export function canMake(choice: CreateSharePayload): boolean {
  return choice.badges.length > 0 || choice.studyMinutes || choice.focusMinutes || choice.streakDays;
}

export function previewOf(
  choice: CreateSharePayload,
  name: string | null,
  achievements: readonly UserAchievement[],
  metrics: UserMetricsResponse | null,
  asOf: string,
): Share {
  return {
    name: choice.showName ? name : null,
    badges: achievements.filter(badge => choice.badges.includes(badge.code))
      .map(({ name, description, rarity }) => ({ name, description, rarity })),
    studyMinutes: choice.studyMinutes ? metrics?.totalMinutes ?? null : null,
    focusMinutes: choice.focusMinutes ? metrics?.focusMinutes ?? null : null,
    streakDays: choice.streakDays ? metrics?.currentStreak ?? null : null,
    asOf,
  };
}

export function describeShare(share: Share): string {
  const values = share.badges.map(badge => badge.name);
  if (share.studyMinutes !== null) values.push(`study time ${formatMinutes(share.studyMinutes)}`);
  if (share.focusMinutes !== null) values.push(`focus time ${formatMinutes(share.focusMinutes)}`);
  if (share.streakDays !== null) values.push(`streak ${counted(share.streakDays, 'day')}`);
  if (share.name !== null) values.push('with your name');
  return values.join(', ');
}

export function shareAddress(code: string): string {
  return `${window.location.origin}/share/${encodeURIComponent(code)}`;
}
