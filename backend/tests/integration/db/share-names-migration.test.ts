import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { api, db } from '../../helpers/fixtures.ts';

// Registered with email and password only, so the stored name is the one the server made.
async function account(email: string) {
  const { body } = await api.post('/api/auth/register').send({ email, password: 'password' }).expect(201);
  return body.user as { id: string; displayName: string };
}
const set = (id: string, username: string, displayName?: string) => db.query(
  'UPDATE user_profiles SET username=$2,display_name=COALESCE($3,display_name) WHERE user_id=$1',
  [id, username, displayName ?? null]);
const name = async (id: string) =>
  (await db.query('SELECT display_name FROM user_profiles WHERE user_id=$1', [id])).rows[0].display_name;
const unique = () => crypto.randomUUID().slice(0, 8);

test('names made from the email before the username changed follow the username; others stay', async () => {
  const locals = {
    plain: 'plain' + unique(), dots: 'first.last.' + unique(), plus: 'me+tag' + unique(),
    capitals: 'Ada.LOVE-Lace' + unique(), long: 'abcdefghij.klmnopqrst.uvwxyz' + unique(),
  };
  const emails = [...Object.values(locals).map((local) => local + '@example.test'),
    '+.-@' + unique() + '.example.test'];
  const renamed: { id: string; username: string }[] = [];
  for (const email of emails) {
    const { id } = await account(email);
    const username = 'r' + unique();
    await set(id, username);
    renamed.push({ id, username });
  }
  const kept: { id: string; displayName: string }[] = [];
  for (const similar of [
    () => 'Grace Hopper', (made: string) => made.slice(0, -1), (made: string) => made + '0',
    (made: string) => made.slice(0, -1) + 'g', (made: string) => 'x' + made,
    () => 'someoneelse_0a1b2c', (made: string) => made.toUpperCase(),
  ]) {
    const { id, displayName } = await account('near' + unique() + '@example.test');
    const chosen = similar(displayName);
    await set(id, 'r' + unique(), chosen);
    kept.push({ id, displayName: chosen });
  }

  const sql = await readFile(new URL('../../../migrations/0016_share-links.sql', import.meta.url), 'utf8');
  await db.query(sql.slice(sql.indexOf('UPDATE user_profiles')));

  for (const { id, username } of renamed) expect(await name(id), username).toBe(username);
  for (const { id, displayName } of kept) expect(await name(id), displayName).toBe(displayName);
});
