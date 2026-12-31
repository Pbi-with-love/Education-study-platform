import { expect, test } from 'vitest';
import { api, db, register, vacate } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { aboutMe, chat, consent, group, member, mine, patch, pin, pinned, room, say, shared } from '../../helpers/notes.ts';
import { agree, create, edit, erase, made, read, setup } from '../../helpers/posts.ts';

test('quotes name no room, group, question or asker', async () => {
  const author = await register(), speaker = await register(), asker = await register(), reader = await register();
  const hidden = await room(speaker, 'private');
  await member(hidden.id, author);
  const g = await group();
  const inGroup = await pinned(g.a, await chat(g.id, g.b));
  await vacate(speaker); // one live seat per account (091)
  const groupRoom = await room(speaker);
  const questionId = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'the secret question',true) RETURNING id`, [groupRoom.id, groupRoom.sessionId, asker.user.id])).rows[0].id;
  const fromPrivate = await pinned(author, await say(hidden.id, speaker));
  const answer = await pinned(author, await say(groupRoom.id, speaker, 'an answer', { questionId }));
  // The pinner of a group chat message is a member of the group.
  const post = await made(author, [fromPrivate, answer]);
  const groupPost = await made(g.a, [inGroup]);
  await agree(speaker, fromPrivate, 1).expect(200);
  await agree(speaker, answer, 1).expect(200);
  await agree(g.b, inGroup, 1).expect(200);
  await api.put('/api/social/sharing').set(author.auth).send({ notes: true }).expect(200);
  await api.put('/api/social/following/' + author.user.id).set(reader.auth).expect(200);
  await drain();
  const secrets = (await db.query(`SELECT id::text,slug,title FROM study_rooms WHERE id=ANY($1)`,
    [[hidden.id, groupRoom.id, g.roomId]])).rows.flatMap(r => [r.id, r.slug, r.title === 'Graphs' ? r.slug : r.title]);
  secrets.push(g.id, 'Graph club', questionId, 'the secret question', asker.user.id, asker.user.username);
  let text = '';
  for (const who of [reader, speaker, g.b]) for (const path of ['/api/posts/' + post.id, '/api/posts/' + groupPost.id,
    '/api/posts', '/api/posts/notable', '/api/notes/about-me', '/api/notifications', '/api/social/feed', '/api/notes/public'])
    text += (await api.get(path).set(who.auth).expect(200)).text.replace(/"roomId":null|"groupId":null/g, '')
      .replace(/"(room|group|question)(Id)?":null|"messageId":null|"boardQuestionId":null/g, '');
  expect((await read(reader, post.id)).quotes).toHaveLength(2);
  expect((await read(reader, groupPost.id)).quotes).toHaveLength(1);
  for (const secret of secrets) expect(text, secret).not.toContain(secret);
  expect(text).not.toMatch(/"(roomId|groupId|questionId|messageId)"/);
});

test('a pending or declined quote leaves no trace for others', async () => {
  const s = await setup();
  const plain = await made(s.author, [s.own]);
  const quiet = await made(s.author, [await s.pinOf(s.author, 'same')]);
  await edit(s.author, plain.id, { noteIds: [s.own, s.theirs] }).expect(200);
  const shape = async (who: typeof s.reader, id: string) => {
    const post = await read(who, id);
    return { ...post, id: 0, publishedAt: 0, quotes: post.quotes.length, canMark: 0 };
  };
  for (const who of [s.reader, s.other]) expect(await shape(who, plain.id)).toEqual(await shape(who, quiet.id));
  await consent(s.other, s.theirs, false).expect(200);
  for (const who of [s.reader, s.other]) expect(await shape(who, plain.id)).toEqual(await shape(who, quiet.id));
  expect((await read(s.reader, plain.id)).canMark).toBe(true);
  expect((await read(s.other, plain.id)).canMark).toBe(false);
});

test.each(['asked', 'agreed', 'declined'])('Note.post of a %s quote is for the pinner only', async status => {
  const g = await group();
  const [pinner, speaker] = [g.a, g.b];
  const messageId = await say(g.roomId, speaker, 'shared words');
  const id = await pinned(pinner, messageId, 'group');
  await patch(pinner, id, { public: true }).expect(200);
  if (status !== 'asked') await consent(speaker, id, status === 'agreed').expect(200);
  const others = async () => [await shared(speaker, g.id), await shared(g.owner, g.id)];
  const without = await others();
  const post = (status === 'declined')
    // A declined note cannot be attached: it is attached first and declines then.
    ? await (async () => {
      await db.query(`UPDATE notes SET public_status='asked' WHERE id=$1`, [id]);
      const made_ = await made(pinner, [id]);
      await consent(speaker, id, false).expect(200);
      return made_;
    })()
    : await made(pinner, [id]);
  if (status === 'agreed') await agree(speaker, id, 1).expect(200);
  expect(await others()).toEqual(without);
  const expected = { id: post.id, title: 'Title' };
  const views = async () => [
    (await pin(pinner, messageId).expect(200)).body.note,
    (await mine(pinner))[0],
    (await patch(pinner, id, { share: 'group' }).expect(200)).body.note,
    (await shared(pinner, g.id))[0],
  ];
  for (const note of [...await views(), (await read(pinner, post.id)).notes[0]]) {
    expect(note.post).toEqual(expected);
    expect(note.publicStatus).toBe(status);
  }
  const spare = await pinned(pinner, await say(g.roomId, pinner));
  await edit(pinner, post.id, { noteIds: [spare] }).expect(200);
  expect((await shared(pinner, g.id))[0].post).toBeNull();
  await db.query(`UPDATE notes SET public_status='none' WHERE id=$1`, [id]);
  await edit(pinner, post.id, { noteIds: [id] }).expect(200);
  await erase(pinner, post.id).expect(200);
  for (const note of await views()) expect(note.post).toBeNull();
  expect((await aboutMe(speaker)).map((n: { post: unknown }) => n.post)).not.toContainEqual(expected);
  expect((await create(speaker, { title: 't', body: 'b', noteIds: [id] }).expect(404)).body.code).toBe('NOTE_NOT_FOUND');
});
