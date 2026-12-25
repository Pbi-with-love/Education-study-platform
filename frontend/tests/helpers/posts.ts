import type { Note, Post, PostCard } from '@nexus/contracts';
import { fixtureOtherUser, fixtureUser } from './fixtures';

export const postId = 'c0ffee00-1000-4000-8000-000000000001';
export const noteId = 'c0ffee00-1000-4000-8000-000000000002';

export const postAuthor = {
  userId: fixtureOtherUser.id,
  username: fixtureOtherUser.username,
  displayName: fixtureOtherUser.displayName,
  avatarUrl: null,
};

export function makePostCard(overrides: Partial<PostCard> = {}): PostCard {
  return {
    id: postId,
    title: 'What helped with graph traversal',
    excerpt: 'Start with the invariant.',
    author: postAuthor,
    publishedAt: '2026-12-20T10:00:00.000Z',
    editedAt: null,
    helpfulCount: 0,
    isCovered: false,
    ...overrides,
  };
}

export function makePost(overrides: Partial<Post> = {}): Post {
  const { excerpt, ...card } = makePostCard();
  return { ...card, body: excerpt, version: 3, quotes: [], notes: null, isMarked: false, canMark: true, ...overrides };
}

export function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: noteId,
    body: 'Check the direction first.',
    saidAt: '2026-12-19T10:00:00.000Z',
    createdAt: '2026-12-20T10:00:00.000Z',
    contributor: postAuthor,
    pinnedBy: { ...postAuthor, userId: fixtureUser.id, username: fixtureUser.username, displayName: fixtureUser.displayName },
    question: null,
    group: null,
    share: 'private',
    publicStatus: 'none',
    post: null,
    ...overrides,
  };
}
