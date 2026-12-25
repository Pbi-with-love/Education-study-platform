import type { CreatePostPayload, Person, Post, PostCard, PostsQuery, UpdatePostPayload } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import type { Database } from '../../platform/db.ts';
import { recordEvents } from '../../platform/events.ts';
import { slidingWindow } from '../../platform/limiter.ts';
import { countsAsEstablished, type Identity } from '../identity/index.ts';
import type { Rooms } from '../rooms/index.ts';
import type { NoteService } from './notes.ts';
import { canMark, isCovered, pickNotable } from './policy.ts';
import type { DiscussionRepository, NoteRow, PostRow } from './repository.ts';

type Ports = {
  identity: Pick<Identity, 'publicProfiles' | 'suspendedIds' | 'requireAccount'>;
  rooms: Pick<Rooms, 'reportCounts'>;
};
type Client = ReturnType<DiscussionRepository['within']>;
type People = Awaited<ReturnType<Identity['publicProfiles']>>;
const DAY = 24 * 60 * 60_000;
const missing = () => new AppError('POST_NOT_FOUND', 'Post not found.', 404);
const notMine = () => new AppError('NOT_YOUR_POST', 'Only the author can change this post.', 403);
const limited = () => new AppError('RATE_LIMITED', 'Too many requests. Try again later.', 429);

export function createPostService(repo: DiscussionRepository, { identity, rooms }: Ports, notes: NoteService) {
  const allowPost = slidingWindow(5, DAY);
  const allowEdit = slidingWindow(20, DAY);
  const allowMark = slidingWindow(30, DAY);

  function person(people: People, userId: string): Person {
    const profile = people.get(userId)!;
    return { userId, username: profile.username, displayName: profile.displayName, avatarUrl: profile.avatarUrl };
  }
  const base = (row: PostRow, people: People) => ({
    id: row.id, title: row.title, author: person(people, row.authorId), publishedAt: row.publishedAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
  });
  /** Reads what the cards of these posts need, once for all of them. */
  async function cards(rows: PostRow[], tx?: Database) {
    const ids = rows.map(row => row.id);
    const marked = await (tx ? repo.within(tx) : repo).markStats(ids, null);
    const reported = await rooms.reportCounts(ids, tx);
    return (row: PostRow, people: People): PostCard => ({
      ...base(row, people), excerpt: [...row.body].slice(0, 300).join(''),
      helpfulCount: marked.get(row.id)?.count ?? 0, isCovered: isCovered(reported.get(row.id) ?? 0),
    });
  }
  async function cardsOf(rows: PostRow[], tx?: Database) {
    const card = await cards(rows, tx);
    const people = await identity.publicProfiles(rows.map(row => row.authorId), tx);
    return rows.map(row => card(row, people));
  }

  /** Hidden posts and posts of suspended authors are not there for anyone. */
  async function shown(row: PostRow | undefined, tx?: Database) {
    if (!row || row.hidden || (await identity.suspendedIds([row.authorId], tx)).size) throw missing();
    return row;
  }

  async function view(me: string, id: string, tx: Database): Promise<Post> {
    const client = repo.within(tx);
    const row = await shown(await client.post(id), tx);
    const attached = await client.attachedNotes(id);
    const quotable = await client.quotes(id);
    const suspended = await identity.suspendedIds(quotable.map(quote => quote.senderId!), tx);
    const quotes = quotable.filter(quote => !suspended.has(quote.senderId!));
    const people = await identity.publicProfiles(
      [row.authorId, ...quotes.flatMap(quote => [quote.ownerId, quote.senderId!])], tx);
    const mark = (await client.markStats([id], me)).get(id);
    const reported = await rooms.reportCounts([id], tx);
    const isAuthor = row.authorId === me;
    return {
      ...base(row, people), body: row.body, version: row.version,
      quotes: quotes.map(quote => notes.publicNote(quote, people)),
      notes: isAuthor ? await notes.own(me, attached) : null,
      helpfulCount: mark?.count ?? 0, isMarked: typeof mark?.mine === 'boolean',
      canMark: canMark({ isAuthor, isContributor: attached.some(note => note.senderId === me) }),
      isCovered: isCovered(reported.get(id) ?? 0),
    };
  }

  /** The author's own live notes that are free to be quoted. */
  function requireAttachable(rows: NoteRow[], ids: string[], userId: string, postId: string | null) {
    const chosen = ids.map(id => {
      const note = rows.find(row => row.id === id);
      if (note?.ownerId !== userId) throw new AppError('NOTE_NOT_FOUND', 'Note not found.', 404);
      return note;
    });
    if (chosen.some(note => note.status === 'declined' || !note.senderId || (note.postId && note.postId !== postId)))
      throw new AppError('INVALID_STATE', 'This note cannot be quoted.', 409);
    return chosen;
  }
  async function ask(tx: Database, postId: string, version: number, quoted: { id: string; senderId: string | null }[]) {
    const events = quoted.flatMap(({ id, senderId }) => senderId
      ? [{ type: 'note.public_asked' as const, userId: senderId, payload: { noteId: id, postId, version } }] : []);
    if (events.length) await recordEvents(tx, events);
  }
  /** My own words are agreed at once; everyone else is asked, whatever they said for the note alone. */
  async function attach(client: Client, tx: Database, postId: string, version: number, chosen: NoteRow[]) {
    for (const note of chosen) {
      await client.attachNote(note.id, postId);
      await client.setNoteStatus(note.id, note.senderId === note.ownerId ? 'agreed' : 'asked');
    }
    await ask(tx, postId, version, chosen.filter(note => note.senderId !== note.ownerId));
  }

  function create(me: string, { title, body, noteIds }: CreatePostPayload) {
    return repo.transaction(async (client, tx) => {
      await identity.requireAccount(me, tx);
      const { rows } = await client.lockNotes(noteIds, null);
      const chosen = requireAttachable(rows, noteIds, me, null);
      if (!allowPost(me)) throw limited();
      const id = await client.insertPost(me, title, body);
      await attach(client, tx, id, 1, chosen);
      return view(me, id, tx);
    });
  }

  /** The locked post, for its author only; a hidden one is there for nothing but deleting. */
  async function ownPost(client: Client, me: string, id: string, deleting = false) {
    const row = await client.lockPost(id, 'update');
    if (!row || (row.hidden && !(deleting && row.authorId === me))) throw missing();
    if (row.authorId !== me) {
      await shown(row);
      throw notMine();
    }
    return row;
  }

  function edit(me: string, id: string, input: UpdatePostPayload) {
    return repo.transaction(async (client, tx) => {
      const post = await ownPost(client, me, id);
      const { title = post.title, body = post.body, noteIds } = input;
      const { rows, attached } = await client.lockNotes(noteIds ?? [], id);
      const added = noteIds?.filter(noteId => !attached.includes(noteId)) ?? [];
      const removed = noteIds ? attached.filter(noteId => !noteIds.includes(noteId)) : [];
      const chosen = requireAttachable(rows, added, me, id);
      const rewritten = title !== post.title || body !== post.body;
      if (rewritten || added.length || removed.length) {
        if (!allowEdit(me)) throw limited();
        const version = post.version + (rewritten ? 1 : 0);
        await client.detachNotes(removed);
        if (rewritten) {
          await client.rewritePost(id, title, body);
          await ask(tx, id, version, await client.askAgain(id));
        }
        await attach(client, tx, id, version, chosen);
      }
      return view(me, id, tx);
    });
  }

  function erase(me: string, id: string) {
    return repo.transaction(async client => {
      await ownPost(client, me, id, true);
      const { attached } = await client.lockNotes([], id);
      await client.detachNotes(attached);
      await client.deletePost(id);
    });
  }

  async function list(me: string, { mine, before }: PostsQuery) {
    const suspended = await identity.suspendedIds(await repo.postAuthors());
    const rows = await repo.postPage(mine ? me : null, [...suspended], 21, before);
    const last = rows[19];
    return {
      posts: await cardsOf(rows.slice(0, 20)),
      nextCursor: rows.length > 20 ? last.at + '_' + last.id.replaceAll('-', '') : null,
    };
  }

  async function notable() {
    const all = await repo.notableCandidates();
    const suspended = await identity.suspendedIds(all.map(row => row.authorId));
    const reported = await rooms.reportCounts(all.map(row => row.id));
    const covered = new Set([...reported].flatMap(([id, count]) => isCovered(count) ? [id] : []));
    const rows = all.filter(row => !suspended.has(row.authorId)).map(row => ({ ...row, authorUserId: row.authorId }));
    return cardsOf(pickNotable(rows, covered));
  }

  function mark(me: string, id: string) {
    return repo.transaction(async (client, tx) => {
      await identity.requireAccount(me, tx);
      const post = await shown(await client.lockPost(id, 'share'), tx);
      const attached = await client.attachedNotes(id);
      if (!canMark({ isAuthor: post.authorId === me, isContributor: attached.some(note => note.senderId === me) }))
        throw new AppError('INVALID_TARGET', 'You cannot mark this post.', 403);
      if (await client.insertMark(id, me, await countsAsEstablished(me, tx)) && !allowMark(me)) throw limited();
      const stats = (await client.markStats([id], me)).get(id)!;
      return { isMarked: true, isCounted: !!stats.mine, helpfulCount: stats.count };
    });
  }
  function unmark(me: string, id: string) {
    return repo.transaction(async (client, tx) => {
      await shown(await client.lockPost(id, 'share'), tx);
      await client.deleteMark(id, me);
      return { isMarked: false, helpfulCount: (await client.markStats([id], me)).get(id)?.count ?? 0 };
    });
  }

  /** The author's own title and text, for a report; no quotes. */
  async function reported(id: string, tx?: Database) {
    const client = tx ? repo.within(tx) : repo;
    const row = tx ? await client.lockPost(id, 'share') : await client.post(id);
    if (!row || row.hidden || (await identity.suspendedIds([row.authorId], tx)).size) return null;
    return { roomId: null, groupId: null, authorUserId: row.authorId, text: row.title + '\n\n' + row.body,
      isAnonymous: false };
  }

  async function moderate(id: string, hide: boolean, tx: Database) {
    const client = repo.within(tx);
    const row = await client.lockPost(id, 'update');
    if (!row) throw missing();
    if (row.hidden === hide) return;
    await client.setPostHidden(id, hide);
    return () => {};
  }

  return { create, read: (me: string, id: string) => repo.transaction((_, tx) => view(me, id, tx)),
    edit, erase, list, notable, mark, unmark, reported, moderate, cards };
}
export type PostService = ReturnType<typeof createPostService>;
