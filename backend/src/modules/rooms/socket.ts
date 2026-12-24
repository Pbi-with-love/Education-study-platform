import { guard, type RoomSocket } from '../../platform/socket.ts';
import { HttpError } from '../../platform/httpError.ts';
import type { RoomService } from './service.ts';
export function registerClose(socket: RoomSocket, closeRoom: RoomService['closeRoom']) {
  socket.on(
    'room:close',
    guard('room:close', async ({ roomId }) => {
      if (!roomId) return;
      try {
        await closeRoom(socket.data.user.id, roomId);
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        socket.emit('room:close:error', {
          roomId,
          message: 'Only the room creator can close this room.',
        });
      }
    }),
  );
}
