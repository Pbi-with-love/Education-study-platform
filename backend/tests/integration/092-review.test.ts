import type { Socket } from 'socket.io-client';
import { expect, test, vi } from 'vitest';
import { hallSyncResultSchema, type HallInvalidate } from '@nexus/contracts';
import '../helpers/boot.ts';
import { api, createRoom, register } from '../helpers/fixtures.ts';
import { connect } from '../helpers/socket.ts';

type Account = Awaited<ReturnType<typeof register>>;
const save = (who: Account, hair: string) => api.put('/api/users/hall-appearance').set(who.auth).send({
  catalogVersion: 1, expectedRevision: 0, appearance: { skin: 1, face: 'A', hair, top: 'Sweater', topColor: 'rust',
    bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'] },
}).expect(200);
const settle = () => new Promise(resolve => setTimeout(resolve, 400));
async function befriend(a: Account, b: Account) {
  for (const [who, whom] of [[a, b], [b, a]]) {
    await api.put('/api/social/sharing').set(whom.auth).send({ sessions: true }).expect(200);
    await api.put('/api/social/following/' + whom.user.id).set(who.auth).expect(200);
  }
}
async function sit(who: Account, tab: Socket) {
  const room = await createRoom(who);
  expect(await tab.timeout(5000).emitWithAck('room:join', { roomId: room.id })).toMatchObject({ ok: true });
}
async function watch(who: Account) {
  const tab = await connect(who.token);
  const events: HallInvalidate[] = [];
  tab.on('hall:invalidate', event => events.push(event));
  const result = await tab.timeout(3000).emitWithAck('hall:sync', { scopes: ['tables', 'friends'] });
  hallSyncResultSchema.parse(result.data);
  return events;
}
const scopes = (events: HallInvalidate[]) => events.map(event => event.scope).sort();

async function people(seated: boolean) {
  const who = await register(), friend = await register(), stranger = await register();
  await befriend(friend, who);
  if (seated) await sit(who, await connect(who.token));
  await settle();
  return { who, friend: await watch(friend), stranger: await watch(stranger) };
}

test.each([['a seated', true, 'Tousled'], ['an unseated', false, 'Braids']])(
  '%s person saving a look nobody can see a change in tells nobody', async (_, seated, hair) => {
    const { who, friend, stranger } = await people(seated);
    await save(who, hair);
    await settle();
    expect(scopes(friend)).toEqual([]);
    expect(scopes(stranger)).toEqual([]);
  });

test('a seated person changing their look reaches the tables of friend and stranger, not Friends', async () => {
  const { who, friend, stranger } = await people(true);
  await save(who, 'Braids');
  await vi.waitFor(() => expect(scopes(stranger)).toEqual(['tables']));
  await settle();
  expect(scopes(friend)).toEqual(['tables']);
});
