import { expect, test } from 'vitest';
import {
  clientEventSchemas, createRoomSchema, leaveRoomSchema, loginSchema,
  registerSchema, updateProfileSchema,
} from '../src/index.ts';

const credentials = { email: 'a', password: '12345678' };
const http = [
  ['register', registerSchema, credentials, { ...credentials, password: '1234567' }],
  ['login', loginSchema, { email: 'a', password: 'b' }, { ...credentials, email: '' }],
  ['create room', createRoomSchema, { title: 'Study' }, { title: '   ' }],
  ['leave room', leaveRoomSchema, { sessionId: 's' }, { sessionId: '' }],
  ['update profile', updateProfileSchema, { bio: '' }, { username: null }],
] as const;

for (const [name, schema, valid, invalid] of http) {
  test(name, () => {
    expect(schema.parse(valid)).toEqual(valid);
    expect(schema.safeParse(invalid).success).toBe(false);
  });
}

test('room titles are trimmed and unknown keys dropped without defaults', () => {
  expect(createRoomSchema.parse({ title: ' Study ', extra: true })).toEqual({ title: 'Study' });
});

const room = { roomId: crypto.randomUUID() };
const session = { ...room, sessionId: crypto.randomUUID() };
const message = { ...room, messageId: crypto.randomUUID() };
const signal = { ...room, targetSocketId: 't' };
const ice = { ...signal, candidate: { candidate: 'ice' } };
const offer = { ...signal, description: { type: 'offer' } };
const answer = { ...signal, description: { type: 'answer', sdp: 'sdp' } };
const events = {
  'room:join': [session, room],
  'room:leave': [{ ...room, sessionId: null }, { ...room, sessionId: 1 }],
  'room:close': [room, { roomId: '' }],
  'room:phase:set': [{ ...room, phase: 'PROBLEM' }, { ...room, phase: 'unknown' }],
  'participant:status': [{ ...room, status: 'reading' }, { ...room, status: 'unknown' }],
  'participant:media': [{ ...room, isMicOn: false, isCameraOn: true }, { ...room, isMicOn: false }],
  'participant:screen-share': [{ ...room, isScreenSharing: true }, room],
  'chat:send': [{ ...session, body: 'hi' }, { ...session, body: '   ' }],
  'reaction:send': [{ ...message, reaction: '🔥' }, { ...message, reaction: 'unknown' }],
  'reaction:remove': [{ ...message, reaction: '👍' }, message],
  'pomodoro:start': [{ ...room, durationMinutes: 0.05 }, { ...room, durationMinutes: 0 }],
  'pomodoro:pause': [room, {}],
  'pomodoro:resume': [room, {}],
  'pomodoro:cancel': [room, {}],
  'webrtc:offer': [offer, { ...signal, description: { type: 'unknown' } }],
  'webrtc:answer': [answer, signal],
  'screen-share:offer': [offer, { ...offer, targetSocketId: '' }],
  'screen-share:answer': [answer, signal],
  'webrtc:ice-candidate': [ice, { ...signal, candidate: { sdpMLineIndex: '1' } }],
  'screen-share:ice-candidate': [ice, signal],
} satisfies Record<keyof typeof clientEventSchemas, [unknown, unknown]>;

for (const event of Object.keys(events) as (keyof typeof events)[]) {
  test(event, () => {
    const [valid, invalid] = events[event];
    expect(clientEventSchemas[event].parse(valid)).toEqual(valid);
    expect(clientEventSchemas[event].safeParse(invalid).success).toBe(false);
  });
}

test('chat messages are trimmed', () => {
  expect(clientEventSchemas['chat:send'].parse({ ...session, body: ' hi ' }).body).toBe('hi');
});

test('unknown cycles fail', () => {
  expect(clientEventSchemas['pomodoro:start'].safeParse({ ...room, cycleType: 'unknown' }).success).toBe(false);
});

test('socket identifiers, media and size limits', () => {
  expect(clientEventSchemas['room:join'].safeParse({ ...session, mediaState: { isMicOn: true } }).success).toBe(true);
  expect(clientEventSchemas['room:leave'].safeParse({ roomId: 'bad' }).success).toBe(false);
  expect(clientEventSchemas['chat:send'].safeParse({ ...session, body: 'x'.repeat(4001) }).success).toBe(false);
  expect(clientEventSchemas['pomodoro:start'].safeParse({ ...room, durationMinutes: 181 }).success).toBe(false);
  expect(clientEventSchemas['webrtc:offer'].safeParse({ ...offer, targetSocketId: 'x'.repeat(65) }).success).toBe(false);
});
