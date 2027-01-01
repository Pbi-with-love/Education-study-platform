import { CommandFailure, describeError, type Logger } from './logger.ts';
import { clientEventSchemas, hallSyncSchema, type AckResult, type ClientToServerEvents } from '@nexus/contracts';
import type { RoomSocket, Data } from './socket.ts';
import { AppError } from './appError.ts';
import { slidingWindow } from './limiter.ts';
export { AppError };

const eventSchemas = { ...clientEventSchemas, 'hall:sync': hallSyncSchema };
type Event = keyof typeof eventSchemas;
type Payload<K extends Event> = Parameters<ClientToServerEvents[K]>[0];
type Context<K extends Event> = K extends 'room:join' | 'hall:sync'
  ? Data
  : Data & { roomId: string; sessionId: string };
type Ack = (result: AckResult) => void;
type Work = () => unknown;

function refusal(error: AppError): AckResult {
  return { ok: false, code: error.code, message: error.message, ...(error.until !== undefined && { until: error.until }) };
}

export function createPipeline<Access>(
  socket: RoomSocket,
  checkRole: (level: Access, event: Event) => Promise<void>,
  logger?: Logger,
) {
  let queue = Promise.resolve();
  const allow = slidingWindow(500, 10_000);
  const logCap = slidingWindow(1, 10_000);
  function trace(event: string, privateEvent = false) {
    const start = performance.now(), eventId = crypto.randomUUID();
    const joined = socket.data.roomId;
    return (result: AckResult, error?: unknown) => {
      const fields = { event, eventId, roomId: socket.data.roomId ?? joined ?? null, ms: performance.now() - start,
        ...(!privateEvent && { userId: socket.data.user.id, socketId: socket.id }),
        ...(result.ok ? { ok: true } : { code: result.code }) };
      if (error instanceof CommandFailure)
        logger?.error({ ...fields, err: describeError(error.cause) }, error.message);
      else if (error !== undefined) logger?.error({ ...fields, err: describeError(error) }, '[socket ' + event + ']');
      else logger?.info(fields);
    };
  }
  trace('connect')({ ok: true });
  function enqueue(event: string, work: Work, ack?: Ack, log = trace(event)) {
    queue = queue.then(async () => {
      if (socket.data.revoked && event !== 'disconnect') return;
      let result: AckResult;
      try {
        const data = await work();
        result = data === undefined ? { ok: true } : { ok: true, data };
      } catch (error) {
        const expected = error instanceof AppError;
        result = refusal(expected ? error : new AppError('INTERNAL'));
        log(result, expected ? undefined : error);
        ack?.(result);
        return;
      }
      log(result);
      ack?.(result);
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
      const privateEvent = event.startsWith('media:') || event.startsWith('question:') ||
        (event === 'chat:send' && typeof raw === 'object' && raw !== null && 'questionId' in raw);
      if (!allow(socket.id)) {
        const limited = refusal(new AppError('RATE_LIMITED'));
        if (logCap(socket.id)) trace(event, privateEvent)(limited);
        ack?.(limited);
        return;
      }
      enqueue(
        event,
        async () => {
          const parsed = eventSchemas[event].safeParse(raw);
          if (!parsed.success) throw new AppError('INVALID_INPUT');
          const context = { ...socket.data };
          const roomEvent = event !== 'hall:sync' && event !== 'room:join';
          if (roomEvent && event !== 'media:leave' && (!('roomId' in parsed.data) || parsed.data.roomId !== context.roomId))
            throw new AppError('NOT_IN_ROOM');
          await checkRole(level, event);
          if (socket.data.revoked) return;
          // Closing a room can evict a socket during an asynchronous host lookup.
          if (roomEvent && context.roomId !== socket.data.roomId)
            throw new AppError('NOT_IN_ROOM');
          if (limit && !limit(context.user.id)) throw new AppError('RATE_LIMITED');
          return handler(parsed.data as Payload<K>, context as Context<K>);
        },
        ack, trace(event, privateEvent),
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
