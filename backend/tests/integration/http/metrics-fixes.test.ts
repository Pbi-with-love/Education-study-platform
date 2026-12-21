import { expect, test } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';

test.each([0, 2])('metrics matches profile for %i sent messages', async (count) => {
  const account = await register();
  const room = await createRoom(account);
  for (let i = 0; i < count; i++) {
    await db.query(
      `INSERT INTO room_messages(room_id,session_id,sender_user_id,message_type,body)
       VALUES($1,$2,$3,'text','hi')`, [room.id, room.activeSessionId, account.user.id],
    );
  }
  const profile = await api.get('/api/users/profile').set(account.auth).expect(200);
  const metrics = await api.get('/api/users/metrics').set(account.auth).expect(200);
  expect(profile.body.stats.messagesSent).toBe(count);
  expect(metrics.body.messagesSent).toBe(profile.body.stats.messagesSent);
});

test.each(['daily', 'fallback'])('%s returns calendar dates without a time', async (source) => {
  const account = await register();
  if (source === 'daily') {
    await db.query("INSERT INTO user_daily_metrics(user_id,metric_date) VALUES($1,'2025-02-01')", [account.user.id]);
  } else {
    await createRoom(account);
    await db.query("UPDATE session_participants SET joined_at='2025-02-01 12:00Z' WHERE user_id=$1", [account.user.id]);
  }
  const metrics = await api.get('/api/users/metrics').set(account.auth).expect(200);
  expect(metrics.body.weeklyMinutes[0].date).toBe('2025-02-01');
});
