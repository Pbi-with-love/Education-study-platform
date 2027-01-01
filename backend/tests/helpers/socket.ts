import { io, type Socket } from 'socket.io-client';
import { afterEach, expect } from 'vitest';
import { url } from './boot.ts';
import { api, register, createRoom } from './fixtures.ts';
const sockets: Socket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});
export function client(token?: string) {
  const socket = io(url, { auth: { token }, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  return socket;
}
export function waitFor<T = Record<string, unknown>>(socket: Socket, event: string, count = 1) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Missing ' + event)), 5500);
    function receive(data: T) {
      if (--count) return;
      clearTimeout(timer);
      socket.off(event, receive);
      resolve(data);
    }
    socket.on(event, receive);
  });
}
export async function connect(token: string) {
  const socket = client(token);
  await waitFor(socket, 'connect');
  return socket;
}
export async function expectNoEvent(socket: Socket, event: string) {
  const events: unknown[] = [];
  const record = (value: unknown) => events.push(value);
  socket.on(event, record);
  await new Promise((resolve) => setTimeout(resolve, 130));
  socket.off(event, record);
  expect(events, event).toEqual([]);
}
export async function setup(pair = true) {
  const account = await register();
  const room = await createRoom(account);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const host = await connect(account.token);
  const joined = waitFor(host, 'room:joined'),
    presence = waitFor(host, 'room:presence');
  host.emit('room:join', ids);
  const first = await joined;
  await presence;
  const member = await register();
  await api.post('/api/rooms/' + room.id + '/join').set(member.auth).expect(200);
  const guest = await connect(member.token);
  if (pair) {
    const ready = Promise.all([host, guest].map((s) => waitFor(s, 'room:presence')));
    guest.emit('room:join', ids);
    await ready;
  }
  function both(event: string, count = 1) {
    return Promise.all([waitFor(host, event, count), waitFor(guest, event, count)]).then(([a, b]) => {
      expect(a).toEqual(b);
      return a;
    });
  }
  return { account, member, host, guest, ids, first, both };
}
