import { expect, test } from 'vitest';
import {
  boardPublishSchema, boardAnswerSchema, boardAcceptSchema,
  sharingSchema, buddySwitchSchema, rankingSwitchSchema,
  adminReportsQuerySchema, adminUsersQuerySchema, adminActionsQuerySchema, adminRoomsQuerySchema,
  adminSuspensionSchema, adminHandleSchema, adminContentSchema, adminRoleSchema, adminReasonSchema,
  clientEventSchemas, deleteAccountSchema, createRoomSchema, leaveRoomSchema, loginSchema,
  registerSchema, updateProfileSchema, joinRoomSchema, memberCommandSchema,
  onboardingSchema, reportSchema, refreshSchema, messagesQuerySchema, roomsQuerySchema, previewQuerySchema,
  notificationsQuerySchema, readNotificationsSchema, notificationSettingsSchema,
  groupMessageSchema, createGroupSchema, updateGroupSchema, weeklyGoalSchema, challengeCodeSchema, groupRoleSchema, groupOwnerSchema, groupInviteSchema, groupMemberParamsSchema,
  createShareSchema, shareSchema, deskSchema,
  pinNoteSchema, updateNoteSchema, noteConsentSchema,
  createPostSchema, updatePostSchema, postsQuerySchema,
} from '../src/index.ts';

const credentials = { email: 'a', password: '12345678' };
const ticks = { showName: false, badges: ['first_room'], studyMinutes: false, focusMinutes: false, streakDays: false };
const share = { name: null, badges: [{ name: 'a', description: 'b', rarity: 'common' }],
  studyMinutes: 1, focusMinutes: null, streakDays: null, asOf: '2026-12-25' };
const publish = { questionId: crypto.randomUUID(), topicId: crypto.randomUUID(), body: 'why' };
const http = [
  ['desk slots', deskSchema, { slots: ['plant', null, null, null, null, null] }, { slots: [null] }],
  ['desk switches', deskSchema, { isVisible: true, surprisesOn: false }, { isVisible: 1 }],
  ['desk strict', deskSchema, { isVisible: false }, { isVisible: false, extra: true }],
  ['desk not empty', deskSchema, { surprisesOn: true }, {}],
  ['publish', boardPublishSchema, publish, { ...publish, isAnonymous: false }],
  ['publish length', boardPublishSchema, { ...publish, body: 'x'.repeat(1000) }, { ...publish, body: 'x'.repeat(1001) }],
  ['board answer', boardAnswerSchema, { body: 'x'.repeat(4000) }, { body: 'x'.repeat(4001) }],
  ['board accept', boardAcceptSchema, { answerId: crypto.randomUUID() }, { answerId: 'x' }],
  ['board question report', reportSchema, { boardQuestionId: crypto.randomUUID(), reason: 'x' }, { reason: 'x' }],
  ['board answer report', reportSchema, { boardAnswerId: crypto.randomUUID(), reason: 'x' },
    { boardAnswerId: crypto.randomUUID(), boardQuestionId: crypto.randomUUID(), reason: 'x' }],
  ['post', createPostSchema, { title: 'x'.repeat(120), body: 'b', noteIds: [crypto.randomUUID()] },
    { title: 'x'.repeat(121), body: 'b', noteIds: [crypto.randomUUID()] }],
  ['post change', updatePostSchema, { body: 'x'.repeat(10000) }, {}],
  ['post list', postsQuerySchema, { mine: 'true' }, { mine: 'no' }],
  ['post report', reportSchema, { postId: crypto.randomUUID(), reason: 'x' },
    { postId: crypto.randomUUID(), boardAnswerId: crypto.randomUUID(), reason: 'x' }],
  ['post consent', noteConsentSchema, { agree: true, postVersion: 2 }, { agree: true, postVersion: '2' }],
  ['ranking switch', rankingSwitchSchema, { on: true }, { on: 1 }],
  ['ranking strict', rankingSwitchSchema, { on: false }, { on: true, extra: true }],
  ['ranking required', rankingSwitchSchema, { on: false }, {}],
  ['buddy switch', buddySwitchSchema, { on: true }, { on: 1 }],
  ['buddy strict', buddySwitchSchema, { on: false }, { on: true, extra: true }],
  ['buddy required', buddySwitchSchema, { on: false }, {}],
  ['sharing', sharingSchema, { goals: true }, {}],
  ['sharing strict', sharingSchema, { notes: false }, { notes: true, extra: true }],
  ['notifications before', notificationsQuerySchema, { before: crypto.randomUUID() }, { before: 'x' }],
  ['read notifications', readNotificationsSchema, { ids: [crypto.randomUUID()] }, { ids: [] }],
  ['read all notifications', readNotificationsSchema, { all: true }, { all: false }],
  ['notification settings', notificationSettingsSchema, { mention: false }, { email: false }],
  ['pin note', pinNoteSchema, { messageId: crypto.randomUUID(), share: 'group' }, { messageId: crypto.randomUUID(), share: 'public' }],
  ['share note', updateNoteSchema, { share: 'private' }, { share: 'private', public: true }],
  ['publish note', updateNoteSchema, { public: false }, {}],
  ['note consent', noteConsentSchema, { agree: false }, { agree: 'no' }],
  ['note report', reportSchema, { noteId: crypto.randomUUID(), reason: 'x' },
    { noteId: crypto.randomUUID(), roomId: crypto.randomUUID(), reason: 'x' }],
  ['group chat', groupMessageSchema, { body:'hi', clientMessageId:crypto.randomUUID(), mentionIds:[crypto.randomUUID()] }, { body:'hi' }],
  ['group report', reportSchema, { groupId:crypto.randomUUID(),targetType:'user',targetId:crypto.randomUUID(),reason:'x' },
    { groupId:crypto.randomUUID(),targetType:'question',targetId:crypto.randomUUID(),reason:'x' }],
  ['create group', createGroupSchema, { name: 'a', icon: 'book', color: 'blue' }, { name: ' ', icon: 'book', color: 'blue' }],
  ['edit group', updateGroupSchema, {}, { icon: 'skull' }],
  ['group role', groupRoleSchema, { role: 'moderator' }, { role: 'owner' }],
  ['group owner', groupOwnerSchema, { userId: crypto.randomUUID() }, { userId: 'x' }],
  ['group invitation', groupInviteSchema, { username: 'a' }, { username: 'x'.repeat(51) }],
  ['group member path', groupMemberParamsSchema, { groupId: crypto.randomUUID(), userId: crypto.randomUUID() }, { groupId: 'x' }],
  ['admin reports', adminReportsQuerySchema, { status: 'dismissed' }, { status: 'closed' }],
  ['admin users', adminUsersQuerySchema, { role: 'admin' }, { role: 'admin', q: 'a' }],
  ['admin actions', adminActionsQuerySchema, {}, { before: 'bad' }],
  ['admin rooms', adminRoomsQuerySchema, { status: 'closed', page: 100 }, { page: 101 }],
  ['admin handle', adminHandleSchema, { status: 'resolved', note: 'a' }, { status: 'open', note: 'a' }],
  ['admin content', adminContentSchema, { hidden: true, reason: 'b' }, { hidden: true, reason: ' ' }],
  ['admin role', adminRoleSchema, { role: 'user', reason: 'c' }, { role: 'host', reason: 'c' }],
  ['suspended users', adminUsersQuerySchema, { suspended: 'true' }, { suspended: 'false' }],
  ['suspend', adminSuspensionSchema, { until: '2099-01-01T00:00:00Z', reason: 'a', reportId: crypto.randomUUID() }, { until: 'bad', reason: 'x' }],
  ['indefinite', adminSuspensionSchema, { until: null, reason: 'a' }, { reason: 'a' }],
  ['lift and enter', adminReasonSchema, { reason: 'x' }, { reason: 'x', until: null }],
  ['admin close', adminReasonSchema, { reason: 'd'.repeat(500) }, { reason: 'd'.repeat(501) }],
  ['create share', createShareSchema, ticks, { ...ticks, badges: [] }],
  ['share', shareSchema, share, { ...share, userId: 'x' }],
  ['weekly goal', weeklyGoalSchema, { minutes: 30 }, { minutes: 29 }],
  ['weekly goal off', weeklyGoalSchema, { minutes: null }, {}],
  ['weekly goal limit', weeklyGoalSchema, { minutes: 2400 }, { minutes: 2401 }],
  ['challenge code', challengeCodeSchema, { code: 'a' }, { code: '' }],
  ['delete account', deleteAccountSchema, { password: 'a' }, { password: '' }],
  ['onboarding', onboardingSchema, { topicIds: [crypto.randomUUID()], level: 'advanced' }, { topicIds: [] }],
  ['skip', onboardingSchema, { skip: true, timeZone: 'UTC' }, { skip: false }],
  ['report', reportSchema, { roomId: crypto.randomUUID(), targetId: crypto.randomUUID(), targetType: 'user', reason: 'x' }, {}],
  ['refresh zone', refreshSchema, { timeZone: 'UTC' }, null],
  ['login zone', loginSchema, { ...credentials, timeZone: 'UTC' }, {}],
  ['register zone', registerSchema, { ...credentials, timeZone: 'UTC' }, {}],
  ['silent join', joinRoomSchema, { silent: true }, { silent: 1 }],
  ['preview invite', previewQuerySchema, { inviteCode: 'a' }, { inviteCode: 1 }],
  ['messages invite', messagesQuerySchema, { inviteCode: 'a' }, { inviteCode: 'x'.repeat(65) }],
  ['register', registerSchema, credentials, { ...credentials, password: '1234567' }],
  ['login', loginSchema, { email: 'a', password: 'b' }, { ...credentials, email: '' }],
  ['create room', createRoomSchema, { title: 'Study' }, { title: '   ' }],
  ['join', joinRoomSchema, { inviteCode: 'a'.repeat(64) }, { inviteCode: 'a'.repeat(65) }],
  ['join without code', joinRoomSchema, {}, { inviteCode: 1 }],
  ['role', memberCommandSchema, { role: 'member' }, { role: 'host' }],
  ['command', memberCommandSchema, { action: 'kick' }, { action: 'ban', role: 'member' }],
  ['leave room', leaveRoomSchema, { sessionId: crypto.randomUUID() }, { sessionId: '' }],
  ['update profile', updateProfileSchema, { bio: '' }, { username: null }],
  ['messages before', messagesQuerySchema, { before: crypto.randomUUID() }, { before: 'x' }],
  ['newest messages', messagesQuerySchema, {}, { before: '' }],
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

test('room visibility and capacity', () => {
  for (const extra of [{ visibility: 'public' }, { visibility: 'private' }, { maxCapacity: 2 }, { maxCapacity: 20 }])
    expect(createRoomSchema.parse({ title: 'a', ...extra })).toEqual({ title: 'a', ...extra });
  for (const extra of [
    { visibility: 'unlisted' }, { visibility: '' }, { visibility: null },
    { maxCapacity: 1 }, { maxCapacity: 21 }, { maxCapacity: 2.5 }, { maxCapacity: '5' }, { maxCapacity: null },
  ])
    expect(createRoomSchema.safeParse({ title: 'a', ...extra }).success, JSON.stringify(extra)).toBe(false);
});

const room = { roomId: crypto.randomUUID() };
const session = { ...room, sessionId: crypto.randomUUID() };
const message = { ...room, messageId: crypto.randomUUID() };
const signal = { ...room, targetSocketId: 't' };
const ice = { ...signal, candidate: { candidate: 'ice' } };
const offer = { ...signal, description: { type: 'offer' } };
const answer = { ...signal, description: { type: 'answer', sdp: 'sdp' } };
const events = {
  'room:join': [room, { ...room, sessionId: 'bad' }],
  'room:leave': [{ ...room, sessionId: null }, { ...room, sessionId: 1 }],
  'goal:set': [{ ...room, goals: [{ text: 'a' }] }, { ...room, goals: [{ id: 'bad', text: 'a' }] }],
  'goal:toggle': [{ ...room, goalId: session.sessionId, done: true }, { ...room, goalId: session.sessionId, done: 1 }],
  'room:close': [room, { roomId: '' }],
  'room:preview:set': [{ ...room, requestId: '4b9cbb1b-fec5-4359-9de3-48f709374505', enabled: false },
    { ...room, requestId: 'invalid', enabled: false }],
  'room:phase:set': [{ ...room, phase: 'PROBLEM' }, { ...room, phase: 'unknown' }],
  'participant:status': [{ ...room, status: 'reading' }, { ...room, status: 'unknown' }],
  'participant:media': [{ ...room, isMicOn: false, isCameraOn: true }, { ...room, isMicOn: false }],
  'participant:screen-share': [{ ...room, isScreenSharing: true }, room],
  'message:delete': [message, room],
  'question:delete': [{ ...room, questionId: session.sessionId }, room],
  'question:ask': [{ ...room, body: 'q', isAnonymous: false }, { ...room, body: 'q' }],
  'question:vote': [{ ...room, questionId: session.sessionId, vote: false }, { ...room, questionId: 'bad', vote: true }],
  'question:accept': [{ ...room, questionId: session.sessionId, messageId: room.roomId }, { ...room, questionId: session.sessionId }],
  'chat:send': [{ ...session, body: 'hi', questionId: room.roomId, mentionIds: [room.roomId] }, { ...session, body: '   ' }],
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

test('clientMessageId is an optional UUID', () => {
  const sent = { ...session, body: 'hi', clientMessageId: crypto.randomUUID() };
  expect(clientEventSchemas['chat:send'].parse(sent)).toEqual(sent);
  for (const clientMessageId of ['x', '', 1])
    expect(clientEventSchemas['chat:send'].safeParse({ ...sent, clientMessageId }).success).toBe(false);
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

for (const [schema, input, message] of [
  [registerSchema, {}, 'Email and password are required.'],
  [loginSchema, { email: 'a', password: '' }, 'Email and password are required.'],
  [registerSchema, { ...credentials, password: 'short' }, 'Password must be at least 8 characters.'],
  [createRoomSchema, { title: '  ' }, 'Room title is required.'],
] as const) {
  test(message, () => {
    expect(schema.safeParse(input).error?.issues[0].message).toBe(message);
  });
}

for (const [schema, base, field, limit] of [
  [registerSchema, credentials, 'username', 50],
  [registerSchema, credentials, 'displayName', 100],
  [updateProfileSchema, {}, 'username', 50],
  [updateProfileSchema, {}, 'displayName', 100],
  [updateProfileSchema, {}, 'headline', 150],
  [createRoomSchema, {}, 'title', 160],
  [createRoomSchema, { title: 'a' }, 'topic', 100],
] as const) {
  test(field + ' length boundary', () => {
    const input = (n: number) => ({ ...base, [field]: 'a'.repeat(n) });
    expect(schema.safeParse(input(limit)).success).toBe(true);
    expect(schema.safeParse(input(limit + 1)).error?.issues[0].message).toMatch(new RegExp(field, 'i'));
  });
}

test('room enums and session UUIDs', () => {
  for (const roomType of ['focus', 'discussion', 'mixed', 'private', 'chill'])
    for (const difficultyLevel of ['beginner', 'intermediate', 'advanced'])
      createRoomSchema.parse({ title: 'a', roomType, difficultyLevel });
  for (const field of ['roomType', 'difficultyLevel'])
    expect(createRoomSchema.safeParse({ title: 'a', [field]: 'bad' }).success).toBe(false);
  expect(leaveRoomSchema.safeParse({ sessionId: 's' }).success).toBe(false);
});

test('room:join accepts only supported statuses and retains them', () => {
  const schema = clientEventSchemas['room:join'];
  for (const status of ['stuck', 'coding', 'reading'])
    expect(schema.parse({ ...session, status }).status).toBe(status);
  expect(schema.safeParse({ ...session, status: 'away' }).success).toBe(false);
});

test('summary, silent socket invite and explore queries', () => {
  const input = { ...room, lurk: true, inviteCode: 'abc' };
  expect(clientEventSchemas['room:join'].parse(input)).toEqual(input);
  expect(clientEventSchemas['room:join'].safeParse({ ...input, inviteCode: 1 }).success).toBe(false);
  expect(clientEventSchemas['room:phase:set'].parse({ ...room, phase: 'SUMMARY' }).phase).toBe('SUMMARY');
  expect(roomsQuerySchema.parse({ sort: 'for_you' })).toEqual({ sort: 'for_you', page: 1 });
  expect(roomsQuerySchema.safeParse({ sort: 'wrong' }).success).toBe(false);
  const filters = { topic: 'dsa', level: 'beginner', state: 'break' };
  expect(roomsQuerySchema.parse({ ...filters, q: ' a ', page: '100' })).toEqual({ ...filters, q: 'a', page: 100 });
  expect(roomsQuerySchema.parse({})).toEqual({ page: 1 });
  expect(roomsQuerySchema.safeParse({ page: '101' }).success).toBe(false);
});


test('preview commands require a UUID and boolean and refuse unknown fields', () => {
  const schema = clientEventSchemas['room:preview:set'];
  const valid = { ...room, requestId: '4b9cbb1b-fec5-4359-9de3-48f709374505', enabled: true };
  for (const input of [{ ...valid, hostUserId: room.roomId }, { ...valid, enabled: 'true' },
    { ...valid, requestId: undefined }, { ...valid, requestId: 'ffffffff-ffff-ffff-ffff-ffffffffffff' }])
    expect(schema.safeParse(input).success).toBe(false);
});
