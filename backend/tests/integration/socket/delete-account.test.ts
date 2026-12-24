import { expect, test } from 'vitest';
import { api, register } from '../../helpers/fixtures.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

test('disconnect two tabs and outside socket, one departure, immediate host and controller', async () => {
  const { host, account, guest, ids } = await setup();
  const second = await connect(account.token), outside = await connect(account.token);
  expect((await second.emitWithAck('room:join', ids)).ok).toBe(true);
  const left: unknown[] = [], changes: unknown[] = [], controls: unknown[] = [];
  guest.on('participant:left', data => left.push(data));
  guest.on('participant:updated', data => changes.push(data));
  guest.on('room:controller', data => controls.push(data));
  const disconnected = [host,second,outside].map(tab => new Promise(resolve => tab.once('disconnect',resolve)));
  await api.delete('/api/users/me').set(account.auth).send({ password: 'password' }).expect(200);
  await Promise.all(disconnected);
  expect(await guest.emitWithAck('room:close', ids)).toEqual({ ok: true });
  expect(left).toEqual([{ roomId: ids.roomId, userId: account.user.id }]);
  expect(changes).toContainEqual(expect.objectContaining({ participant: expect.objectContaining({ role: 'host' }) }));
  expect(controls).toContainEqual(expect.objectContaining({ controllerUserId: expect.any(String) }));
});

test('anonymous question and report unchanged for moderator', async () => {
  const { account, host, guest, ids } = await setup();
  const mod = await register(), path = '/api/rooms/' + ids.roomId;
  await api.post(path+'/join').set(mod.auth).expect(200);
  await api.patch(path+'/members/'+mod.user.id).set(account.auth).send({ role:'moderator' }).expect(200);
  await host.emitWithAck('room:phase:set', { ...ids, phase:'DISCUSSION' });
  const update = waitFor<{ question: { id: string } }>(guest, 'question:updated');
  await host.emitWithAck('question:ask', { ...ids, body:'secret asker', isAnonymous:true });
  const targetId = (await update).question.id;
  await api.post('/api/reports').set(mod.auth).send({ roomId: ids.roomId, targetType:'question', targetId, reason:'spam' }).expect(201);
  async function visible() {
    const tab = await connect(mod.token);
    const result = await tab.emitWithAck('room:join', ids);
    const reports = (await api.get(path+'/reports').set(mod.auth).expect(200)).body.reports;
    expect(reports).toHaveLength(1);
    expect(result.data.questions).toHaveLength(1);
    return { questions: result.data.questions, reports };
  }
  const before = await visible();
  await api.delete('/api/users/me').set(account.auth).send({ password:'password' }).expect(200);
  expect(await visible()).toEqual(before);
});
