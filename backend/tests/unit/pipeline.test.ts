import pino from 'pino';
const lines: string[] = [];
const logger = pino({ base: null }, { write(line: string) { lines.push(line); } });
function errors() {
  const offset = lines.length;
  return () => lines.slice(offset).map(line => JSON.parse(line)).filter(line => line.level >= 50);
}
import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { createPipeline, AppError } from '../../src/platform/pipeline.ts';
import type { RoomSocket } from '../../src/platform/socket.ts';

const roomId = crypto.randomUUID();
function fixture(check = vi.fn(async () => {})) {
  const socket = Object.assign(new EventEmitter(), {
    data: { roomId, sessionId: crypto.randomUUID(), user: { id: 'u' } },
  });
  const pipe = createPipeline(socket as unknown as RoomSocket, check, logger);
  const send = (payload: unknown = { roomId }) =>
    new Promise((resolve) => socket.emit('room:leave', payload, resolve));
  return { socket, pipe, send };
}

test('serialize even failures and disconnect, other sockets are independent', async () => {
  const log = errors();
  try {
    const { pipe, socket, send } = fixture();
    const steps: string[] = [];
    let release!: () => void;
    const wait = new Promise<void>((r) => {
      release = r;
    });
    const failure = Error('secret');
    pipe.on('room:leave', 'viewer', async () => {
      steps.push('start');
      if (steps.length === 1) {
        await wait;
        throw failure;
      }
      if (steps.length === 2) throw new AppError('READ_ONLY');
      steps.push('done');
    });
    const disconnected = new Promise<void>((resolve) =>
      pipe.disconnect(() => {
        steps.push('disconnect');
        resolve();
      }),
    );
    const first = send(),
      second = send(),
      third = send();
    socket.emit('disconnect');
    const other = fixture();
    other.pipe.on('room:leave', 'viewer', () => {});
    expect(await other.send()).toEqual({ ok: true });
    expect(steps).toEqual(['start']);
    release();
    expect(await first).toEqual({ ok: false, code: 'INTERNAL', message: 'Something went wrong.' });
    expect(await second).toMatchObject({ ok: false, code: 'READ_ONLY' });
    expect(await third).toEqual({ ok: true });
    await disconnected;
    expect(steps).toEqual(['start', 'start', 'start', 'done', 'disconnect']);
    expect(log()).toMatchObject([{ msg: '[socket room:leave]', err: { name: failure.name, stack: expect.stringContaining('pipeline.test') } }]);
  } finally {
    lines.length = 0;
  }
});

test('parse and membership precede role, extra limit and handler', async () => {
  const steps: string[] = [];
  const { pipe, send } = fixture(
    vi.fn(async () => {
      steps.push('role');
    }),
  );
  pipe.on(
    'room:leave',
    'viewer',
    () => {
      steps.push('handler');
    },
    () => {
      steps.push('limit');
      return true;
    },
  );
  expect(await send(null)).toMatchObject({ code: 'INVALID_INPUT' });
  expect(await send({ roomId: crypto.randomUUID() })).toMatchObject({ code: 'NOT_IN_ROOM' });
  expect(steps).toEqual([]);
  expect(await send()).toEqual({ ok: true });
  expect(steps).toEqual(['role', 'limit', 'handler']);
});

test('501st arrival is refused before parsing or waiting on the queue', async () => {
  const { pipe, send } = fixture();
  let release!: () => void;
  const block = new Promise<void>((r) => {
    release = r;
  });
  pipe.on('room:leave', 'viewer', () => block);
  const accepted = Array.from({ length: 500 }, () => send());
  expect(await send(null)).toMatchObject({ code: 'RATE_LIMITED' });
  release();
  for (const result of await Promise.all(accepted)) expect(result).toEqual({ ok: true });
});
