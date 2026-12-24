import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';

test('topic usage then name, active public visibility, limit and case-insensitive canonical name', async () => {
  const host = await register();
  await db.query("UPDATE study_rooms SET visibility='private'");
  await db.query("INSERT INTO topics(slug,name) VALUES ('canonical025','Canonical Topic 025')");
  const room = await createRoom(host, 'CANONICAL TOPIC 025');
  expect(room.topic).toBe('Canonical Topic 025');
  await createRoom(host, room.topic);
  await createRoom(host, 'Zeta025');
  await createRoom(host, 'Alpha025');
  await createRoom(host, '000Private025', { visibility: 'private' });
  await db.query("INSERT INTO topics(slug,name,is_active) SELECT 'list025-'||i,'000Topic'||i,i<>0 FROM generate_series(0,110) i");
  const { topics } = (await api.get('/api/topics').set(host.auth).expect(200)).body;
  expect(topics).toHaveLength(100);
  expect(topics[0]).toEqual({ id: expect.any(String), slug: 'canonical025', name: room.topic, category: null, levelHint: null });
  const names = topics.map((t: { name: string }) => t.name);
  expect(names.slice(1, 3)).toEqual(['Alpha025', 'Zeta025']);
  expect(names).not.toContain('000Private025');
  expect(names).not.toContain('000Topic0');
});
