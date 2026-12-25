import type { Page } from '@playwright/test';
import type { CreatePostPayload, Note, NotesAboutMeResponse, Post, PostCard } from '@nexus/contracts';
import { E2E_ORIGIN } from './origin';
import { fixtureUser } from '../../tests/helpers/fixtures';
import { makeNote, makePost, makePostCard, postAuthor, postId } from '../../tests/helpers/posts';

export const readerPostId = postId;
export const myPostId = 'c0ffee00-1000-4000-8000-000000000003';
export const newPostId = 'c0ffee00-1000-4000-8000-000000000004';
export const myPerson = {
  userId: fixtureUser.id, username: fixtureUser.username, displayName: fixtureUser.displayName, avatarUrl: null,
};

export function postsState(long = false) {
  const author = long ? { ...postAuthor, displayName: 'N'.repeat(60) } : postAuthor;
  const notes = Array.from({ length: long ? 10 : 2 }, (_, index) => makeNote({
    id: `c0ffee00-1000-4000-8000-${String(index + 20).padStart(12, '0')}`,
    body: index ? `Another way to check the result, example ${index}.` : 'Draw the smallest graph first.',
    contributor: index ? author : myPerson,
  }));
  const reader = makePost({
    author,
    title: long ? 'T'.repeat(120) : 'A graph traversal checklist',
    body: long ? 'B'.repeat(10000) : 'We checked each edge once.',
    helpfulCount: 6,
    quotes: long ? notes : [],
  });
  const myTitle = long ? 'A'.repeat(120) : 'Where my proof went wrong';
  const mine = makePost({
    id: myPostId,
    author: myPerson,
    title: myTitle,
    body: long ? 'M'.repeat(10000) : 'Try a smaller case.',
    notes: notes.map((note) => ({ ...note, post: { id: myPostId, title: myTitle }, publicStatus: 'agreed' })),
    canMark: false,
  });
  const extras = Array.from({ length: long ? 43 : 0 }, (_, index) => makePostCard({
    id: `c0ffee00-1000-4000-8000-${String(index + 100).padStart(12, '0')}`,
    title: `Graph study reflection ${index + 1}`,
    author,
  }));
  const about: NotesAboutMeResponse['notes'][number] = {
    id: 'c0ffee00-1000-4000-8000-000000000005',
    body: 'A counterexample can show where the invariant fails.',
    saidAt: reader.publishedAt,
    pinnedBy: author,
    publicStatus: 'asked',
    post: { id: reader.id, title: reader.title, version: 1 },
  };
  return { posts: new Map([[reader.id, reader], [mine.id, mine]]), extras, notes, about };
}

export async function installPostsMock(page: Page, state: ReturnType<typeof postsState>) {
  const cors = {
    'access-control-allow-origin': E2E_ORIGIN,
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'Content-Type,Authorization',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  };
  await page.route(/http:\/\/127\.0\.0\.1:4999\/api\/(?:posts|notes)(?:[/?]|$)/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const [, , resource, id, action] = url.pathname.split('/');
    const method = req.method();
    const reply = (json: unknown, status = 200) => route.fulfill({ json, status, headers: cors });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });

    if (resource === 'notes') {
      if (id === 'about-me') return reply({ ok: true, notes: [state.about] });
      if (action === 'consent' && id === state.about.id) {
        const { postVersion, agree } = req.postDataJSON();
        const post = state.posts.get(state.about.post?.id ?? '');
        if (agree && postVersion !== post?.version) return reply({ ok: false, code: 'POST_CHANGED' }, 409);
        state.about.publicStatus = agree ? 'agreed' : 'declined';
        return reply({ ok: true, publicStatus: state.about.publicStatus });
      }
      if (!id) return reply({ ok: true, notes: state.notes, hasMore: false });
      return route.fallback();
    }

    const asCard = ({ body, ...post }: Post): PostCard => ({ ...post, excerpt: [...body].slice(0, 300).join('') });
    if (id === 'notable') return reply({ ok: true, posts: [...state.posts.values()].filter((post) => post.helpfulCount >= 5).map(asCard) });
    if (!id && method === 'GET') {
      const mine = url.searchParams.get('mine') === 'true';
      const offset = Number(url.searchParams.get('before') ?? 0);
      const posts = [...state.posts.values()].filter((post) => !mine || post.notes !== null).map(asCard);
      if (!mine) posts.push(...state.extras);
      return reply({ ok: true, posts: posts.slice(offset, offset + 20), nextCursor: offset + 20 < posts.length ? String(offset + 20) : null });
    }
    const choice = (noteIds: string[], title: string, postId: string): Note[] => state.notes
      .filter((note) => noteIds.includes(note.id))
      .map((note) => ({ ...note, post: { id: postId, title }, publicStatus: note.contributor.userId === myPerson.userId ? 'agreed' : 'asked' }));
    if (!id && method === 'POST') {
      const { title, body, noteIds } = req.postDataJSON() as CreatePostPayload;
      const post = makePost({ id: newPostId, author: myPerson, title, body, notes: choice(noteIds, title, newPostId), canMark: false });
      state.posts.set(post.id, post);
      return reply({ ok: true, post }, 201);
    }
    const post = state.posts.get(id);
    if (!post) return reply({ ok: false, code: 'POST_NOT_FOUND' }, 404);
    if (action === 'helpful') {
      post.isMarked = method === 'PUT';
      post.helpfulCount += post.isMarked ? 1 : -1;
      return reply({ ok: true, isMarked: post.isMarked, isCounted: true, helpfulCount: post.helpfulCount });
    }
    if (method === 'PATCH') {
      const { title, body, noteIds } = req.postDataJSON() as Partial<CreatePostPayload>;
      post.title = title ?? post.title;
      post.body = body ?? post.body;
      post.version += 1;
      post.editedAt = post.publishedAt;
      if (noteIds) post.notes = choice(noteIds, post.title, id);
      return reply({ ok: true, post });
    }
    if (method === 'DELETE') {
      state.posts.delete(id);
      return reply({ ok: true });
    }
    return reply({ ok: true, post });
  });
}
