import { describe, expect, it } from 'vitest';
import type { Note, NoteStatus } from '@nexus/contracts';
import { makePublicPrompt, noteActions, statusText } from '../../src/features/notes/rules';

const MY_ID = 'user-me';
const OTHER_ID = 'user-other';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    body: 'BFS visits nodes level by level.',
    saidAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T10:05:00.000Z',
    contributor: {
      userId: OTHER_ID,
      displayName: 'Sam Rivera',
      avatarUrl: null,
    },
    pinnedBy: {
      userId: MY_ID,
      username: 'alex',
      displayName: 'Alex Kim',
      avatarUrl: null,
    },
    question: null,
    group: null,
    share: 'private',
    publicStatus: 'none',
    post: null,
    ...overrides,
  };
}

describe('statusText (Spec 041)', () => {
  it('returns null for none', () => {
    expect(statusText(makeNote({ publicStatus: 'none' }))).toBeNull();
  });

  it('returns waiting text for asked', () => {
    expect(statusText(makeNote({ publicStatus: 'asked' }))).toBe(
      'Waiting for Sam Rivera to agree',
    );
  });

  it('returns Public for agreed', () => {
    expect(statusText(makeNote({ publicStatus: 'agreed' }))).toBe('Public');
  });

  it('returns declined text with contributor name', () => {
    expect(statusText(makeNote({ publicStatus: 'declined' }))).toBe(
      'Sam Rivera does not want this to be public.',
    );
  });

  it('uses Deleted user when contributor is deleted', () => {
    const deleted = { userId: null, displayName: 'Deleted user', avatarUrl: null };
    expect(statusText(makeNote({ publicStatus: 'asked', contributor: deleted }))).toBe(
      'Waiting for Deleted user to agree',
    );
    expect(statusText(makeNote({ publicStatus: 'declined', contributor: deleted }))).toBe(
      'Deleted user does not want this to be public.',
    );
  });
});

describe('noteActions (Spec 041)', () => {
  it.each<[NoteStatus, string[]]>([
    ['none', ['Make public', 'Write a post with this', 'Delete note']],
    ['asked', ['Write a post with this', 'Delete note']],
    ['agreed', ['Stop showing publicly', 'Write a post with this', 'Delete note']],
    ['declined', ['Delete note']],
  ])('without a group, publicStatus=%s offers %j', (publicStatus, expectedLabels) => {
    const actions = noteActions(makeNote({ publicStatus, group: null }), MY_ID);
    expect(actions.map((a) => a.label)).toEqual(expectedLabels);
    expect(actions.at(-1)).toMatchObject({ id: 'delete', destructive: true });
  });

  it('offers Share with <group> when private in a group, and Only for me when shared', () => {
    const group = { id: 'group-1', name: 'DSA Club' };

    const priv = noteActions(makeNote({ group, share: 'private', publicStatus: 'none' }), MY_ID);
    expect(priv.map((a) => a.label)).toEqual([
      'Share with DSA Club',
      'Make public',
      'Write a post with this',
      'Delete note',
    ]);

    const shared = noteActions(makeNote({ group, share: 'group', publicStatus: 'none' }), MY_ID);
    expect(shared.map((a) => a.label)).toEqual(['Only for me', 'Make public', 'Write a post with this', 'Delete note']);
  });

  it('offers Make public for own words when none, and Stop showing publicly when agreed', () => {
    const ownContributor = { userId: MY_ID, displayName: 'Alex Kim', avatarUrl: null };

    const noneActions = noteActions(
      makeNote({ contributor: ownContributor, publicStatus: 'none' }),
      MY_ID,
    );
    expect(noneActions.map((a) => a.label)).toEqual(['Make public', 'Write a post with this', 'Delete note']);

    const agreedActions = noteActions(
      makeNote({ contributor: ownContributor, publicStatus: 'agreed' }),
      MY_ID,
    );
    expect(agreedActions.map((a) => a.label)).toEqual(['Stop showing publicly', 'Write a post with this', 'Delete note']);
  });

  it('does not offer Make public for a deleted contributor, but still allows stopping if agreed', () => {
    const deleted = { userId: null, displayName: 'Deleted user', avatarUrl: null };

    const noneActions = noteActions(
      makeNote({ contributor: deleted, publicStatus: 'none' }),
      MY_ID,
    );
    expect(noneActions.map((a) => a.label)).toEqual(['Delete note']);

    const agreedActions = noteActions(
      makeNote({ contributor: deleted, publicStatus: 'agreed' }),
      MY_ID,
    );
    expect(agreedActions.map((a) => a.label)).toEqual(['Stop showing publicly', 'Delete note']);
  });
});

describe('makePublicPrompt (Spec 041)', () => {
  it('explains consent flow for another person', () => {
    expect(makePublicPrompt(makeNote(), MY_ID)).toBe(
      'Sam Rivera is asked first. Until they agree, nobody else sees it. They can take it back at any time.',
    );
  });

  it('explains immediate visibility for own words', () => {
    const own = makeNote({
      contributor: { userId: MY_ID, displayName: 'Alex Kim', avatarUrl: null },
    });
    expect(makePublicPrompt(own, MY_ID)).toBe(
      'Everyone who is signed in to Nexus can read this, with your name.',
    );
  });
});
