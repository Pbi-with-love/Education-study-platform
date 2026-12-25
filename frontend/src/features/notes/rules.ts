import type { Note, NoteStatus } from '@nexus/contracts';
import { errorText } from '../../lib/errors';

export type NoteActionId = 'share_group' | 'share_private' | 'make_public' | 'stop_public' | 'delete';

export interface NoteActionItem {
  id: NoteActionId;
  label: string;
  destructive?: boolean;
  opensDialog?: boolean;
}

export function contributorName(contributor: { displayName: string }): string {
  return contributor.displayName || 'Deleted user';
}

export function statusText(note: {
  publicStatus: NoteStatus;
  contributor: { displayName: string };
}): string | null {
  const name = contributorName(note.contributor);
  switch (note.publicStatus) {
    case 'none':
      return null;
    case 'asked':
      return `Waiting for ${name} to agree`;
    case 'agreed':
      return 'Public';
    case 'declined':
      return `${name} does not want this to be public.`;
  }
}

export function noteActions(note: Note, _myUserId: string): NoteActionItem[] {
  const actions: NoteActionItem[] = [];

  if (note.group) {
    if (note.share === 'private') {
      actions.push({ id: 'share_group', label: `Share with ${note.group.name}` });
    } else {
      actions.push({ id: 'share_private', label: 'Only for me' });
    }
  }

  if (note.publicStatus === 'agreed') {
    actions.push({ id: 'stop_public', label: 'Stop showing publicly' });
  } else if (note.publicStatus === 'none' && note.contributor.userId !== null) {
    actions.push({ id: 'make_public', label: 'Make public', opensDialog: true });
  }

  actions.push({ id: 'delete', label: 'Delete note', destructive: true, opensDialog: true });
  return actions;
}

export function makePublicPrompt(
  note: { contributor: { userId: string | null; displayName: string } },
  myUserId: string,
): string {
  if (note.contributor.userId === myUserId) {
    return 'Everyone who is signed in to Nexus can read this, with your name.';
  }
  const name = contributorName(note.contributor);
  return `${name} is asked first. Until they agree, nobody else sees it. They can take it back at any time.`;
}

export function noteErrorText(error: unknown): string {
  return errorText(error, {
    NOTE_NOT_FOUND: 'This note is no longer there.',
    RATE_LIMITED: 'You asked many people today. Try again tomorrow.',
    INVALID_STATE: 'This note cannot be made public.',
  });
}

export const PUBLIC_NOTE_PRIVACY_TEXT =
  'The people who run the place where this was written and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves.';

/** The one menu entry of a public note: my own words I take back, others' I report. */
export function publicNoteAction(
  note: { contributor: { userId: string | null } },
  myUserId: string,
): { id: 'take_back' | 'report'; label: string; opensDialog?: boolean } {
  return note.contributor.userId === myUserId
    ? { id: 'take_back', label: 'Take back' }
    : { id: 'report', label: 'Report', opensDialog: true };
}
