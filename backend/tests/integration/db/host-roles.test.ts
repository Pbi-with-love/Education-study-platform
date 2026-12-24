import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';

const file = new URL('../../../migrations/0003_host-roles.sql', import.meta.url);

test('0003 restores the host role and changes no other row', async () => {
  const [owner, moderator, member] = [await register(), await register(), await register()];
  const room = await createRoom(owner);
  for (const user of [moderator, member])
    await api.post(`/api/rooms/${room.id}/join`).set(user.auth).expect(200);
  for (const [user, role] of [
    [owner, 'member'],
    [moderator, 'moderator'],
  ] as const)
    await db.query('UPDATE room_members SET role=$3 WHERE room_id=$1 AND user_id=$2', [
      room.id,
      user.user.id,
      role,
    ]);
  const read = async () =>
    (await db.query('SELECT * FROM room_members WHERE room_id=$1 ORDER BY id', [room.id])).rows;
  const before = await read();
  // A missing file runs nothing, so the assertion below reports the unrepaired role.
  const sql = existsSync(file) ? readFileSync(file, 'utf8').split(/^--\s*down migration/im)[0] : '';
  await db.query(sql);
  expect(await read()).toEqual(
    before.map((row) => (row.user_id === owner.user.id ? { ...row, role: 'host' } : row)),
  );
});
