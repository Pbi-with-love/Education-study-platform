/**
 * Prepends an older page of messages in server order without sorting,
 * skipping any id already present in `existing` and deduping within `page`.
 */
export function mergeOlder<T extends { id: string }>(existing: T[], page: T[]): T[] {
  if (page.length === 0) return existing;
  const seen = new Set(existing.map((m) => m.id));
  const prepended: T[] = [];
  for (const msg of page) {
    if (seen.has(msg.id)) continue;
    seen.add(msg.id);
    prepended.push(msg);
  }
  if (prepended.length === 0) return existing;
  return [...prepended, ...existing];
}

/**
 * Inserts a newly confirmed or sent message by `createdAt` (after messages
 * with the same timestamp), skipping if already present or older than the
 * currently loaded window when older pages exist.
 */
export function insertSent<T extends { id: string; createdAt: string }>(
  messages: T[],
  msg: T,
  hasOlder: boolean,
): T[] {
  if (messages.some((m) => m.id === msg.id)) {
    return messages;
  }
  if (hasOlder && messages.length > 0 && msg.createdAt < messages[0].createdAt) {
    return messages;
  }
  const insertIdx = messages.findIndex((m) => m.createdAt > msg.createdAt);
  if (insertIdx < 0) {
    return [...messages, msg];
  }
  return [...messages.slice(0, insertIdx), msg, ...messages.slice(insertIdx)];
}

/**
 * Returns whether an older page reaches or passes `held` (by id or earlier timestamp).
 */
export function reaches(
  page: readonly { id: string; createdAt: string }[],
  held: { id: string; createdAt: string },
): boolean {
  return (
    page.length > 0 &&
    (page.some((m) => m.id === held.id) || page[0].createdAt < held.createdAt)
  );
}

/**
 * Replaces everything before `snapshotFirstId` with `walkedPages` while preserving
 * the snapshot and any live messages from `snapshotFirstId` onward.
 */
export function replaceBefore<T extends { id: string }>(
  messages: T[],
  snapshotFirstId: string,
  walkedPages: T[],
): T[] {
  const idx = messages.findIndex((m) => m.id === snapshotFirstId);
  const suffix = idx >= 0 ? messages.slice(idx) : messages;
  return mergeOlder(suffix, walkedPages);
}
