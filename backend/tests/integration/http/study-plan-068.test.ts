import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { restart } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { databaseUrl } from '../../helpers/env.ts';

const path = '/api/users/study-plan';
const exportPath = '/api/users/me/export';
const empty = { version: 0, items: [], currentId: null };
const item = (text: string, done = false) => ({ id: crypto.randomUUID(), text, done });
const response = (plan: object) => ({ ok: true, plan });
type Account = Awaited<ReturnType<typeof register>>;
const get = (owner: Account) => api.get(path).set(owner.auth);
const put = (owner: Account, body: object) => api.put(path).set(owner.auth).send(body);
const conflict = { ok: false, code: 'INVALID_STATE', message: expect.stringMatching(/study plan.*reload/i) };

test('requires authentication for both operations', async () => {
  await api.get(path).expect(401);
  await api.put(path).send(empty).expect(401);
});

test('loads, edits, reorders, clears and reloads a plan while retaining its version', async () => {
  const owner = await register();
  expect((await get(owner).expect(200)).body).toEqual(response(empty));
  const first = item('Outline');
  const second = item('🎯'.repeat(80));
  const created = { version: 1, items: [first, second], currentId: first.id };
  expect((await put(owner, { ...created, version: 0, items: [{ ...first, text: '  Outline  ' }, second] })
    .expect(200)).body).toEqual(response(created));
  const edited = { version: 2, items: [second, { ...first, text: 'Finish outline', done: true }], currentId: second.id };
  expect((await put(owner, { ...edited, version: 1 }).expect(200)).body).toEqual(response(edited));
  await restart();
  expect((await get(owner).expect(200)).body).toEqual(response(edited));
  const cleared = { ...empty, version: 3 };
  expect((await put(owner, { ...empty, version: 2 }).expect(200)).body).toEqual(response(cleared));
  expect((await put(owner, empty).expect(409)).body).toEqual(conflict);
  expect((await get(owner).expect(200)).body).toEqual(response(cleared));
});

test('isolates two owners and derives ownership from authentication', async () => {
  const owner = await register(), other = await register();
  const first = { ...empty, items: [item('Owner only')] };
  const second = { ...empty, items: [item('Other only')] };
  await put(owner, first).expect(200);
  expect((await get(other).query({ userId: owner.user.id }).expect(200)).body).toEqual(response(empty));
  expect((await put(other, { ...second, userId: owner.user.id }).expect(400)).body.code).toBe('INVALID_INPUT');
  expect((await put(other, second).query({ userId: owner.user.id }).expect(200)).body)
    .toEqual(response({ ...second, version: 1 }));
  expect((await get(owner).expect(200)).body).toEqual(response({ ...first, version: 1 }));
});

test('invalid plans and invalid current items leave the stored plan intact', async () => {
  const owner = await register();
  const first = item('Read'), second = item('Done', true);
  const items = [first, second];
  const saved = { version: 1, items, currentId: first.id };
  await put(owner, { ...saved, version: 0 }).expect(200);
  for (const invalid of [
    { ...saved, currentId: second.id },
    { ...saved, currentId: crypto.randomUUID() },
    { ...saved, items: [first, first] },
    { ...saved, items: Array.from({ length: 31 }, () => item('Read')) },
    { ...saved, version: Number.MAX_SAFE_INTEGER + 1 },
    { ...saved, items: [{ ...first, text: 'x'.repeat(161) }] },
    { ...saved, items: [{ ...first, text: 'Line\nBreak' }] },
    { ...saved, items: [{ ...first, updatedAt: '2026-01-01' }] },
  ]) {
    expect((await put(owner, invalid).expect(400)).body.code).toBe('INVALID_INPUT');
  }
  expect((await get(owner).expect(200)).body).toEqual(response(saved));
});

test('simultaneous initial and later PostgreSQL writes each have one complete winner', async () => {
  const owner = await register();
  expect((await put(owner, { ...empty, version: 1 }).expect(409)).body).toEqual(conflict);
  for (const version of [0, 1]) {
    const first = item('First'), second = item('Second'), third = item('Third');
    const edits = [
      { version, items: [first, second], currentId: second.id },
      { version, items: [third, first], currentId: third.id },
    ];
    const results = await Promise.all(edits.map(edit => put(owner, edit)));
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
    const winner = results.findIndex(result => result.status === 200);
    const expected = response({ ...edits[winner], version: version + 1 });
    expect(results[winner].body).toEqual(expected);
    expect(results[1 - winner].body).toEqual(conflict);
    expect((await get(owner).expect(200)).body).toEqual(expected);
  }
});

test('exports the stored plan to its owner, keeps it out of shared reads and cascades account deletion', async () => {
  const owner = await register(), other = await register();
  const room = await createRoom(owner);
  const privateItem = item('private study plan 068 owner marker');
  const shared = { ...empty, items: [item('private study plan 068 other marker')] };
  const saved = { version: 1, items: [privateItem], currentId: privateItem.id };
  await put(owner, { ...saved, version: 0 }).expect(200);
  await put(other, shared).expect(200);

  const self = await api.get(exportPath).set(owner.auth).expect(200);
  const foreign = await api.get(exportPath).set(other.auth).expect(200);
  expect(self.body.progress.studyPlan).toEqual(saved);
  expect(foreign.body.progress.studyPlan).toEqual({ ...shared, version: 1 });
  expect(self.text).not.toContain(shared.items[0].text);
  expect(foreign.text).not.toContain(privateItem.text);

  const { body: { link } } = await api.post('/api/users/shares').set(owner.auth).send({
    showName: true, badges: [], studyMinutes: true, focusMinutes: false, streakDays: false,
  }).expect(201);
  await api.put('/api/social/sharing').set(owner.auth).send({ sessions: true }).expect(200);
  await api.put('/api/social/following/' + owner.user.id).set(other.auth).expect(200);
  for (const read of [
    api.get('/api/shares/' + link.code),
    api.get('/api/social/people/' + owner.user.id).set(other.auth),
    api.get('/api/social/feed').set(other.auth),
    api.get('/api/rooms/' + room.id + '/preview').set(other.auth),
  ]) {
    const { text } = await read.expect(200);
    for (const secret of [privateItem.text, privateItem.id, 'studyPlan', 'currentId']) {
      expect(text).not.toContain(secret);
    }
  }

  await api.delete('/api/users/me').set(owner.auth).send({ password: owner.credentials.password }).expect(200);
  const stored = await db.query('SELECT user_id FROM study_plans WHERE user_id = ANY($1)', [[owner.user.id, other.user.id]]);
  expect(stored.rows).toEqual([{ user_id: other.user.id }]);
  expect((await get(other).expect(200)).body).toEqual(response({ ...shared, version: 1 }));
});

test('a metrics rebuild preserves the saved plan', async () => {
  const owner = await register();
  const saved = { ...empty, items: [item('After metrics rebuild')], version: 1 };
  await put(owner, { ...saved, version: 0 }).expect(200);
  const result = spawnSync('npm', ['run', 'progress:rebuild'], {
    cwd: new URL('../../../', import.meta.url),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    timeout: 20_000,
  });
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect((await get(owner).expect(200)).body).toEqual(response(saved));
});
