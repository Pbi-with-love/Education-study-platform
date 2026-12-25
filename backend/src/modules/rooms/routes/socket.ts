import type { Pipeline } from '../../../platform/pipeline.ts';
import type { ClientToServerEvents } from '@nexus/contracts';
import type { RoomSocket } from '../../../platform/socket.ts';
import { AppError } from '../../../platform/appError.ts';
import { canSend, type Access } from '../policies/policy.ts';
import type { RoomService } from '../services/service.ts';

export function roleGuard(service: RoomService) {
  return (socket: RoomSocket) => async (level: Access, event: keyof ClientToServerEvents) => {
    const { roomId, user, isLurker } = socket.data;
    const isHost = level === 'host' && !!roomId && (await service.isHost(roomId, user.id));
    const code = canSend(level, { isHost, isLurker: !!isLurker });
    if (!code) return;
    if (event === 'room:close' && roomId && code === 'NOT_HOST') {
      const error = new AppError(code, 'Only the room creator can close this room.');
      socket.emit('room:close:error', { roomId, message: error.message });
      throw error;
    }
    throw new AppError(code);
  };
}

export function registerClose(pipe: Pipeline<Access>, closeRoom: RoomService['closeRoom']) {
  pipe.on('room:close', 'host', async (_, { roomId, user }) => {
    await closeRoom(user.id, roomId);
  });
}
