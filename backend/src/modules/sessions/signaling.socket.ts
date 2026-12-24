import type { RoomSocket } from '../../platform/socket.ts';
export function registerSignaling(socket: RoomSocket) {
  socket.on('webrtc:offer', ({ targetSocketId, roomId, description }) => {
    socket.to(targetSocketId).emit('webrtc:offer', { roomId, sourceSocketId: socket.id, description });
  });

  socket.on('webrtc:answer', ({ targetSocketId, roomId, description }) => {
    socket.to(targetSocketId).emit('webrtc:answer', { roomId, sourceSocketId: socket.id, description });
  });

  socket.on('webrtc:ice-candidate', ({ targetSocketId, roomId, candidate }) => {
    socket
      .to(targetSocketId)
      .emit('webrtc:ice-candidate', { roomId, sourceSocketId: socket.id, candidate });
  });

  socket.on('screen-share:offer', ({ targetSocketId, roomId, description }) => {
    socket
      .to(targetSocketId)
      .emit('screen-share:offer', { roomId, sourceSocketId: socket.id, description });
  });

  socket.on('screen-share:answer', ({ targetSocketId, roomId, description }) => {
    socket
      .to(targetSocketId)
      .emit('screen-share:answer', { roomId, sourceSocketId: socket.id, description });
  });

  socket.on('screen-share:ice-candidate', ({ targetSocketId, roomId, candidate }) => {
    socket
      .to(targetSocketId)
      .emit('screen-share:ice-candidate', { roomId, sourceSocketId: socket.id, candidate });
  });
}
