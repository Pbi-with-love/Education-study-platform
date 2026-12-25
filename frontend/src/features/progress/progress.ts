import type { SkillNode, WeeklyMinutesItem } from '@nexus/contracts';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface WeekChartPoint {
  date: string;
  label: string;
  minutes: number;
  pct: number;
}

export type TopicBar = SkillNode & { pct: number };

/** Format a duration in minutes as "0 min", "45 min", "1 h", or "2 h 5 min". */
export function formatMinutes(n: number): string {
  const safe = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} h`;
  return `${hours} h ${mins} min`;
}

/** Format a count with a singular or plural noun ("1 session", "2 sessions"). */
export function counted(n: number, word: string): string {
  return `${n} ${n === 1 ? word : `${word}s`}`;
}

function weekdayLabel(dateText: string): string {
  const [y, m, d] = dateText.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return WEEKDAYS[day] ?? '';
}

/** Build weekly chart points in received order with the last day labeled "Today". */
export function weekChart(items: readonly WeeklyMinutesItem[]): WeekChartPoint[] {
  if (items.length === 0) return [];
  const max = items.reduce((acc, item) => Math.max(acc, item.minutes), 0);
  return items.map((item, idx) => ({
    date: item.date,
    label: idx === items.length - 1 ? 'Today' : weekdayLabel(item.date),
    minutes: item.minutes,
    pct: max > 0 ? (item.minutes / max) * 100 : 0,
  }));
}

/** Attach relative percentage widths to skills based on totalMinutes, keeping received order. */
export function topicBars(skills: readonly SkillNode[]): TopicBar[] {
  if (skills.length === 0) return [];
  const max = skills.reduce((acc, skill) => Math.max(acc, skill.totalMinutes), 0);
  return skills.map((skill) => ({
    ...skill,
    pct: max > 0 ? (skill.totalMinutes / max) * 100 : 0,
  }));
}
