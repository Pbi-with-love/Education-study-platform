import { expect } from 'vitest';
import type { Notification } from '@nexus/contracts';
import { api, createRoom, db, register } from './fixtures.ts';
import { connect } from './socket.ts';
import { drain } from './events.ts';
import type { Account } from './groups.ts';

export type Live = { notification: Notification; unread: number };
export async function tab(who: Account) {
  const socket = await connect(who.token);
  const got: Live[] = [], read: { unread: number }[] = [], all: [string, unknown][] = [];
  socket.on('notification:new', (value: Live) => got.push(value));
  socket.on('notification:read', (value: { unread: number }) => read.push(value));
  socket.onAny((event: string, value: unknown) => all.push([event, value]));
  const send = (event: string, data: object = {}) => socket.timeout(6000).emitWithAck(event, data);
  // An ack comes after everything the server sent this socket before it.
  return { socket, got, read, all, who, send, barrier: () => send('goal:toggle') };
}
export type Tab = Awaited<ReturnType<typeof tab>>;

export async function settle(...tabs: Tab[]) {
  await drain();
  await Promise.all(tabs.map(t => t.barrier()));
}

export async function join(roomId: string, who: Account): Promise<string> {
  return (await api.post('/api/rooms/' + roomId + '/join').set(who.auth).expect(200)).body.sessionId;
}
export const leave = (roomId: string, sessionId: string, who: Account) =>
  api.post('/api/rooms/' + roomId + '/leave').set(who.auth).send({ roomId, sessionId }).expect(200);

/** A room in discussion, with the host and `extra` members in it, one tab each. */
export async function discussion(extra = 2, given?: Account[]) {
  const accounts = given ?? await Promise.all(Array.from({ length: extra + 1 }, () => register()));
  const room = await createRoom(accounts[0]);
  const roomId: string = room.id, sessionId: string = room.activeSessionId;
  const tabs: Tab[] = [];
  for (const [i, who] of accounts.entries()) {
    if (i) await join(roomId, who);
    const t = await tab(who);
    expect((await t.send('room:join', { roomId, sessionId })).ok).toBe(true);
    tabs.push(t);
  }
  const ids = { roomId, sessionId };
  expect((await tabs[0].send('room:phase:set', { ...ids, phase: 'DISCUSSION' })).ok).toBe(true);
  const say = async (t: Tab, data: object) => {
    const ack = await t.send('chat:send', { ...ids, ...data });
    expect(ack.ok, JSON.stringify(ack)).toBe(true);
    return ack.data.id as string;
  };
  const mention = (t: Tab, ...who: Account[]) => say(t, {
    body: who.map(w => '@' + w.credentials.username).join(' '), mentionIds: who.map(w => w.user.id),
  });
  async function ask(t: Tab, isAnonymous = true): Promise<string> {
    const body = 'why ' + crypto.randomUUID();
    expect((await t.send('question:ask', { ...ids, body, isAnonymous })).ok).toBe(true);
    return (await db.query('SELECT id FROM questions WHERE body=$1', [body])).rows[0].id;
  }
  const accept = async (t: Tab, questionId: string, messageId: string) =>
    expect(await t.send('question:accept', { ...ids, questionId, messageId })).toEqual({ ok: true });
  return { accounts, tabs, ...ids, say, mention, ask, accept };
}

export async function rows(who: Account) {
  return (await db.query('SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at,id', [who.user.id])).rows;
}
export const types = async (who: Account) => (await rows(who)).map(row => row.type as string);
export async function list(who: Account, query = '') {
  return (await api.get('/api/notifications' + query).set(who.auth).expect(200)).body as
    { notifications: Notification[]; hasMore: boolean; unread: number };
}
export async function replay(type: string) {
  await db.query('UPDATE domain_events SET processed_at=NULL,attempts=0 WHERE type=$1', [type]);
  await drain();
}
export async function refusing(sql: string, work: () => Promise<void>) {
  await db.query(`CREATE FUNCTION refuse035() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'refused %', NEW.user_id; END $$;
    CREATE TRIGGER refuse035 BEFORE INSERT ON notifications FOR EACH ROW ${sql} EXECUTE FUNCTION refuse035()`);
  try {
    await work();
  } finally {
    await db.query('DROP FUNCTION IF EXISTS refuse035() CASCADE');
  }
}
