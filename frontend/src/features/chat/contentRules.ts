export type ContentRole = 'host' | 'owner' | 'moderator' | 'member';
export type ContentAction = 'delete' | 'report';

export function contentActions({
  isAuthor,
  role,
  isWatching = false,
}: {
  isAuthor: boolean;
  role: ContentRole;
  isWatching?: boolean;
}): ContentAction[] {
  if (isWatching) return isAuthor ? [] : ['report'];
  if (isAuthor) return ['delete'];
  if (role === 'host' || role === 'owner' || role === 'moderator') return ['delete', 'report'];
  return ['report'];
}

export function reportReason(choice: string, text: string): string {
  const trimmed = text.trim();
  const result = trimmed ? `${choice}: ${trimmed}` : choice;
  return result.length <= 500 ? result : result.slice(0, 500);
}
