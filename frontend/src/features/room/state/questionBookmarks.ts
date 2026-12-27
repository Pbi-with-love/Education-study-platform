import type { Question } from '@nexus/contracts';

/** Return a new Set with `questionId` added when absent or removed when present. */
export function toggleBookmarkId(ids: ReadonlySet<string>, questionId: string): Set<string> {
  const next = new Set(ids);
  if (next.has(questionId)) {
    next.delete(questionId);
  } else {
    next.add(questionId);
  }
  return next;
}

/**
 * Return a Set containing only IDs present in `validIds`.
 * Returns `ids` unchanged when no stale entries exist.
 */
export function pruneBookmarkIds(
  ids: ReadonlySet<string>,
  validIds: ReadonlySet<string>,
): ReadonlySet<string> {
  if (ids.size === 0) {
    return ids;
  }
  let hasStale = false;
  for (const id of ids) {
    if (!validIds.has(id)) {
      hasStale = true;
      break;
    }
  }
  if (!hasStale) {
    return ids;
  }
  const next = new Set<string>();
  for (const id of ids) {
    if (validIds.has(id)) {
      next.add(id);
    }
  }
  return next;
}

/** Filter questions to those whose ID is in `ids`, preserving input order. */
export function filterBookmarkedQuestions(
  questions: readonly Question[],
  ids: ReadonlySet<string>,
): Question[] {
  return questions.filter((question) => ids.has(question.id));
}
