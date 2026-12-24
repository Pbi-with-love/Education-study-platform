import { clientEventSchemas, type AckResult, type RoomSnapshot, type ClientToServerEvents } from '@nexus/contracts';
import type { RoomSocket, Data } from './socket.ts';
import { AppError } from './appError.ts';
import { slidingWindow } from './limiter.ts';
export { AppError };

type Event = keyof ClientToServerEvents;
type Payload<K extends Event> = Parameters<ClientToServerEvents[K]>[0];
type Context<K extends Event> = K extends 'room:join'
  ? Data
  : Data & { roomId: string; sessionId: string };
type Ack = (result: AckResult) => void;
type Work = () => void | Promise<void | RoomSnapshot>;

function refusal(error: AppError): AckResult {
  return { ok: false, code: error.code, message: error.message };
}

export function createPipeline<Access>(
  socket: RoomSocket,
  checkRole: (level: Access, event: Event) => Promise<void>,
) {
  let queue = Promise.resolve();
  const allow = slidingWindow(500, 10_000);
  function enqueue(event: string, work: Work, ack?: Ack) {
    queue = queue.then(async () => {
      try {
        const data = await work();
        ack?.(data === undefined ? { ok: true } : { ok: true, data });
      } catch (error) {
        if (error instanceof AppError) ack?.(refusal(error));
        else {
          console.error(`[socket ${event}]`, error);
          ack?.(refusal(new AppError('INTERNAL')));
        }
      }
    });
  }

  function on<K extends Event>(
    event: K,
    level: Access,
    handler: (payload: Payload<K>, context: Context<K>) => ReturnType<Work>,
    limit?: (userId: string) => boolean,
  ) {
    function receive(raw: unknown, callback?: Ack) {
      const ack =
        typeof raw === 'function' ? (raw as Ack) : typeof callback === 'function' ? callback : undefined;
      if (!allow(socket.id)) {
        ack?.(refusal(new AppError('RATE_LIMITED')));
        return;
      }
      enqueue(
        event,
        async () => {
          const parsed = clientEventSchemas[event].safeParse(raw);
          if (!parsed.success) throw new AppError('INVALID_INPUT');
          const context = { ...socket.data };
          if (event !== 'room:join' && parsed.data.roomId !== context.roomId)
            throw new AppError('NOT_IN_ROOM');
          await checkRole(level, event);
          // Closing a room can evict a socket during an asynchronous host lookup.
          if (event !== 'room:join' && context.roomId !== socket.data.roomId)
            throw new AppError('NOT_IN_ROOM');
          if (limit && !limit(context.user.id)) throw new AppError('RATE_LIMITED');
          return handler(parsed.data as Payload<K>, context as Context<K>);
        },
        ack,
      );
    }
    socket.on(event as Event, receive);
  }
  function disconnect(handler: Work) {
    socket.on('disconnect', () => enqueue('disconnect', handler));
  }
  return { on, disconnect, drain: () => queue };
}
export type Pipeline<Access> = ReturnType<typeof createPipeline<Access>>;
