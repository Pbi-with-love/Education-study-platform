import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';
import { discussion } from '../../helpers/notifications.ts';
import { drain } from '../../helpers/events.ts';
import { consent, patch, pin } from '../../helpers/notes.ts';

// What another run with other people would change anyway.
const same = (value: unknown, names: Map<string, string>) => {
  let text = JSON.stringify(value);
  for (const [from, to] of names) text = text.replaceAll(from, to);
  return text.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'ID').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'DATE')
    .replace(/(why|aha) ID/g, '$1');
};

/**
 * One answer in a group room. `one`, `two`, the answerer and a third person pin it, share it and ask to publish it.
 * Either `one` or `two` asked the question; everything else is the same in both runs.
 */
async function run(isAnonymous: boolean, askedByTwo = false) {
  const owner = await register(), answerer = await register(), third = await register();
  const { id: groupId } = await createGroup(owner);
  const inviteCode = async () => (await api.post(gurl(groupId, '/invite-link')).set(owner.auth).expect(201))
    .body.inviteLink.code;
  for (const who of [answerer, third])
    await api.post(gurl(groupId, '/join')).set(who.auth).send({ inviteCode: await inviteCode() }).expect(200);
  const one = await addMember(groupId, owner), two = await addMember(groupId, owner);
  const s = await discussion(4, [owner, answerer, third, one, two]);
  await db.query("UPDATE study_rooms SET group_id=$2,visibility='private' WHERE id=$1", [s.roomId, groupId]);
  const questionId = await s.ask(s.tabs[askedByTwo ? 4 : 3], isAnonymous);
  const messageId = await s.say(s.tabs[1], { questionId, body: 'the answer' });
  const pinners: [string, Account][] = [['one', one], ['two', two], ['answerer', answerer], ['third', third]];
  const seen: Record<string, unknown[]> = {};
  const ids: string[] = [];
  for (const [name, who] of pinners) {
    const made = await pin(who, messageId, 'group').expect(201);
    ids.push(made.body.note.id);
    seen[name] = [made.body, (await patch(who, made.body.note.id, { public: true }).expect(200)).body];
  }
  await drain();
  const get = async (who: Account, path: string) => (await api.get(path).set(who.auth).expect(200)).body;
  seen.answerer.push(await get(answerer, '/api/notes/about-me'), await get(answerer, '/api/notifications'));
  for (const id of ids) if (id !== ids[2]) await consent(answerer, id, true).expect(200);
  for (const [name, who] of [...pinners, ['owner', owner] as [string, Account]]) {
    const all = await get(who, '/api/notes/public');
    (seen[name] ??= []).push(await get(who, '/api/notes'), await get(who, gurl(groupId, '/notes')),
      { notes: all.notes.filter((n: { id: string }) => ids.includes(n.id)) });
  }
  const exported = (await get(askedByTwo ? one : two, '/api/users/me/export')).discussion;
  const people = [owner, answerer, third, one, two];
  const text = same([seen, exported.notes, exported.questions], new Map(people.map((who, i) =>
    [who.user.username, 'person' + i])));
  return { text, published: (seen.owner.at(-1) as { notes: unknown[] }).notes };
}

test('nothing tells who asked an anonymous question', async () => {
  const first = await run(true), swapped = await run(true, true);
  expect(first.text).toBe(swapped.text);
  expect(first.text).toContain('the answer');
});

test('a named question looks the same, and the public form has no question', async () => {
  const named = await run(false), anonymous = await run(true);
  expect(named.text).toBe(anonymous.text);
  expect(named.published).toHaveLength(4);
  const text = JSON.stringify(named.published);
  for (const key of ['question', 'why ', 'group', '"room']) expect(text).not.toContain(key);
});
