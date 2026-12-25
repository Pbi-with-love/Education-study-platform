import { api, db, register } from './fixtures.ts';

export type Account = Awaited<ReturnType<typeof register>>;
export const gurl = (id: string, rest = '') => '/api/groups/' + id + rest;

export async function createGroup(owner: Account, name = 'Graph club') {
  const res = await api.post('/api/groups').set(owner.auth).send({ name, icon: 'book', color: 'blue' }).expect(201);
  return res.body.group;
}
export async function linkFor(id: string, who: Account): Promise<string> {
  return (await api.post(gurl(id, '/invite-link')).set(who.auth).expect(201)).body.inviteLink.code;
}
export const invite = (id: string, by: Account, username: string) =>
  api.post(gurl(id, '/invitations')).set(by.auth).send({ username });

/** A member who came in by the link; the owner makes them a moderator if asked. */
export async function addMember(id: string, owner: Account, role: 'member' | 'moderator' = 'member') {
  const who = await register();
  await api.post(gurl(id, '/join')).set(who.auth).send({ inviteCode: await linkFor(id, owner) }).expect(200);
  if (role === 'moderator')
    await api.patch(gurl(id, '/members/' + who.user.id)).set(owner.auth).send({ role }).expect(200);
  return who;
}
export async function roster(id: string) {
  const { rows } = await db.query(
    `SELECT m.user_id, CASE WHEN m.user_id=g.owner_user_id THEN 'owner' ELSE m.role END AS role
     FROM group_members m JOIN study_groups g ON g.id=m.group_id WHERE m.group_id=$1`, [id]);
  return Object.fromEntries(rows.map(row => [row.user_id, row.role])) as Record<string, string>;
}
/** Every row of the three group tables of one group, to see that nothing changed. */
export async function state(id: string) {
  const read = async (sql: string) => (await db.query(sql, [id])).rows;
  return {
    group: await read('SELECT * FROM study_groups WHERE id=$1'),
    members: await read('SELECT * FROM group_members WHERE group_id=$1 ORDER BY user_id'),
    invitations: await read('SELECT * FROM group_invitations WHERE group_id=$1 ORDER BY user_id'),
  };
}
