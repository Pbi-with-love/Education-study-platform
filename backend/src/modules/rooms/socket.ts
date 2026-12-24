import type { Pipeline } from '../../platform/pipeline.ts';
import type { Access } from './policy.ts';
import type { RoomService } from './service.ts';

export function registerClose(pipe: Pipeline<Access>, closeRoom: RoomService['closeRoom']) {
  pipe.on('room:close', 'host', async (_, { roomId, user }) => {
    await closeRoom(user.id, roomId);
  });
}
