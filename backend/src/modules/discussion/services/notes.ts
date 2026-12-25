import type { Note, NoteStatus, Person, PinNotePayload, PublicNote, UpdateNotePayload } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { Database } from '../../../platform/db.ts';
import { recordEvents } from '../../../platform/events.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import type { Groups } from '../../groups/index.ts';
import type { Identity } from '../../identity/index.ts';
import type { Rooms } from '../../rooms/index.ts';
import { noteStep, senderOf, type NoteCommand } from '../policies/policy.ts';
import type { DiscussionRepository, NoteRow } from '../repositories/repository.ts';

export type NotePorts = {
  identity: Pick<Identity, 'publicProfiles' | 'suspendedIds'>;
  rooms: Pick<Rooms, 'readAccess' | 'groupIdOf' | 'groupRoomIds'>;
  groups: Pick<Groups, 'members' | 'requireMember' | 'placesFor' | 'group' | 'lock' | 'isMember'>;
};
const PAGE = 20;
const missing = () => new AppError('NOTE_NOT_FOUND', 'Note not found.', 404);
const noMessage = () => new AppError('MESSAGE_NOT_FOUND', undefined, 404);
const changed = () => new AppError('POST_CHANGED', 'The post has changed. Read it again.', 409);
type Group = { id: string; name: string };
type People = Awaited<ReturnType<Identity['publicProfiles']>>;

export function createNoteService(repo: DiscussionRepository, { identity, rooms, groups }: NotePorts) {
  const allowAsk = slidingWindow(20, 24 * 60 * 60_000);

  const profiles = (rows: NoteRow[], tx?: Database) =>
    identity.publicProfiles([...new Set(rows.flatMap(row => [row.ownerId, ...(row.senderId ? [row.senderId] : [])]))], tx);
  function person(people: People, userId: string): Person {
    const profile = people.get(userId)!;
    return { userId, username: profile.username, displayName: profile.displayName, avatarUrl: profile.avatarUrl };
  }
  /** What everyone may see; no question, room or group. */
  function publicNote(row: NoteRow, people: People): PublicNote {
    const sender = senderOf(row.senderId, row.senderId ? people.get(row.senderId) : undefined);
    return {
      id: row.id, body: row.body, saidAt: row.saidAt.toISOString(),
      contributor: { userId: row.senderId, displayName: sender.name, avatarUrl: sender.avatarUrl },
      pinnedBy: person(people, row.ownerId),
    };
  }
  /** `group` is where the note is or could be shared, `null` once the pinner is out of it. */
  function fullNote(row: NoteRow, people: People, viewerId: string, group: Group | null): Note {
    // Only the pinner learns who was asked and who refused, and that the note is in a post.
    const isPinner = row.ownerId === viewerId && !!row.senderId;
    return {
      ...publicNote(row, people),
      createdAt: row.createdAt.toISOString(),
      question: row.question === null ? null : { body: row.question },
      group,
      share: row.isShared && group ? 'group' : 'private',
      publicStatus: isPinner ? row.status : 'none',
      post: isPinner && row.postId && !row.postHidden ? { id: row.postId, title: row.postTitle! } : null,
    };
  }

  // Inside a transaction every read takes `tx`: a second connection from the pool may never come.
  const groupIdOf = async (row: { roomId: string | null; groupId: string | null }, tx?: Database) =>
    row.groupId ?? await rooms.groupIdOf(row.roomId!, tx);
  /** The pinner's own notes, each with its group if they are in it now. */
  async function own(userId: string, rows: NoteRow[], tx?: Database) {
    const people = await profiles(rows, tx);
    const roomGroups = new Map<string, string | null>();
    for (const row of rows) if (row.roomId && !roomGroups.has(row.roomId))
      roomGroups.set(row.roomId, await rooms.groupIdOf(row.roomId, tx));
    const ids = rows.map(row => row.groupId ?? roomGroups.get(row.roomId!) ?? null);
    const places = await groups.placesFor(userId, [...new Set(ids.flatMap(id => id ?? []))], tx);
    return rows.map((row, i) => {
      const group = ids[i] ? places.get(ids[i]) : undefined;
      return fullNote(row, people, userId, group?.isMember ? { id: group.id, name: group.name } : null);
    });
  }
  async function lockShareGroup(userId: string, place: { roomId: string | null; groupId: string | null }, tx: Database) {
    const groupId = await groupIdOf(place, tx);
    if (!groupId || !await groups.lock(groupId, tx) || !await groups.isMember(groupId, userId, tx))
      throw new AppError('INVALID_INPUT', 'This note cannot be shared with a group.');
  }

  async function pin(userId: string, { messageId, share }: PinNotePayload) {
    const message = await repo.pinnable(messageId);
    if (!message) throw noMessage();
    const readable = message.groupId
      ? (await groups.placesFor(userId, [message.groupId])).get(message.groupId)?.isMember
      : !await rooms.readAccess(message.roomId!, userId, undefined, false);
    if (!readable) throw noMessage();
    const id = share === 'group' ? await repo.transaction(async (client, tx) => {
      await lockShareGroup(userId, message, tx);
      return client.insertNote(userId, messageId, true);
    }) : await repo.insertNote(userId, messageId, false);
    const row = await repo.noteOf(userId, messageId);
    if (!row) throw noMessage();
    return { isNew: !!id, note: (await own(userId, [row]))[0] };
  }

  /** Runs a command on a note with its message and itself locked, if the rules allow it. */
  function command<T>(userId: string, noteId: string, name: NoteCommand,
    work: (row: NoteRow, status: NoteStatus, client: ReturnType<DiscussionRepository['within']>, tx: Database) => Promise<T>,
    { postVersion, shareWithGroup }: { postVersion?: number; shareWithGroup?: boolean } = {}) {
    return repo.transaction(async (client, tx) => {
      // Share and departure both take the group lock before touching the note.
      if (shareWithGroup) {
        const note = await client.note(noteId);
        if (!note || note.ownerId !== userId) throw missing();
        await lockShareGroup(userId, note, tx);
      }
      // The post comes before its notes in the lock order; a note that moved meanwhile is not agreed to.
      const consents = name !== 'share' && name !== 'delete';
      const postId = consents ? await client.postOfNote(noteId) : null;
      if (postId) await client.lockPost(postId, 'share');
      const row = await client.lockNote(noteId);
      if (!row) throw missing();
      if ((name === 'agree' || name === 'publish') && row.postId !== postId) throw changed();
      const step = noteStep(name, row.status, {
        isPinner: row.ownerId === userId, isContributor: row.senderId === userId, contributorGone: !row.senderId,
      });
      if ('error' in step) {
        if (step.error === 'NOTE_NOT_FOUND') throw missing();
        throw new AppError('INVALID_STATE', 'This note cannot be made public.', 409);
      }
      if (name === 'agree' && row.postId && row.postVersion !== postVersion) throw changed();
      return work(row, step.status, client, tx);
    });
  }

  async function update(userId: string, noteId: string, input: UpdateNotePayload) {
    const name = 'share' in input ? 'share' : input.public ? 'publish' : 'unpublish';
    await command(userId, noteId, name, async (row, status, client, tx) => {
      if ('share' in input) {
        await client.shareNote(noteId, input.share === 'group');
        return;
      }
      if (status === row.status) return;
      if (input.public && !allowAsk(userId))
        throw new AppError('RATE_LIMITED', 'Too many requests. Try again later.', 429);
      await client.setNoteStatus(noteId, status);
      if (status === 'asked') {
        const post = row.postId ? { postId: row.postId, version: row.postVersion } : {};
        await recordEvents(tx, [{ type: 'note.public_asked', userId: row.senderId, payload: { noteId, ...post } }]);
      }
    }, { shareWithGroup: 'share' in input && input.share === 'group' });
    const row = await repo.note(noteId);
    if (!row) throw missing();
    return { ok: true, note: (await own(userId, [row]))[0] };
  }

  async function consent(userId: string, noteId: string, agree: boolean, postVersion?: number) {
    return command(userId, noteId, agree ? 'agree' : 'decline', async (row, status, client) => {
      // The same answer again keeps its place in the public list.
      if (status !== row.status) await client.setNoteStatus(noteId, status);
      return { ok: true, publicStatus: status };
    }, { postVersion });
  }

  async function remove(userId: string, noteId: string) {
    await command(userId, noteId, 'delete', async (_row, _status, client) => { await client.deleteNote(noteId); });
    return { ok: true };
  }

  function page(rows: NoteRow[] | undefined) {
    if (!rows) throw new AppError('INVALID_INPUT');
    return { rows: rows.slice(0, PAGE), hasMore: rows.length > PAGE };
  }
  async function mine(userId: string, before?: string) {
    const { rows, hasMore } = page(await repo.myNotes(userId, PAGE + 1, before));
    return { ok: true, notes: await own(userId, rows), hasMore };
  }
  async function ofGroup(userId: string, groupId: string, before?: string) {
    const members = (await groups.requireMember(groupId, userId)).map(member => member.userId);
    const { rows, hasMore } = page(await repo.groupNotes(groupId, await rooms.groupRoomIds(groupId), members,
      PAGE + 1, before));
    const people = await profiles(rows);
    const { name } = await groups.group(groupId);
    return { ok: true, notes: rows.map(row => fullNote(row, people, userId, { id: groupId, name })), hasMore };
  }
  async function everyone(before?: string) {
    const { rows, hasMore } = page(await repo.publicNotes(PAGE + 1, before));
    const people = await profiles(rows);
    return { ok: true, notes: rows.map(row => publicNote(row, people)), hasMore };
  }
  async function aboutMe(userId: string) {
    const all = await repo.notesAbout(userId);
    // A suspended author's post shows nothing, so neither does the question about it.
    const suspended = await identity.suspendedIds(all.flatMap(row => row.postId ? [row.ownerId] : []));
    const rows = all.filter(row => !row.postId || !suspended.has(row.ownerId));
    const people = await profiles(rows);
    return { ok: true, notes: rows.map(row => ({
      id: row.id, body: row.body, saidAt: row.saidAt.toISOString(), pinnedBy: person(people, row.ownerId),
      publicStatus: row.status,
      post: row.postId ? { id: row.postId, title: row.postTitle!, version: row.postVersion! } : null,
    })) };
  }

  /** The place and text of a public note, for a report. */
  async function reported(noteId: string, tx?: Database) {
    const row = await (tx ? repo.within(tx) : repo).publicNote(noteId);
    return row ? { roomId: row.roomId, groupId: row.groupId, authorUserId: row.senderId, text: row.body,
      isAnonymous: false, messageId: row.messageId } : null;
  }
  /** Whom to ask about a request that still stands. */
  async function asked(noteId: string, tx: Database) {
    const row = await repo.within(tx).note(noteId);
    return row && row.status !== 'none' && row.senderId ? { pinnerId: row.ownerId, contributorId: row.senderId } : null;
  }

  return { pin, update, consent, remove, mine, ofGroup, everyone, aboutMe, reported, asked, publicNote, own };
}
export type NoteService = ReturnType<typeof createNoteService>;
