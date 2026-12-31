import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, createAndVacate, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';

async function lobby() {
  await db.query("UPDATE study_rooms SET visibility='private'");
  const host = await register();
  const list = async (filters = {}) => (await api.get('/api/rooms').set(host.auth).query(filters).expect(200)).body;
  const ids = async (filters = {}) => (await list(filters)).publicRooms.map((r: { id: string }) => r.id);
  return { host, list, ids };
}

test('topic, level, state, literal search, AND, invalid filters and visibility', async () => {
  const { host, list, ids } = await lobby();
  const attrs = { title: '100% study', description: 'a_b\\path', difficultyLevel: 'advanced' };
  const room = await createAndVacate(host, 'Explore Topic', attrs);
  const other = await createAndVacate(host, undefined, { title: '1000 axb' });
  await createAndVacate(host, 'Explore Topic', { ...attrs, visibility: 'private' });
  const unlisted = await createAndVacate(host, 'Explore Topic', attrs);
  await db.query("UPDATE study_rooms SET visibility='unlisted' WHERE id=$1", [unlisted.id]);
  const closed = await createAndVacate(host, 'Explore Topic', attrs);
  await api.post('/api/rooms/' + closed.id + '/close').set(host.auth).expect(200);
  expect(await ids()).toEqual([other.id, room.id]);
  for (const filters of [{ topic: 'explore-topic' }, { level: 'advanced' }, { q: '100%' }, { q: 'a_b' },
    { q: '\\' }, { q: ' eXPLORE ' }, { q: 'STUDY' }, { q: 'PaTH' },
    { topic: 'explore-topic', level: 'advanced', state: 'open', q: 'study' }])
    expect(await ids(filters)).toEqual([room.id]);
  expect(await ids({ level: 'beginner', q: 'study' })).toEqual([]);
  expect(await ids({ topic: 'unknown-025' })).toEqual([]);
  expect((await list({ page: 100 })).history).toEqual((await list()).history);
  for (const filters of [{ topic: 'bad slug' }, { level: 'easy' }, { state: 'busy' }, { q: '  ' },
    { q: 'x'.repeat(101) }, { page: 0 }, { page: 101 }, { page: 1.2 }, { page: 'x' }])
    await api.get('/api/rooms').set(host.auth).query(filters).expect(400);
  const tab = await connect(host.token);
  const roomId = room.id;
  await tab.timeout(5000).emitWithAck('room:join', { roomId });
  for (const [cycleType, state] of [['focus', 'focusing'], ['long_break', 'break']]) {
    await tab.timeout(5000).emitWithAck('pomodoro:start', { roomId, cycleType });
    expect(await ids({ state })).toEqual([room.id]);
    await tab.timeout(5000).emitWithAck('pomodoro:pause', { roomId });
    expect(await ids({ state })).toEqual([room.id]);
    expect(await ids({ state: 'open' })).toEqual([other.id]);
    await tab.timeout(5000).emitWithAck('pomodoro:cancel', { roomId });
  }
});

test('thirty tied rooms page exactly once and online users change order', async () => {
  const { host, list, ids } = await lobby();
  const all: string[] = [];
  for (let i = 0; i < 30; i++) all.push((await createAndVacate(host)).id);
  await db.query("UPDATE study_rooms SET created_at='2025-01-01' WHERE id=ANY($1)", [all]);
  const pages = await Promise.all([1, 2, 3].map(page => list({ page })));
  expect(pages.map(p => p.hasMore)).toEqual([true, true, false]);
  expect(pages.map(p => p.publicRooms.length)).toEqual([12, 12, 6]);
  const ordered = pages.flatMap(p => p.publicRooms.map((r: { id: string }) => r.id));
  expect([...ordered].sort()).toEqual(all.sort());
  expect(await ids()).toEqual(ordered.slice(0, 12));
  const roomId = ordered.at(-1);
  const guest = await register();
  const join = async (token: string, lurk = false) => {
    const tab = await connect(token);
    expect(await tab.timeout(5000).emitWithAck('room:join', { roomId, lurk })).toMatchObject({ ok: true });
    return tab;
  };
  await join(host.token);
  await join(host.token);
  await join((await register()).token, true);
  await api.post('/api/rooms/' + roomId + '/join').set(guest.auth).expect(200);
  const first = async () => (await list()).publicRooms[0];
  expect(await first()).toMatchObject({ id: roomId, participantCount: 1 });
  const tab = await join(guest.token);
  expect(await first()).toMatchObject({ participantCount: 2 });
  tab.disconnect();
  await vi.waitFor(async () => expect(await first()).toMatchObject({ participantCount: 1 }), { timeout: 5000 });
});

test('two and twelve rooms use one live, one public, one history and one profile query', async () => {
  const { host, list } = await lobby();
  for (let i = 1; i <= 12; i++) {
    await createAndVacate(host);
    if (i !== 2 && i !== 12) continue;
    const spy = vi.spyOn(pg.Client.prototype, 'query');
    try {
      expect((await list()).publicRooms).toHaveLength(i);
      const sql = spy.mock.calls.map(args => String(args[0]).replace(/\s+/g, ' '));
      for (const table of ['room_sessions', 'study_rooms sr', 'room_members rm', 'user_profiles'])
        expect(sql.filter(q => q.includes('FROM ' + table))).toHaveLength(1);
    } finally { spy.mockRestore(); }
  }
});
