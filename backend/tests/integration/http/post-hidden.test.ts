import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';
import { aboutMe, mine, noCode } from '../../helpers/notes.ts';
import { agree, edit, erase, get, listed, made, mark, old, posts, read, setup, unmark } from '../../helpers/posts.ts';

async function hidden() {
  const s = await setup();
  const admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
  await api.put('/api/social/sharing').set(s.author.auth).send({ notes: true }).expect(200);
  await api.put('/api/social/following/' + s.author.user.id).set(s.reader.auth).expect(200);
  const post = await made(s.author, [s.own, s.theirs]);
  await agree(s.other, s.theirs, 1).expect(200);
  await old(s.reader);
  await mark(s.reader, post.id).expect(200);
  await api.post('/api/reports').set(s.reader.auth).send({ postId: post.id, reason: 'x' }).expect(201);
  const reportId = (await db.query('SELECT id FROM reports WHERE target_id=$1', [post.id])).rows[0].id;
  const change = (hide: boolean) => api.put('/api/admin/reports/' + reportId + '/content').set(admin.auth)
    .send({ hidden: hide, reason: 'x' });
  const feed = async (who: Account) => (await api.get('/api/social/feed').set(who.auth).expect(200)).text;
  return { ...s, admin, post, id: post.id as string, reportId, change, feed };
}

test('an admin hides and restores a post', async () => {
  const s = await hidden();
  const before = [await read(s.author, s.id), await read(s.reader, s.id), await aboutMe(s.other)];
  const report = (await s.change(true).expect(200)).body.report;
  expect(report).toMatchObject({ targetType: 'post', targetId: s.id, contentState: 'hidden', room: null, group: null });
  await s.change(true).expect(200);
  for (const who of [s.author, s.other, s.reader]) {
    await noCode(get(who, s.id), 404, 'POST_NOT_FOUND');
    await noCode(edit(who, s.id, { title: 'n' }), 404, 'POST_NOT_FOUND');
    await noCode(mark(who, s.id), 404, 'POST_NOT_FOUND');
    await noCode(unmark(who, s.id), 404, 'POST_NOT_FOUND');
    await noCode(api.post('/api/reports').set(who.auth).send({ postId: s.id, reason: 'x' }), 404, 'POST_NOT_FOUND');
    await noCode(api.post('/api/reports').set(who.auth).send({ noteId: s.theirs, reason: 'x' }), 404, 'NOTE_NOT_FOUND');
    expect(await listed(who, [s.id])).toEqual([]);
    expect(await listed(who, [s.id], true)).toEqual([]);
    for (const path of [posts + '/notable', '/api/notes/public']) {
      const text = (await api.get(path).set(who.auth).expect(200)).text;
      expect(text).not.toContain(s.id);
      expect(text).not.toContain(s.theirWords);
    }
  }
  expect(await s.feed(s.reader)).not.toContain(s.id);
  expect(await s.feed(s.reader)).not.toContain(s.theirWords);
  await noCode(erase(s.reader, s.id), 404, 'POST_NOT_FOUND');
  expect(await aboutMe(s.other)).toEqual([]);
  expect((await mine(s.author)).map((n: { post: unknown }) => n.post)).toEqual([null, null]);
  expect((await db.query('SELECT 1 FROM notifications WHERE user_id=$1 AND type<>$2',
    [s.author.user.id, 'note_public_asked'])).rowCount).toBe(0);
  expect((await s.change(false).expect(200)).body.report.contentState).toBe('visible');
  expect([await read(s.author, s.id), await read(s.reader, s.id), await aboutMe(s.other)]).toEqual(before);
  expect(await s.feed(s.reader)).toContain(s.id);
  const log = (await db.query('SELECT action,target_type FROM admin_actions WHERE report_id=$1 ORDER BY created_at', [s.reportId])).rows;
  expect(log).toEqual([{ action: 'content.hide', target_type: 'post' }, { action: 'content.restore', target_type: 'post' }]);
});

test('the author deletes it while hidden, and restoring is then 404', async () => {
  const s = await hidden();
  await s.change(true).expect(200);
  await erase(s.author, s.id).expect(200);
  await noCode(s.change(false), 404, 'POST_NOT_FOUND');
  const [report] = (await api.get('/api/admin/reports').set(s.admin.auth).expect(200)).body.reports
    .filter((r: { id: string }) => r.id === s.reportId);
  expect(report).toMatchObject({ contentState: 'gone', content: 'Title\n\nBody' });
});
