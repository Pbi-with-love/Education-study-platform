import { errors } from '../../helpers/boot.ts';
import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

test('anonymous moderator and reporter stay private on every channel, including SQL failure', async () => {
  const host = await register(), mod = await register(), member = await register();
  const { id: roomId } = await createRoom(host);
  const path = '/api/rooms/' + roomId;
  const secrets: string[] = [];
  for (const who of [mod, member]) {
    const { id, username } = who.user;
    const name = crypto.randomUUID(), avatar = 'https://test/' + crypto.randomUUID();
    await db.query('UPDATE user_profiles SET display_name=$2,avatar_url=$3 WHERE user_id=$1', [id,name,avatar]);
    secrets.push(id, username, name, avatar);
    await api.post(path + '/join').set(who.auth).expect(200);
  }
  await api.patch(path + '/members/' + mod.user.id).set(host.auth).send({ role: 'moderator' }).expect(200);
  const tabs = [];
  for (const who of [host, member, mod]) {
    const tab = await connect(who.token);
    await tab.timeout(5000).emitWithAck('room:join', { roomId });
    tabs.push(tab);
  }
  const [owner, reporter, asker] = tabs;
  const sync = tabs.map(tab => waitFor(tab, 'room:phase:changed'));
  await owner.timeout(5000).emitWithAck('room:phase:set', { roomId, phase: 'DISCUSSION' });
  await Promise.all(sync);
  const log: unknown[] = [];
  for (const tab of [owner, reporter]) tab.onAny((event, data) => log.push([event, data]));
  const update = waitFor<{ question: { id: string } }>(reporter, 'question:updated');
  await asker.timeout(5000).emitWithAck('question:ask', { roomId, body: 'hidden', isAnonymous: true });
  const targetId = (await update).question.id;
  const post = () => api.post('/api/reports').set(member.auth).send({ roomId, targetType: 'question', targetId, reason: 'spam' });
  const failures = errors();
  try {
    await db.query(`CREATE FUNCTION refuse_report() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'secret % %', NEW.reported_user_id, NEW.reporter_user_id; END $$;
      CREATE TRIGGER refuse_report BEFORE INSERT ON reports FOR EACH ROW EXECUTE FUNCTION refuse_report()`);
    const failure = await post().expect(500);
    log.push(failure.body);
    expect(failure.body.code).toBe('INTERNAL');
    expect(failures()).toMatchObject([{ msg: 'Report command failed', err: { code: 'P0001' } }]);
    log.push(failures());
  } finally {
    await db.query('DROP FUNCTION IF EXISTS refuse_report() CASCADE');
  }
  const ack = await post().expect(201);
  expect(ack.body).toEqual({ ok: true });
  const list = async (who: typeof host) => (await api.get(path + '/reports').set(who.auth).expect(200)).body;
  const visible = await list(host), own = await list(mod);
  expect(visible.reports).toMatchObject([{ targetId, isAnonymous: true, content: 'hidden', reportedUser: null }]);
  expect(own).toEqual({ ok: true, reports: [] });
  log.push(ack.body, visible, own);
  for (const secret of secrets) expect(JSON.stringify(log)).not.toContain(secret);
});
