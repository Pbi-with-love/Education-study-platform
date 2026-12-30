import { beforeEach, expect, vi } from 'vitest';
import type { MediaParticipant, MediaSource, MediaTarget } from '../../../src/modules/media/index.ts';
import { runJob } from '../boot.ts';
import { api, createRoom, register } from '../fixtures.ts';
import { connect } from '../socket.ts';

const { rooms, issued, allowed, provider } = vi.hoisted(() => {
  const rooms = new Map<string, Map<string, MediaParticipant>>();
  const issued = new Map<string, MediaTarget>();
  const allowed = new Map<string, readonly MediaSource[]>();
  return { rooms, issued, allowed, provider: {
    createRoom: vi.fn(async (room: string) => { rooms.set(room, new Map()); }),
    issueJoinCredential: vi.fn(async (target: MediaTarget) => {
      const token = crypto.randomUUID();
      issued.set(token, target);
      return { url: 'ws://127.0.0.1:7880', token, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    }),
    setPermissions: vi.fn(async (target: MediaTarget, { sources }: { sources: readonly MediaSource[] }) => {
      allowed.set(target.identity, sources);
      const participant = rooms.get(target.room)?.get(target.identity);
      if (participant) participant.tracks = participant.tracks.filter(track => track.source && sources.includes(track.source));
    }),
    listParticipants: vi.fn(async (room: string) => structuredClone([...(rooms.get(room)?.values() ?? [])])),
    removeParticipant: vi.fn(async (room: string, identity: string) => { rooms.get(room)?.delete(identity); }),
    deleteRoom: vi.fn(async (room: string) => { rooms.delete(room); }),
    roomExists: vi.fn(async (room: string) => rooms.has(room)),
  } };
});

vi.mock('../../../src/main/start.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../src/main/start.ts')>();
  return { startServer: (...args: Parameters<typeof original.startServer>) =>
    Reflect.apply(original.startServer, undefined, [...args.slice(0, 3), provider]) };
});

beforeEach(() => {
  vi.clearAllMocks();
  rooms.clear();
  issued.clear();
  allowed.clear();
});

type Tab = Awaited<ReturnType<typeof connect>>;
type Credential = { token: string };
type Call = Credential & { screen?: Credential; grantId: string; mediaEpoch: number };
export const request = () => ({ requestId: crypto.randomUUID() });
export const send = (tab: Tab, event: string, body: object) => tab.timeout(2200).emitWithAck(event, body);
export const tick = () => runJob('media');
export { provider, allowed, rooms };

export function target(credential: Credential) {
  return issued.get(credential.token)!;
}

export function instance(credential: Credential) {
  const value = target(credential);
  return rooms.get(value.room)?.get(value.identity);
}

export function providerJoin(credential: Credential) {
  const value = target(credential);
  const participant = { identity: value.identity, sid: crypto.randomUUID(), tracks: [] };
  rooms.get(value.room)!.set(value.identity, participant);
}

export async function publish(credential: Credential, source: MediaSource) {
  expect(allowed.get(target(credential).identity)).toContain(source);
  instance(credential)!.tracks.push({ sid: crypto.randomUUID(), source });
  await tick();
}

export async function fixture(seatCount = 2, addWatch = false) {
  const users = await Promise.all(Array.from({ length: seatCount + Number(addWatch) }, () => register()));
  const { id: roomId, activeSessionId: sessionId } = await createRoom(users[0]);
  const path = '/api/rooms/' + roomId;
  for (const user of users.slice(1, seatCount)) await api.post(path + '/join').set(user.auth).expect(200);
  const tabs = await Promise.all(users.map(user => connect(user.token)));
  const join = (tab: Tab, lurk = false, extra = {}) => send(tab, 'room:join', { roomId, lurk, ...extra });
  for (const [index, tab] of tabs.entries()) expect(await join(tab, index >= seatCount)).toMatchObject({ ok: true });
  expect(await send(tabs[0], 'room:phase:set', { roomId, phase: 'DISCUSSION' })).toEqual({ ok: true });
  const calls: Call[] = [];
  for (const tab of tabs) {
    const ack = await send(tab, 'media:join', { roomId, ...request() });
    expect(ack, JSON.stringify(ack)).toMatchObject({ ok: true });
    const call: Call = ack.data;
    providerJoin(call);
    if (call.screen) providerJoin(call.screen);
    calls.push(call);
  }
  await tick();
  const command = (index: number) => ({
    roomId, grantId: calls[index].grantId, mediaEpoch: calls[index].mediaEpoch,
  });
  const source = (index: number, name: MediaSource, enabled = true, id = request()) =>
    send(tabs[index], 'media:source', { ...command(index), ...id, source: name, enabled });
  const chat = (index: number) => send(tabs[index], 'chat:send', { roomId, sessionId, body: 'Still studying' });
  return { roomId, sessionId, users, tabs, calls, join, command, source, chat };
}
