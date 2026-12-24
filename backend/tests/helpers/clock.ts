// An IANA zone where it is now between 12:00 and 13:00, so times up to some
// hours ago are still on the same local day, whenever the test runs.
export function noonZone() {
  const offset = 12 - new Date().getUTCHours();
  return offset ? 'Etc/GMT' + (offset > 0 ? '-' : '+') + Math.abs(offset) : 'UTC';
}
export const dayIn = (timeZone: string, at: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
