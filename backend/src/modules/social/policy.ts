import type { DayPart, StudyLevel } from '@nexus/contracts';

export function access(self: boolean, shares: boolean, removed: boolean) {
  const visible = shares && !removed;
  return { canFollow: !self && visible, showCounts: self || visible };
}

export type Before = { at: string; id: string } | null;
export function mergePage<T extends NonNullable<Before>>(lists: T[][], size: number) {
  const rows = lists.flat().sort((a, b) => {
    if (a.at !== b.at) return a.at > b.at ? -1 : 1;
    return a.id === b.id ? 0 : a.id > b.id ? -1 : 1;
  });
  const items = rows.slice(0, size);
  const last = items.at(-1);
  return { items, nextCursor: last && rows.length > size ? last.at + '_' + last.id : null };
}

type Profile = { topicIds: string[]; level: StudyLevel | null };
type Match = Profile & { days: Partial<Record<DayPart, number>> };
export type Suggestion = Profile & { userId: string; dayPart: DayPart | null };

function sharedPart(me: Match, them: Match) {
  let best: DayPart | null = null, count = 2;
  for (const part of ['morning','afternoon','evening','night'] as const) {
    const days = Math.min(me.days[part] ?? 0, them.days[part] ?? 0);
    if (days > count) {
      best = part;
      count = days;
    }
  }
  return best;
}

export function stillTrue(saved: Suggestion, me: Profile, them: Profile): Suggestion | null {
  const topicIds = saved.topicIds.filter(id => me.topicIds.includes(id) && them.topicIds.includes(id));
  const level = saved.level === me.level && saved.level === them.level ? saved.level : null;
  return topicIds.length ? {...saved,topicIds,level} : null;
}

export function pickBuddies(me: Match, candidates: (Match & {userId: string; tie: string})[], limit: number) {
  return candidates.flatMap(them => {
    const suggestion = stillTrue({userId: them.userId, topicIds: me.topicIds, level: me.level,
      dayPart: sharedPart(me,them)},me,them);
    if (!suggestion) return [];
    const score = suggestion.topicIds.length + Number(!!suggestion.level) + Number(!!suggestion.dayPart);
    return [{suggestion,score,tie:them.tie}];
  }).sort((a,b) => b.score-a.score || a.tie.localeCompare(b.tie)).slice(0,limit).map(row => row.suggestion);
}
