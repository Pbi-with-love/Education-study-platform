import { defaultAvatarUrl } from '../../identity/index.ts';
import type { NoteStatus, RoomPhase } from '@nexus/contracts';

export function canChat({ phase, onBreak }: { phase: RoomPhase | null; onBreak: boolean }) {
  return phase === 'PROBLEM' && !onBreak ? 'CHAT_LOCKED' : null;
}

export function canVote(isAsker: boolean) {
  return isAsker ? 'OWN_QUESTION' : null;
}

export function canAccept({ isAsker, isController }: { isAsker: boolean; isController: boolean }) {
  return isAsker || isController ? null : 'NOT_ASKER';
}

export function canDelete({ isAuthor, isHost, isModerator }: {
  isAuthor: boolean; isHost: boolean; isModerator: boolean;
}) {
  return isAuthor || isHost || isModerator;
}
// Names the sender of a message; without an id the account was deleted.
export function senderOf(userId: string | null,
  profile?: { displayName: string | null; username: string; avatarUrl?: string | null }) {
  return {
    name: profile?.displayName || profile?.username || 'Deleted user',
    avatarUrl: userId ? profile?.avatarUrl || defaultAvatarUrl(userId) : null,
  };
}

export type NoteCommand = 'share' | 'delete' | 'publish' | 'unpublish' | 'agree' | 'decline';
/** What a command does to the public status of a live note, or why it is refused. */
export function noteStep(command: NoteCommand, status: NoteStatus, { isPinner, isContributor, contributorGone }: {
  isPinner: boolean; isContributor: boolean; contributorGone: boolean;
}): { status: NoteStatus } | { error: 'NOTE_NOT_FOUND' | 'INVALID_STATE' } {
  if (command === 'agree' || command === 'decline') {
    if (!isContributor || status === 'none') return { error: 'NOTE_NOT_FOUND' };
    return { status: command === 'agree' ? 'agreed' : 'declined' };
  }
  if (!isPinner) return { error: 'NOTE_NOT_FOUND' };
  if (command === 'unpublish') return { status: status === 'declined' ? status : 'none' };
  if (command !== 'publish') return { status };
  if (contributorGone || status === 'declined') return { error: 'INVALID_STATE' };
  if (status !== 'none') return { status };
  return { status: isContributor ? 'agreed' : 'asked' };
}

export function canPublish(own: boolean, open: boolean, accepted: boolean) {
  if (!own) return 'QUESTION_NOT_FOUND';
  return open || accepted ? 'INVALID_STATE' : null;
}
export function canRemoveAnswer(author: boolean, asker: boolean) {
  return author || asker;
}
export function isCovered(count: number) {
  return count >= 3;
}

export function canMark({ isAuthor, isContributor }: { isAuthor: boolean; isContributor: boolean }) {
  return !isAuthor && !isContributor;
}
/** Most marks first, then newest; no covered post, one per author, five at most. */
export function pickNotable<T extends { id: string; authorUserId: string; marks: number; publishedAt: Date }>(
  rows: T[], covered: Set<string>) {
  const authors = new Set<string>();
  return [...rows].sort((a, b) => b.marks - a.marks || b.publishedAt.getTime() - a.publishedAt.getTime())
    .filter(row => {
      const author = row.authorUserId;
      if (covered.has(row.id) || authors.has(author)) return false;
      authors.add(author);
      return true;
    }).slice(0, 5);
}
