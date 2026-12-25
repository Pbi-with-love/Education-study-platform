import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { addMember, createGroup, gurl } from '../../helpers/groups.ts';

test('nothing of the other group but name, icon, colour and finished days gets out', async () => {
  const owner = await register(), theirs = await register();
  const mine = (await createGroup(owner, 'Ours')).id, other = (await createGroup(theirs, 'Visible name')).id;
  const hidden = [await addMember(other, theirs), await addMember(other, theirs, 'moderator')];
  await db.query("UPDATE study_groups SET time_zone='Pacific/Chatham' WHERE id=$1", [other]);
  await api.put(gurl(other, '/weekly-goal')).set(theirs.auth).send({ minutes: 1234 }).expect(200);
  const room = (await api.post(gurl(other, '/room')).set(theirs.auth).expect(201)).body.room;
  const secrets = [other, room.id, 'Pacific/Chatham', '1234', ...[theirs, ...hidden].flatMap(who =>
    [who.user.id, who.credentials.username])];

  const socket = await connect(owner.token);
  const events: unknown[] = [];
  socket.onAny((name, payload) => events.push([name, payload]));
  const responses: { status: number; body: unknown }[] = [];
  const call = async (method: 'get' | 'post' | 'delete', path: string, body?: object) => {
    const request = api[method](gurl(mine, path)).set(owner.auth);
    const res = await (body ? request.send(body) : request);
    responses.push({ status: res.status, body: res.body });
    return res.body;
  };
  const code = (await api.post(gurl(other, '/challenge/link')).set(theirs.auth).expect(201)).body.link.code;
  await call('get', '/challenge/preview?code=' + code);
  await call('get', '/challenge/preview?code=nope');
  await call('post', '/challenge/accept', { code });
  await call('post', '/challenge/accept', { code });
  await call('post', '/challenge/link');
  const before = await call('get', '/challenge');
  // Their minutes of today change no answer of ours.
  await db.query(`INSERT INTO group_focus(cycle_id,group_id,started_at,ended_at,seconds)
    SELECT gen_random_uuid(),$1,clock_timestamp(),clock_timestamp(),1500`, [other]);
  expect(await call('get', '/challenge')).toEqual(before);
  expect((await call('get', '/week')).week.minutes).toBe(0);
  await api.post(gurl(other, '/challenge/stop')).set(theirs.auth).expect(200);
  expect((await call('get', '/challenge')).challenge.them).toEqual({ name: 'Visible name', icon: 'book', color: 'blue', minutes: 0 });
  await call('post', '/challenge/stop');
  await socket.emitWithAck('room:leave', {});
  expect(events.length).toBeGreaterThan(0);
  const text = JSON.stringify([responses, events]);
  for (const secret of secrets) expect(text, secret).not.toContain(secret);
  expect(Object.keys(before.challenge).sort()).toEqual(
    ['asOf', 'endsAt', 'ourMinutesNow', 'outcome', 'startsAt', 'state', 'them', 'us']);
});
