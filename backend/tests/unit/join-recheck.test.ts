import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { createPipeline, AppError } from '../../src/platform/pipeline.ts';
import type { RoomSocket, RoomServer } from '../../src/platform/socket.ts';
import { createSocketHandlers } from '../../src/modules/sessions/routes/socket.ts';
import { fake } from './fakes.ts';

test.each(['NOT_A_MEMBER', 'BANNED', 'ROOM_CLOSED', 'NOT_IN_ROOM'] as const)(
  'room:join rechecks before presence and undoes registration on %s', async (code) => {
    const ids = { roomId: crypto.randomUUID(), sessionId: crypto.randomUUID() };
    const emit = vi.fn();
    const to = () => ({ emit });
    const socket = Object.assign(new EventEmitter(), {
      data: { user: { id: 'u' }, roomId: null as string | null },
      connected: true, join: vi.fn(), leave: vi.fn(), to,
    });
    socket.on('room:joined', emit);
    const serverSocket = socket as unknown as RoomSocket;
    const sessions = {
      socketRoom: async () => ids,
      recheckSocketMember: vi.fn(async () => {
        expect(socket.join).toHaveBeenCalledWith(ids.roomId);
        expect(socket.data.roomId).toBe(ids.roomId);
        if (code !== 'NOT_IN_ROOM') throw new AppError(code);
        socket.leave(ids.roomId);
        socket.data.roomId = null;
      }),
    };
    const handlers = createSocketHandlers({ to, sockets: {} } as unknown as RoomServer, sessions, fake({}));
    handlers.registerSocket(serverSocket, createPipeline(serverSocket, async () => {}));
    const ack = await new Promise((resolve) => socket.emit('room:join', ids, resolve));
    expect(ack).toMatchObject({ ok: false, code });
    expect(socket.data.roomId).toBeNull();
    expect(socket.leave).toHaveBeenCalledWith(ids.roomId);
    expect(emit).not.toHaveBeenCalled();
  },
);
