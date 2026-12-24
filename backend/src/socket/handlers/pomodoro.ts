import { guard } from '../../platform/socket.ts';
import type { HandlerDeps } from '../types.ts';
export function registerPomodoro({ io, socket, store, pomodoro }: HandlerDeps) {
  for (const action of ['start', 'pause', 'resume', 'cancel'] as const) {
    const event = `pomodoro:${action}` as const;
    socket.on(event, guard(event, (data) =>
      pomodoro[action](store, socket.data.user.id, data, (name, payload) =>
        io.to(data.roomId).emit(name, payload),
      ),
    ));
  }
}
