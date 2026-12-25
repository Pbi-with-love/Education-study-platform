import type { CreatePostPayload, Note, UpdatePostPayload } from '@nexus/contracts';
import { contributorName } from '../notes';
import { errorText } from '../../lib/errors';

export const postTextLength = (text: string) => [...text.trim()].length;

export function noteChoiceReason(note: Note, postId?: string): string | undefined {
  if (note.contributor.userId === null) return 'This account was deleted.';
  if (note.publicStatus === 'declined') return `${contributorName(note.contributor)} does not want this to be public.`;
  if (note.post && note.post.id !== postId) return `Already in your post "${note.post.title}"`;
}

export function quotedNames(notes: Note[], userId: string): string[] {
  return [...new Map(notes.flatMap((note) => {
    const contributor = note.contributor;
    return contributor.userId && contributor.userId !== userId
      ? [[contributor.userId, contributorName(contributor)] as const]
      : [];
  })).values()];
}

export const joinNames = (names: string[]) => new Intl.ListFormat('en-GB').format(names);

export function postFormError(error: unknown, editing = false): string {
  const end = editing ? 'Nothing was saved.' : 'Nothing was published.';
  return errorText(error, {
    INVALID_STATE: `One of these notes can't be used: the person said no or deleted their account, or the note is already in another post. ${end}`,
    NOTE_NOT_FOUND: `One of these notes is no longer there. ${end}`,
    RATE_LIMITED: editing
      ? 'You changed posts 20 times in 24 hours. Try again later.'
      : 'You published 5 posts in 24 hours. Try again later.',
  });
}

export function helpfulText(count: number): string {
  return count ? `Marked helpful by ${count} ${count === 1 ? 'person' : 'people'}` : '';
}

export function postChanges(base: CreatePostPayload, current: CreatePostPayload): UpdatePostPayload {
  const title = current.title.trim();
  const body = current.body.trim();
  const changed: UpdatePostPayload = {};
  if (title !== base.title.trim()) changed.title = title;
  if (body !== base.body.trim()) changed.body = body;
  if (base.noteIds.length !== current.noteIds.length || base.noteIds.some((id) => !current.noteIds.includes(id))) {
    changed.noteIds = current.noteIds;
  }
  return changed;
}

export function postErrorCode(error: unknown): unknown {
  return (error as { code?: unknown } | null)?.code;
}
