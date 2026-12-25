/** An account counts in reports and marks from 7 days on. */
export function isEstablished(createdAt: Date, at: Date) {
  return at.getTime() - createdAt.getTime() >= 168 * 60 * 60_000;
}
