import type { HandlerDeps } from '../types.ts';
export function registerPomodoro({ io, socket, store, pomodoro }: HandlerDeps) {
  socket.on('pomodoro:start', (data) =>
    pomodoro.start(store, socket.data.user.id, data, (event, payload) =>
      io.to(data.roomId).emit(event, payload),
    ),
  );
  socket.on('pomodoro:pause', (data) =>
    pomodoro.pause(store, socket.data.user.id, data, (event, payload) =>
      io.to(data.roomId).emit(event, payload),
    ),
  );
  socket.on('pomodoro:resume', (data) =>
    pomodoro.resume(store, socket.data.user.id, data, (event, payload) =>
      io.to(data.roomId).emit(event, payload),
    ),
  );
  socket.on('pomodoro:cancel', (data) =>
    pomodoro.cancel(store, socket.data.user.id, data, (event, payload) =>
      io.to(data.roomId).emit(event, payload),
    ),
  );
}
