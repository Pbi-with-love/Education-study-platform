// Every day here is a 'YYYY-MM-DD' string.
const addDays = (date: string, days: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

export function currentStreak(hitDays: string[], today: string) {
  const hits = new Set(hitDays);
  let day = hits.has(today) ? today : addDays(today, -1);
  let streak = 0;
  for (; hits.has(day); day = addDays(day, -1)) streak++;
  return streak;
}

export function fillDays(rows: { date: string; minutes: number }[], today: string, days: number) {
  const minutes = new Map(rows.map((row) => [row.date, row.minutes]));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1);
    return { date, minutes: minutes.get(date) ?? 0 };
  });
}

/** Minutes two members need together in one session for their group's week to count. */
export const WEEK_MINUTES = 10;

// Weeks are named by their Monday. The current one does not break a streak before it ends.
export function weekStreak(weeks: string[], thisWeek: string) {
  const hits = new Set(weeks);
  let week = hits.has(thisWeek) ? thisWeek : addDays(thisWeek, -7);
  let streak = 0;
  for (; hits.has(week); week = addDays(week, -7)) streak++;
  return { weeks: streak, thisWeek: hits.has(thisWeek) };
}
export function mondayOf(date: string) {
  return addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
}
