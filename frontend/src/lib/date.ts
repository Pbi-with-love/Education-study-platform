/** Format an ISO timestamp as an English calendar date (e.g. "24 Dec 2026"), preserving invalid input. */
export function formatDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatWeek(startsAt: string, endsAt: string, timeZone: string): string {
  const format = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  });
  return `${format.format(new Date(startsAt))} to ${format.format(Date.parse(endsAt) - 1)}`;
}

export function msUntil(iso: string): number {
  return Math.max(60_000, Date.parse(iso) - Date.now());
}

export function formatMoment(iso: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}
