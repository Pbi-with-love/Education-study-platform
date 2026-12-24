import { registerRoom } from './handlers/room.ts';
import { registerPresence } from './handlers/presence.ts';
import { registerChat } from './handlers/chat.ts';
import { registerReactions } from './handlers/reactions.ts';
import { registerPomodoro } from './handlers/pomodoro.ts';
import { registerSignaling } from './handlers/signaling.ts';
import type {HandlerDeps,RoomServer} from './types.ts'
import {createRoomStore} from './roomStore.ts'
export function registerHandlers(io:RoomServer,realtime:HandlerDeps['realtime'],pomodoro:HandlerDeps['pomodoro']){
const store=createRoomStore()
  function onClosed(roomId: string, closedByUserId: string) {
    io.to(roomId).emit('room:closed', {
      roomId,
      closedByUserId,
      message: 'The room host has closed this room.',
    });
    for (const id of io.sockets.adapter.rooms.get(roomId) ?? []) {
      const member = io.sockets.sockets.get(id);
      if (!member) continue;
      member.leave(roomId);
      if (member.data.roomId === roomId) {
        member.data.roomId = null;
        member.data.sessionId = null;
      }
    }
    store.cleanupRoom(roomId);
  }

  io.on('connection', (socket) => {
    const deps = { socket, io, realtime, pomodoro, store };
    registerRoom(deps, onClosed);
    registerPresence(deps);
    registerChat(deps);
    registerReactions(deps);
    registerPomodoro(deps);
    registerSignaling(deps);
  });
  return { io, onClosed };
}
