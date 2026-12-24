import { expect, test, vi } from 'vitest';
import { createRoomService } from '../../src/modules/rooms/service.ts';
import { rows, fake } from './fakes.ts';
test('maps participant counts and user-specific room history', async () => {
  const room = {
    id: 'r',
    title: 'T',
    slug: 't',
    description: null,
    room_type: 'focus',
    difficulty_level: 'intermediate',
    visibility: 'public',
    max_capacity: 10,
    status: 'active',
    host_user_id: 'u',
    cover_image_url: null,
    created_at: new Date(),
    participant_count: '3',
  };
  const history = vi.fn(() => rows({ ...room, last_joined_at: room.created_at }));
  const service = createRoomService({
    identity: fake({ publicProfiles: async () => new Map() }),
    sessions: fake({
      busyRoomIds: async () => [],
      liveSessions: async () => new Map([['r', { sessionId: 's', participantCount: 3 }]]),
    }),
    announceClosed: vi.fn(),
    repo: fake({ publicRooms: () => rows(room), history }),
  });
  expect(await service.getRoomLobby('u')).toMatchObject({
    publicRooms: [{ participantCount: 3, hostUserId: 'u' }],
    history: [{ lastJoinedAt: room.created_at }],
  });
  expect(history).toHaveBeenCalledWith('u');
  await expect(service.createRoom('u', {})).rejects.toMatchObject({
    status: 400,
    message: 'Room title is required.',
  });
});
