import { errors } from '../../helpers/boot.ts';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';

const people = () => Promise.all(Array.from({ length: 4 }, () => register()));
const ask = { body: 'why?', isAnonymous: true };
async function scene(accounts: Awaited<ReturnType<typeof people>>, extra = false) {
  const { id: roomId, activeSessionId: sessionId } = await createRoom(accounts[0]);
  const path = '/api/rooms/' + roomId;
  const tabs = [];
  for (const [i, account] of (extra ? [...accounts, accounts[1]] : accounts).entries()) {
    if (i && i < 4) await api.post(path + '/join').set(account.auth).expect(200);
    const socket = await connect(account.token);
    const log: [string, unknown][] = [];
    const send = async (event: string, data = {}) => {
      const ack = await socket.timeout(3000).emitWithAck(event, { roomId, sessionId, ...data });
      log.push(['ack', ack]);
      return ack;
    };
    expect((await send('room:join', { lurk: i === 3 })).ok).toBe(true);
    tabs.push({ socket, send, log, account });
  }
  const ready = tabs.map(t => new Promise<void>(resolve => t.socket.once('room:phase:changed', () => resolve())));
  await tabs[0].send('room:phase:set', { phase: 'DISCUSSION' });
  await Promise.all(ready);
  for (const { socket, log } of tabs) {
    log.length = 0;
    socket.onAny((event, data) => log.push([event, data]));
  }
  const summary = '/api/sessions/' + sessionId + '/summary';
  return { tabs, path, summary, roomId };
}

test('scan all peers, private tabs and acceptance of self answer', async () => {
  const accounts = await people();
  const id = accounts[1].user.id;
  await db.query("UPDATE user_profiles SET display_name='Unique024',avatar_url='https://unique024.test' WHERE user_id=$1", [id]);
  const { tabs, summary, roomId } = await scene(accounts, true);
  const [host, asker, member, viewer, tab] = tabs;
  const mine = vi.fn();
  tab.socket.on('question:mine', mine);
  expect(await asker.send('question:ask', ask)).toEqual({ ok: true });
  const questionId = (await db.query('SELECT id FROM questions WHERE room_id=$1',[roomId])).rows[0].id;
  expect(await asker.send('question:ask', { ...ask, body: ' ' })).toMatchObject({ code: 'INVALID_INPUT' });
  expect(await asker.send('question:vote', { questionId, vote: true })).toMatchObject({ code: 'OWN_QUESTION' });
  const answer = { body: 'a', questionId };
  const self = (await asker.send('chat:send', { ...answer, body: '@'+accounts[2].credentials.username, mentionIds: [accounts[2].user.id] })).data;
  const other = (await member.send('chat:send', answer)).data;
  for (const [who,messageId] of [[asker,self.id],[asker,other.id],[host,self.id]] as const)
    expect(await who.send('question:accept', { questionId, messageId })).toEqual({ ok: true });
  const own = { roomId, askedIds: [questionId], votedIds: [] };
  expect(mine).toHaveBeenCalledWith(own);
  expect(asker.log.filter(([e]) => e === 'question:mine')).toEqual([['question:mine',own]]);
  for (const peer of [host, member, viewer]) {
    await vi.waitFor(() => expect(peer.log.filter(([e]) => e === 'question:updated')).toHaveLength(6));
    const updates = peer.log.filter(([e]) => e === 'question:updated');
    expect(updates).toHaveLength(6);
    expect(updates.at(-1)?.[1]).toMatchObject({ question: { author: null, answerCount: 2, acceptedAnswer: { senderUserId: id } } });
    for (const [event,data] of peer.log) {
      // Only the person who answered may be told something, and only by notification:new (035).
      expect(['question:updated','chat:new','ack', ...peer === member ? ['notification:new'] : []]).toContain(event);
      // The mention in the asker's own, named chat message says who sent it, as chat:new does.
      if (event === 'notification:new' && (data as {notification:{messageId:string}}).notification.messageId === self.id) continue;
      if (event === 'chat:new' && (data as {id:string}).id === self.id) continue;
      const encoded = JSON.stringify(data,(k,v) => k === 'acceptedAnswer' && v?.messageId === self.id ? null : v);
      for (const secret of [id, accounts[1].credentials.username,'Unique024','unique024.test',asker.socket.id!,tab.socket.id!])
        expect(encoded).not.toContain(secret);
    }
  }
  expect((await host.send('room:join')).data.myQuestions).toEqual({ askedIds: [], votedIds: [] });
  expect((await api.get(summary).set(host.account.auth)).body.summary.questions).toEqual({ total: 1, answered: 1 });
});

test('swap only asker, compare ordered observer events, snapshots and HTTP', async () => {
  const accounts = await people();
  const users = accounts.map(a => a.user.id);
  async function run(i: number) {
    const { tabs,path,summary,roomId } = await scene(accounts);
    const asker = tabs[i], host = tabs[0];
    expect(await asker.send('question:ask', ask)).toEqual({ ok: true });
    const questionId = (await db.query('SELECT id FROM questions WHERE room_id=$1',[roomId])).rows[0].id;
    await asker.send('question:ask', { ...ask, body: '' });
    await asker.send('question:vote',{ questionId, vote: true });
    for (const body of ['one','two']) {
      const messageId = (await host.send('chat:send',{ questionId,body })).data.id;
      await asker.send('question:accept',{ questionId,messageId });
    }
    const result = [];
    for (const peer of [host,tabs[3]]) {
      await peer.send('room:join',{ lurk: peer !== host });
      const get = async (url:string) => {
        const res = await api.get(url).set(peer.account.auth);
        return [res.status,res.body];
      };
      const lobby = (await api.get('/api/rooms').set(peer.account.auth).expect(200)).body;
      const current = (r:{id:string}) => r.id === roomId;
      // The host answered and may or may not have been told yet; 035 compares that.
      if (peer !== host) expect(peer.log.filter(([e]) => e === 'notification:new')).toEqual([]);
      result.push([peer.log.filter(([e]) => e !== 'notification:new'),await get(summary),await get(path+'/access'),lobby.publicRooms.filter(current),
        lobby.history.filter(current),await get('/api/rooms/knowledge-feed'),await get('/api/users/feed')]);
    }
    const ids = new Map<string,number>();
    const evidence = JSON.parse(JSON.stringify(result,(key,value) => {
      if (key === 'serverTime' || typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)) return 'time';
      if (typeof value === 'string' && !users.includes(value) && (/^[\da-f-]{36}$/.test(value) || /socketId|slug/i.test(key))) {
        if (!ids.has(value)) ids.set(value,ids.size);
        return ids.get(value);
      }
      return value;
    }));
    for (const tab of tabs) expect(await tab.send('room:leave')).toEqual({ ok: true, data: { state: 'released' } });
    return evidence;
  }
  expect(await run(1)).toEqual(await run(2));
});

test('failed insert stays private and events job has no progress effects', async () => {
  await db.query('UPDATE domain_events SET processed_at=clock_timestamp() WHERE processed_at IS NULL');
  const { tabs,roomId } = await scene(await people());
  const asker = tabs[1];
  await drain();
  for (const tab of tabs) {
    await tab.send('question:ask', { body: '' });
    tab.log.length = 0;
  }
  const log = errors();
  try {
    await db.query(`CREATE FUNCTION refuse024() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'blocked %', NEW.author_user_id; END $$;
      CREATE TRIGGER refuse024 BEFORE INSERT ON questions FOR EACH ROW EXECUTE FUNCTION refuse024()`);
    expect(await asker.send('question:ask',ask)).toMatchObject({ code:'INTERNAL' });
    expect(JSON.stringify(asker.log)).not.toContain(asker.account.user.id);
    for (const peer of tabs.filter(t => t !== asker)) expect(peer.log).toEqual([]);
    expect(JSON.stringify(log())).not.toContain(asker.account.user.id);
  } finally {  await db.query('DROP FUNCTION IF EXISTS refuse024() CASCADE'); }
  const progress = () => Promise.all(['user_daily_metrics','user_topic_progress','user_achievements','activity_feed']
    .map(async table => (await db.query('SELECT * FROM '+table+' t ORDER BY t::text')).rows));
  const before = await progress();
  expect(await asker.send('question:ask',ask)).toEqual({ ok:true });
  await vi.waitFor(() => tabs.forEach(t => expect(t.log.some(([e]) => e === 'question:updated')).toBe(true)));
  for (const t of tabs) {
    expect(JSON.stringify(t.log)).not.toContain(asker.account.user.id);
    t.log.length = 0;
  }
  await drain();
  expect(await progress()).toEqual(before);
  tabs.forEach(t => expect(t.log).toEqual([]));
  expect((await db.query('SELECT id FROM questions WHERE room_id=$1',[roomId])).rowCount).toBe(1);
});

test('question failure logs only a fixed label and SQLSTATE, never author or details', async () => {
  const { tabs } = await scene(await people());
  const asker = tabs[1];
  const log = errors();
  try {
    await db.query(`CREATE FUNCTION refuse_private() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'asker %', NEW.author_user_id USING DETAIL = NEW.body; END $$;
      CREATE TRIGGER refuse_private BEFORE INSERT ON questions FOR EACH ROW EXECUTE FUNCTION refuse_private()`);
    expect(await asker.send('question:ask', { ...ask, body: asker.account.credentials.username })).toMatchObject({ code: 'INTERNAL' });
    expect(log()).toMatchObject([{ msg: 'Question command failed', err: { code: 'P0001' } }]);
    for (const secret of [asker.account.user.id, asker.account.credentials.username])
      expect(JSON.stringify(log())).not.toContain(secret);
  } finally {

    await db.query('DROP FUNCTION IF EXISTS refuse_private() CASCADE');
  }
});
