import { drain } from '../../helpers/events.ts';
import { runJob } from '../../helpers/boot.ts';
import { test, expect } from 'vitest';
import { api, register, createRoom, str, iso, db, error } from '../../helpers/fixtures.ts';
test('profile, updates, skill progress, activity, last session and achievements', async () => {
  await drain();
  const host = await register();
  const { user, auth } = await register();
  const get = async (route: string) =>
    (
      await api
        .get('/api/users/' + route)
        .set(auth)
        .expect(200)
    ).body;
  const put = (data: object) => api.put('/api/users/profile').set(auth).send(data);
  expect(await get('last-session')).toEqual({ ok: true, room: null });
  const profile = { ...user };
  delete profile.role;
  expect(await get('profile')).toEqual({
    ok: true,
    user: { ...profile, bio: null, reputationScore: '0.00' },
    stats: { roomsJoined: 0, messagesSent: 0, achievementCount: 0 },
    achievements: [],
  });
  await put({ username: host.user.username }).expect(409, error('Username is already taken.'));
  const updated = {
    userId: user.id,
    username: 'student',
    displayName: 'Bob',
    bio: 'bio',
    headline: 'hello',
    avatarUrl: user.avatarUrl,
    level: 1,
    reputationScore: '0.00',
  };
  await put(updated).expect(200, { ok: true, user: updated });
  await put({ bio: '' }).expect(200, { ok: true, user: updated });
  const room = await createRoom(host, 'Recursion');
  const join = await api
    .post('/api/rooms/' + room.id + '/join')
    .set(auth)
    .expect(200);
  expect(await get('last-session')).toEqual({
    ok: true,
    room: {
      id: room.id,
      title: room.title,
      slug: room.slug,
      description: null,
      roomType: 'focus',
      status: 'active',
      lastJoinedAt: iso,
      hostName: 'Ada',
      topic: 'Recursion',
      activeSessionId: room.activeSessionId,
      state: 'open', participantCount: 0, join: { allowed: true, code: null },
    },
  });
  expect(join.body.unlockedAchievement).toBeNull();
  await runJob('events');
  const achievement = { code: 'first_room', name: 'First Step', description: 'Joined your first study room',
    rarity: 'common', earned_at: iso };
  expect((await get('profile')).achievements).toEqual([achievement]);
  expect(await get('achievements')).toEqual({
    ok: true,
    achievements: [{ ...achievement, icon_name: null }],
    open: expect.arrayContaining([expect.objectContaining({ code: 'five_rooms' })]),
  });
  expect(await get('skill-tree')).toEqual({
    ok: true,
    skills: [
      {
        name: 'Recursion',
        slug: 'recursion',
        category: 'programming',
        proficiencyScore: 0,
        confidenceScore: 0,
        sessionsJoined: 1,
        totalMinutes: 0,
      },
    ],
  });
  await db.query(
    "INSERT INTO activity_feed(user_id,actor_user_id,activity_type,entity_type,summary) VALUES($1,$1,'join','room','Joined')",
    [user.id],
  );
  expect(await get('feed')).toEqual({
    ok: true,
    feed: [
      {
        id: str,
        activity_type: 'join',
        entity_type: 'room',
        entity_id: null,
        summary: 'Joined',
        metadata: {},
        created_at: iso,
        actor_name: 'Bob',
        actor_avatar: user.avatarUrl,
      },
      expect.objectContaining({ activity_type: 'achievement_earned', summary: 'Earned "First Step"',
        metadata: { code: 'first_room', rarity: 'common' } }),
    ],
  });
  await db.query('DELETE FROM user_profiles WHERE user_id=$1', [user.id]);
  await put({}).expect(404, error('User not found.', 'USER_NOT_FOUND'));
});
