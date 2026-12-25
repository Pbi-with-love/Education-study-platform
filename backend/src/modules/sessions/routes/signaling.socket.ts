import { AppError, type Pipeline } from '../../../platform/pipeline.ts';
import type { RoomSocket } from '../../../platform/socket.ts';
import type { Access } from '../../rooms/index.ts';

export function registerSignaling(socket: RoomSocket, pipe: Pipeline<Access>) {
  function peer(id: string, roomId: string) {
    const target = socket.nsp.sockets.get(id);
    if (!target || target.data.roomId !== roomId) throw new AppError('PEER_NOT_FOUND');
    return target;
  }

  // shortcut: the client keeps lurkers receive-only. The server does not inspect SDP.
  for (const prefix of ['webrtc', 'screen-share'] as const) {
    for (const action of ['offer', 'answer'] as const) {
      const event = `${prefix}:${action}` as const;
      pipe.on(event, 'viewer', ({ targetSocketId, description }, { roomId }) => {
        peer(targetSocketId, roomId).emit(event, { roomId, sourceSocketId: socket.id, description });
      });
    }
    const event = `${prefix}:ice-candidate` as const;
    pipe.on(event, 'viewer', ({ targetSocketId, candidate }, { roomId }) => {
      peer(targetSocketId, roomId).emit(event, { roomId, sourceSocketId: socket.id, candidate });
    });
  }
}
