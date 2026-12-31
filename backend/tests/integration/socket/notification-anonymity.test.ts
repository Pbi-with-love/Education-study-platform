import { expect, test } from 'vitest';
import { logs } from '../../helpers/boot.ts';
import { api, db, register } from '../../helpers/fixtures.ts';
import { discussion, list, refusing, replay, settle, types, type Tab } from '../../helpers/notifications.ts';

const people = () => Promise.all(Array.from({ length: 4 }, () => register()));
type Accounts = Awaited<ReturnType<typeof people>>;

/** Host (0), two members and one who only watches (3). */
async function scene(accounts: Accounts) {
  const s = await discussion(3, accounts);
  expect(await s.tabs[3].send('room:leave', { roomId: s.roomId })).toEqual({ ok: true, data: { state: 'released' } });
  expect((await s.tabs[3].send('room:join', { roomId: s.roomId, lurk: true })).ok).toBe(true);
  await settle(...s.tabs);
  for (const t of s.tabs) { t.all.length = 0; t.got.length = 0; }
  return s;
}
async function everything(t: Tab, s: Awaited<ReturnType<typeof scene>>) {
  const get = async (url: string) => (await api.get(url).set(t.who.auth)).body;
  return [t.all, await list(t.who), await get('/api/notifications/settings'), await get('/api/users/me/export'),
    await get('/api/sessions/' + s.sessionId + '/summary'), await get('/api/users/feed')];
}
/** Ids, times and slugs differ between two runs; everything else must not. */
function plain(value: unknown, users: string[]) {
  const ids = new Map<string, number>();
  return JSON.parse(JSON.stringify(value, (key, item) => {
    if (typeof item === 'string' && item.startsWith('why ')) return 'why';
    if (key === 'serverTime' || typeof item === 'string' && /^\d{4}-\d\d-\d\dT/.test(item)) return 'time';
    if (typeof item === 'string' && !users.includes(item) && (/^[\da-f-]{36}$/.test(item) || /slug/i.test(key))) {
      if (!ids.has(item)) ids.set(item, ids.size);
      return ids.get(item);
    }
    return item;
  }));
}

/** `asker` asks, `answerer` answers, `acceptor` accepts. Returns what the answerer was told. */
async function accepted(asker: number, acceptor: number, isAnonymous: boolean) {
  const s = await scene(await people());
  const answerer = s.tabs[2];
  const questionId = await s.ask(s.tabs[asker], isAnonymous);
  const messageId = await s.say(answerer, { questionId, body: 'because' });
  await s.accept(s.tabs[acceptor], questionId, messageId);
  await settle(...s.tabs);
  const [mine] = answerer.got;
  return { s, answerer, questionId, mine: { ...mine, notification: { ...mine.notification,
    id: 'id', createdAt: 'time', messageId: 'id', questionId: 'id',
    room: { ...mine.notification.room!, id: 'id', slug: 'slug' } } } };
}

test('accepted by the asker or the controller, anonymous or named: the answerer is told the same', async () => {
  const byAsker = await accepted(1, 1, true);
  expect(byAsker.mine.notification).toMatchObject({ type: 'answer_accepted', actor: null });
  expect(byAsker.answerer.got).toHaveLength(1);
  const asker = byAsker.s.accounts[1];
  for (const i of [0, 2, 3]) {
    const t = byAsker.s.tabs[i];
    const seen = JSON.stringify([t.got, await list(t.who)]);
    for (const secret of [asker.user.id, asker.credentials.username]) expect(seen).not.toContain(secret);
    for (const [event, data] of t.all)
      if (event === 'question:updated') expect((data as { question: { author: unknown } }).question.author).toBeNull();
  }
  expect([byAsker.s.tabs[0].got, byAsker.s.tabs[3].got]).toEqual([[], []]);
  expect((await accepted(1, 0, true)).mine).toEqual(byAsker.mine);
  expect((await accepted(1, 1, false)).mine).toEqual(byAsker.mine);
});

test('with the asker and another person swapped, the others receive the same', async () => {
  const accounts = await people();
  const users = accounts.map(a => a.user.id);
  async function run(asker: number) {
    await db.query('DELETE FROM notifications WHERE user_id=ANY($1)', [users]);
    const s = await scene(accounts);
    const questionId = await s.ask(s.tabs[asker]);
    const messageId = await s.say(s.tabs[0], { questionId, body: 'because' });
    await s.accept(s.tabs[asker], questionId, messageId);
    await settle(...s.tabs);
    const result = [];
    for (const i of [0, 3]) result.push(await everything(s.tabs[i], s));
    const evidence = plain(result, users);
    for (const tab of s.tabs) expect(await tab.send('room:leave', { roomId: s.roomId })).toEqual({ ok: true, data: { state: 'released' } });
    return evidence;
  }
  // Exports hold what earlier runs left behind, so both orders start from a first run.
  await run(1);
  const first = await run(1), second = await run(2);
  const trim = (value: unknown[][]) => value.map(([events, live, settings]) => [events, live, settings]);
  expect(trim(second)).toEqual(trim(first));
});

test('the own answer: nobody gets anything, the others see what any answer shows', async () => {
  const s = await scene(await people());
  const asker = s.tabs[1];
  const questionId = await s.ask(asker);
  await s.say(asker, { questionId, body: 'mine' });
  await settle(...s.tabs);
  for (const t of s.tabs) {
    expect(t.got).toEqual([]);
    expect(await types(t.who)).toEqual([]);
  }
  for (const i of [0, 2, 3])
    expect([...new Set(s.tabs[i].all.map(([event]) => event))].sort()).toEqual(['chat:new', 'question:updated']);
});

test('no log line of the handling holds the asker, also when it fails', async () => {
  const s = await scene(await people());
  const asker = s.tabs[1], id = asker.who.user.id;
  const offset = logs().length;
  await refusing(`WHEN (NEW.user_id = '${id}')`, async () => {
    const questionId = await s.ask(asker);
    await s.say(s.tabs[2], { questionId, body: 'because' });
    const after = logs().length;
    await settle(...s.tabs);
    await replay('question.answered');
    // Without the barrier command of this test, which logs its own sender.
    const lines = logs().slice(after).filter(line => line.event !== 'goal:toggle');
    expect(lines.some(line => String(line.msg).includes('question.answered'))).toBe(true);
    expect(JSON.stringify(lines)).not.toContain(id);
  });
  expect(JSON.stringify(logs().slice(offset).filter(line => line.level >= 40))).not.toContain(id);
});
