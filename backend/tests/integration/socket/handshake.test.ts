import { test, expect } from 'vitest';
import { client, waitFor } from '../../helpers/socket.ts';
import { db, register } from '../../helpers/fixtures.ts';
test('handshake errors', async () => {
  const { token, user } = await register();
  await db.query('DELETE FROM users WHERE id=$1', [user.id]);
  for (const [input, message] of [
    [undefined, 'Access token is required.'],
    ['bad', 'Socket authentication failed.'],
    [token, 'User not found.'],
  ])
    expect((await waitFor<Error>(client(input), 'connect_error')).message).toBe(message);
});
