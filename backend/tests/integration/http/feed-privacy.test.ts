import { test, expect } from 'vitest';
import { api, db, createAndVacate, register, message } from '../../helpers/fixtures.ts';

test('feed filters visibility and status before ranking ten messages', async ({ onTestFinished }) => {
  await db.query("UPDATE study_rooms SET visibility='private'");
  const user = await register();
  const visible = await createAndVacate(user);
  const id = await message(visible.id, visible.activeSessionId);
  // The feed needs a reaction; as the oldest of equals it still ranks below the hidden ones.
  await db.query("INSERT INTO message_reactions(message_id,user_id,reaction_code) VALUES($1,$2,'🔥')", [
    id, user.user.id,
  ]);
  const hidden = await createAndVacate(user);
  onTestFinished(async () => {
    await db.query('DELETE FROM room_messages WHERE room_id=ANY($1)', [[hidden.id, visible.id]]);
  });
  for (let i = 0; i < 11; i++) {
    const mid = await message(hidden.id, hidden.activeSessionId);
    await db.query(
      "INSERT INTO message_reactions(message_id,user_id,reaction_code) VALUES($1,$2,'🔥')",
      [mid, user.user.id],
    );
  }
  for (const [visibility, status] of [
    ['private', 'active'],
    ['unlisted', 'active'],
    ['public', 'paused'],
  ]) {
    await db.query('UPDATE study_rooms SET visibility=$1,status=$2 WHERE id=$3', [
      visibility,
      status,
      hidden.id,
    ]);
    const res = await api.get('/api/rooms/knowledge-feed').set(user.auth).expect(200);
    expect(res.body.feed).toEqual([expect.objectContaining({ id })]);
    await db.query("UPDATE study_rooms SET status='archived' WHERE id=$1", [visible.id]);
  }
});
