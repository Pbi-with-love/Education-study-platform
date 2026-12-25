import { expect, test } from 'vitest';
import { api, db, iso, register, str } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import type { Account } from '../../helpers/groups.ts';
import { list, rows } from '../../helpers/notifications.ts';
import {
  aboutMe, consent, group, mine, noCode, patch, pin, pinned, published, room, say, shared,
} from '../../helpers/notes.ts';

async function setup(share?: 'group') {
  const g = await group();
  const [pinner, author] = [g.a, g.b];
  const messageId = await say(g.roomId, author, 'the words');
  const id = await pinned(pinner, messageId, share);
  return { ...g, groupId: g.id, pinner, author, messageId, id };
}
const status = async (who: Account) => (await mine(who))[0].publicStatus;
const events = async (who: Account) => (await db.query(
  `SELECT payload FROM domain_events WHERE type='note.public_asked' AND user_id=$1`, [who.user.id])).rows;

test('ask, agree, take back, agree again, and the pinner takes it back', async () => {
  const s = await setup('group');
  const reader = await register();
  const step = async (expected: string, isPublic: boolean) => {
    expect(await status(s.pinner)).toBe(expected);
    expect((await published(reader, [s.id])).length).toBe(isPublic ? 1 : 0);
    // The group never learns who agreed or refused.
    expect((await shared(s.owner, s.groupId))[0].publicStatus).toBe('none');
    expect((await shared(s.author, s.groupId))[0].publicStatus).toBe('none');
  };
  await step('none', false);
  expect(await aboutMe(s.author)).toEqual([]);
  expect((await patch(s.pinner, s.id, { public: true }).expect(200)).body.note.publicStatus).toBe('asked');
  expect(await events(s.author)).toEqual([{ payload: { noteId: s.id } }]);
  await patch(s.pinner, s.id, { public: true }).expect(200);
  expect(await events(s.author)).toHaveLength(1);
  await step('asked', false);
  expect((await consent(s.author, s.id, true).expect(200)).body).toEqual({ ok: true, publicStatus: 'agreed' });
  await step('agreed', true);
  const [seen] = await published(reader, [s.id]);
  expect(seen).toEqual({ id: s.id, body: 'the words', saidAt: iso,
    contributor: { userId: s.author.user.id, displayName: 'Ada', avatarUrl: str },
    pinnedBy: expect.objectContaining({ userId: s.pinner.user.id }) });
  await patch(s.pinner, s.id, { public: true }).expect(200);
  expect(await status(s.pinner)).toBe('agreed');
  expect((await consent(s.author, s.id, false).expect(200)).body.publicStatus).toBe('declined');
  await step('declined', false);
  await noCode(patch(s.pinner, s.id, { public: true }), 409, 'INVALID_STATE');
  await patch(s.pinner, s.id, { public: false }).expect(200);
  await step('declined', false);
  await consent(s.author, s.id, true).expect(200);
  await step('agreed', true);
  await patch(s.pinner, s.id, { public: false }).expect(200);
  await step('none', false);
  await noCode(consent(s.author, s.id, true), 404, 'NOTE_NOT_FOUND');
  await patch(s.pinner, s.id, { public: true }).expect(200);
  await patch(s.pinner, s.id, { public: false }).expect(200);
  await step('none', false);
});

test('the public list: last agreed first', async () => {
  const author = await register(), pinner = await register();
  const { id } = await room(author);
  const ids = [await pinned(pinner, await say(id, author)), await pinned(pinner, await say(id, author))];
  for (const note of ids) await patch(pinner, note, { public: true }).expect(200);
  for (const note of ids) await consent(author, note, true).expect(200);
  const order = async () => (await published(pinner, ids)).map(n => n.id);
  expect(await order()).toEqual([ids[1], ids[0]]);
  await consent(author, ids[0], false).expect(200);
  await consent(author, ids[0], true).expect(200);
  expect(await order()).toEqual(ids);
});

test('my own words are public at once, without an event', async () => {
  const me = await register();
  const { id } = await room(me);
  const note = await pinned(me, await say(id, me));
  expect((await patch(me, note, { public: true }).expect(200)).body.note.publicStatus).toBe('agreed');
  expect(await events(me)).toEqual([]);
  expect(await published(me, [note])).toHaveLength(1);
  expect(await aboutMe(me)).toMatchObject([{ id: note, publicStatus: 'agreed' }]);
});

test('a third person, and the pinner, cannot answer for the contributor', async () => {
  const s = await setup('group');
  const stranger = await register();
  await patch(s.pinner, s.id, { public: true }).expect(200);
  for (const who of [s.pinner, s.owner, stranger]) {
    for (const agree of [true, false]) await noCode(consent(who, s.id, agree), 404, 'NOTE_NOT_FOUND');
    expect(await aboutMe(who)).toEqual([]);
  }
  await noCode(consent(s.author, crypto.randomUUID(), true), 404, 'NOTE_NOT_FOUND');
  expect(await status(s.pinner)).toBe('asked');
  await noCode(patch(s.author, s.id, { public: false }), 404, 'NOTE_NOT_FOUND');
});

test('about-me never shows a private pin, and shows every answer', async () => {
  const s = await setup();
  await pin(s.owner, s.messageId, 'group').expect(201);
  expect(await aboutMe(s.author)).toEqual([]);
  await patch(s.pinner, s.id, { public: true }).expect(200);
  const expected = (publicStatus: string) => [{ id: s.id, body: 'the words', saidAt: iso,
    pinnedBy: expect.objectContaining({ userId: s.pinner.user.id }), publicStatus, post: null }];
  expect(await aboutMe(s.author)).toEqual(expected('asked'));
  await consent(s.author, s.id, false).expect(200);
  expect(await aboutMe(s.author)).toEqual(expected('declined'));
  await consent(s.author, s.id, true).expect(200);
  expect(await aboutMe(s.author)).toEqual(expected('agreed'));
});

test('one notification per note, and none when the type is switched off', async () => {
  const s = await setup();
  await patch(s.pinner, s.id, { public: true }).expect(200);
  await drain();
  const [notification] = (await list(s.author)).notifications;
  expect(notification).toEqual({ id: str, type: 'note_public_asked', createdAt: iso, isRead: false,
    actor: expect.objectContaining({ userId: s.pinner.user.id }), room: null, group: null, messageId: null,
    questionId: null, noteId: s.id, boardQuestionId: null });
  await patch(s.pinner, s.id, { public: false }).expect(200);
  await patch(s.pinner, s.id, { public: true }).expect(200);
  await drain();
  expect(await rows(s.author)).toHaveLength(1);

  const quiet = await setup();
  await api.put('/api/notifications/settings').set(quiet.author.auth).send({ note_public_asked: false }).expect(200);
  await patch(quiet.pinner, quiet.id, { public: true }).expect(200);
  await drain();
  expect(await rows(quiet.author)).toEqual([]);
  expect(await aboutMe(quiet.author)).toHaveLength(1);

  // Taken back before the job ran: nothing to ask about.
  const back = await setup();
  await patch(back.pinner, back.id, { public: true }).expect(200);
  await patch(back.pinner, back.id, { public: false }).expect(200);
  await drain();
  expect(await rows(back.author)).toEqual([]);
});

test('20 requests a day, then 429', async () => {
  const s = await setup();
  for (let i = 0; i < 20; i++) {
    await patch(s.pinner, s.id, { public: true }).expect(200);
    await patch(s.pinner, s.id, { public: false }).expect(200);
  }
  await noCode(patch(s.pinner, s.id, { public: true }), 429, 'RATE_LIMITED');
  expect(await status(s.pinner)).toBe('none');
  await patch(s.pinner, s.id, { public: false }).expect(200);
  await drain();
  expect(await rows(s.author)).toHaveLength(0);
});

test('a request and the deletion of the contributor at once leave no public note and no event', async () => {
  const s = await setup();
  const [asked, deleted] = await Promise.all([
    patch(s.pinner, s.id, { public: true }),
    api.delete('/api/users/me').set(s.author.auth).send({ password: 'password' }),
  ]);
  expect(deleted.status).toBe(200);
  expect([200, 409]).toContain(asked.status);
  expect(await events(s.author)).toEqual([]);
  expect(await published(s.pinner, [s.id])).toEqual([]);
});

test('a "no" and the pinner taking it back at once: one of them wins, never public', async () => {
  const s = await setup();
  await patch(s.pinner, s.id, { public: true }).expect(200);
  const [no, back] = await Promise.all([consent(s.author, s.id, false), patch(s.pinner, s.id, { public: false })]);
  expect(back.status).toBe(200);
  expect(await status(s.pinner)).toBe(no.status === 200 ? 'declined' : 'none');
  expect(await published(s.pinner, [s.id])).toEqual([]);
});

test('the same message pinned twice at once is one note', async () => {
  const s = await setup();
  const messageId = await say(s.roomId, s.author);
  const both = await Promise.all([pin(s.pinner, messageId), pin(s.pinner, messageId)]);
  expect(both.map(r => r.status).sort()).toEqual([200, 201]);
  expect(both[0].body).toEqual(both[1].body);
});
