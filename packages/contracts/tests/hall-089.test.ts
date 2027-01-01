import { expect, expectTypeOf, test } from 'vitest';
import * as contracts from '../src/index.ts';

const roomId = 'c0ffee00-1000-4000-8000-000000000001';
const sessionId = 'c0ffee00-1000-4000-8000-000000000002';
const userId = 'c0ffee00-1000-4000-8000-000000000003';
const requestId = 'c0ffee00-1000-4000-8000-000000000004';
const invalidIds = ['bogus', '00000000-0000-0000-0000-000000000000', 'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF'];
const stamp = {
  epoch: 'opaque-generation',
  revision: Number.MAX_SAFE_INTEGER,
  serverTime: '2026-12-31T12:00:00.000Z',
  validUntil: '2026-12-31T12:00:30.000Z',
};
const baseAppearance = {
  skin: 1, face: 'A', hair: 'Tousled', top: 'Sweater', topColor: 'rust',
  bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'],
};
const appearance = {
  ...baseAppearance, body: 'Regular', hairColor: 'hair_black',
  shoes: 'shoe_green', packColor: 'pack', hatColor: 'beanie',
};
const look = { catalogVersion: 1, revision: 0, appearance };
const entry = { state: 'pending', roomId, sessionId, seatId: 's20', seatRevision: 7 };

test('appearance normalizes omitted defaults, accessory order and dormant outfit variants', () => {
  const schema = contracts.avatarAppearanceSchema;
  expect(schema).toBeDefined();
  expect(schema.parse(baseAppearance)).toEqual(appearance);
  expect(schema.parse({ ...baseAppearance, cut: 1, way: 2 })).toEqual(appearance);
  const acc = ['Glasses', 'Beanie', 'Headphones', 'Backpack'];
  expect(schema.parse({ ...appearance, acc: [...acc].reverse(), set: 'Academy', cut: 1 })).toEqual({
    ...appearance, acc, set: 'Academy', cut: 1, way: 0,
  });
  expect(schema.parse({ ...appearance, set: 'Raincoat' })).toEqual({
    ...appearance, set: 'Raincoat', cut: 0, way: 0,
  });
});

test('the v1 wardrobe accepts every approved choice', () => {
  const schema = contracts.avatarAppearanceSchema;
  expect(schema).toBeDefined();
  const catalog = {
    skin: [1, 2, 3, 4, 5], face: ['A', 'B', 'C'], body: ['Slim', 'Regular', 'Broad'],
    hair: ['Tousled', 'Curly', 'Bob', 'Bun', 'Long', 'Crop', 'Ponytail', 'Braids', 'Afro', 'TwoBlock', 'Wolf', 'HalfBun'],
    top: ['Sweater', 'Hoodie', 'Vest', 'Cardigan'],
    topColor: ['rust', 'sage', 'forest', 'ecru', 'mustard', 'blue', 'berry'],
    bottom: ['Trousers', 'Wide'], bottomColor: ['charcoal', 'taupe', 'denim', 'olive'],
    shoes: ['shoe_green', 'shoe_grey'], packColor: ['pack', 'forest'], hatColor: ['beanie'],
  };
  for (const [field, values] of Object.entries(catalog)) {
    for (const value of values) expect(schema.parse({ ...appearance, [field]: value })).toHaveProperty(field, value);
  }
  for (const token of ['black', 'brown', 'chest', 'ginger', 'blonde', 'grey', 'cherry', 'rose', 'violet', 'ocean', 'mint', 'snow']) {
    const hairColor = 'hair_' + token;
    expect(schema.parse({ ...appearance, hairColor, tips: hairColor })).toMatchObject({ hairColor, tips: hairColor });
  }
  for (const set of ['AoDai', 'Academy', 'Scholar', 'Astronaut', 'Cat', 'Raincoat', 'Gardener', 'Winter']) {
    for (const way of [0, 1, 2]) {
      expect(schema.parse({ ...appearance, set, way })).toMatchObject({ set, way, cut: 0 });
    }
  }
  expect(schema.parse({ ...appearance, acc: [] }).acc).toEqual([]);
});

test('appearance rejects unapproved choices, duplicated accessories and renderer input', () => {
  const schema = contracts.avatarAppearanceSchema;
  expect(schema).toBeDefined();
  for (const invalid of [
    { skin: 0 }, { skin: 6 }, { skin: 1.5 }, { face: 'a' }, { body: 'Small' },
    { hair: 'hood' }, { hairColor: 'forest' }, { tips: null }, { top: 'Coat' }, { topColor: 'charcoal' },
    { bottom: 'Shorts' }, { bottomColor: 'blue' }, { shoes: 'shoe_blue' }, { packColor: 'sage' },
    { hatColor: 'red' }, { acc: ['Glasses', 'Glasses'] }, { acc: ['Hat'] }, { set: 'AcademySkirt' },
    { set: 'Cat', cut: 1 }, { set: 'Academy', cut: 2 }, { cut: -1 }, { way: 3 }, { way: 0.5 },
    { texture: '/uploads/texture.png' }, { mesh: 'skin_AoDai.glb' },
  ]) expect(schema.safeParse({ ...appearance, ...invalid }).success).toBe(false);
  expect(schema.safeParse({ skin: 1 }).success).toBe(false);
});

test('preference writes are strict and responses include both revisioned settings', () => {
  const { hallVisibilityUpdateSchema, hallAppearanceUpdateSchema, hallPreferencesSchema } = contracts;
  expect(hallVisibilityUpdateSchema).toBeDefined();
  const visibility = { value: null, revision: 0 };
  const write = { value: 'public', expectedRevision: 0 };
  const save = { catalogVersion: 1, expectedRevision: 3, appearance: baseAppearance };
  const snapshot = { ok: true, stamp, visibility, look };
  expect(hallVisibilityUpdateSchema.parse(write)).toEqual(write);
  expect(hallAppearanceUpdateSchema.parse(save)).toEqual({ ...save, appearance });
  expect(hallPreferencesSchema.parse(snapshot)).toEqual(snapshot);
  expect(hallPreferencesSchema.safeParse({ ...snapshot, visibility: { value: 'private', revision: 2 } }).success).toBe(true);
  for (const invalid of [{ value: null }, { revision: 1 }, { expectedRevision: -1 }, { userId }, { stamp }]) {
    expect(hallVisibilityUpdateSchema.safeParse({ ...write, ...invalid }).success).toBe(false);
  }
  for (const invalid of [{ catalogVersion: 2 }, { expectedRevision: 1.1 }, { userId }, { revision: 0 }, { seatId: 's01' }]) {
    expect(hallAppearanceUpdateSchema.safeParse({ ...save, ...invalid }).success).toBe(false);
  }
  expect(hallPreferencesSchema.safeParse({ ok: true, stamp, visibility }).success).toBe(false);
  expect(hallPreferencesSchema.safeParse({ ...snapshot, look: { ...look, revision: -1 } }).success).toBe(false);
});

test('visible room commands accept normalized entry IDs while Watch keeps its old payload', () => {
  const { createRoomSchema, joinRoomSchema, previewQuerySchema, leaveRoomSchema, clientEventSchemas } = contracts;
  const join = clientEventSchemas['room:join'];
  const create = { title: 'Focus', maxCapacity: 20 };
  const watch = { silent: true, inviteCode: 'private-invite' };
  const watchSocket = { roomId, lurk: true, inviteCode: 'private-invite' };
  expect(createRoomSchema.parse(create)).toEqual(create);
  expect(joinRoomSchema.parse(watch)).toEqual(watch);
  expect(join.parse(watchSocket)).toEqual(watchSocket);
  expect(joinRoomSchema.parse({ ...watch, requestId: 'ignored-by-preflight' })).toEqual(watch);
  expect(join.parse({ ...watchSocket, requestId })).toEqual(watchSocket);
  expect(previewQuerySchema.parse({ inviteCode: 'private-invite', requestId })).toEqual({ inviteCode: 'private-invite' });
  expect(leaveRoomSchema.parse({ sessionId })).toEqual({ sessionId });
  expect(clientEventSchemas['room:leave'].parse({ roomId, sessionId: null })).toEqual({ roomId, sessionId: null });
  expect(createRoomSchema.parse({ ...create, requestId: requestId.toUpperCase() })).toEqual({ ...create, requestId });
  expect(joinRoomSchema.parse({ silent: false, requestId })).toEqual({ silent: false, requestId });
  expect(join.parse({ roomId, sessionId, requestId })).toEqual({ roomId, sessionId, requestId });
  for (const invalid of invalidIds) {
    expect(createRoomSchema.safeParse({ ...create, requestId: invalid }).success).toBe(false);
    expect(joinRoomSchema.safeParse({ requestId: invalid }).success).toBe(false);
    expect(join.safeParse({ roomId, requestId: invalid }).success).toBe(false);
  }
});

test('entry metadata and status validate live attempts and redact released attempts', () => {
  const { entryParamsSchema, roomEntrySchema, entryStatusResponseSchema, roomLeaveResultSchema } = contracts;
  expect(roomEntrySchema).toBeDefined();
  expect(entryParamsSchema.parse({ requestId: requestId.toUpperCase() })).toEqual({ requestId });
  expect(roomEntrySchema.parse(entry)).toEqual(entry);
  for (const invalid of [{ state: 'released' }, { seatRevision: -1 }, { roomId: 'other-room' }, { userId }]) {
    expect(roomEntrySchema.safeParse({ ...entry, ...invalid }).success).toBe(false);
  }
  for (const state of ['pending', 'seated']) {
    const result = { ok: true, entry: { ...entry, requestId, state } };
    expect(entryStatusResponseSchema.parse(result)).toEqual(result);
  }
  const released = { ok: true, entry: { requestId, state: 'released' } };
  expect(entryStatusResponseSchema.parse(released)).toEqual(released);
  expect(entryStatusResponseSchema.safeParse({ ok: true, entry: { ...entry, ...released.entry } }).success).toBe(false);
  expect(entryStatusResponseSchema.safeParse({ ok: true, entry: { ...entry, requestId: null } }).success).toBe(false);
  for (const invalid of invalidIds) expect(entryParamsSchema.safeParse({ requestId: invalid }).success).toBe(false);
  for (const state of ['released', 'still_seated', 'still_watching']) {
    expect(roomLeaveResultSchema.parse({ state })).toEqual({ state });
  }
  expect(roomLeaveResultSchema.safeParse({ state: 'released', roomId }).success).toBe(false);
  expect(roomLeaveResultSchema.safeParse({ state: 'pending' }).success).toBe(false);
});

test('old and additive response types carry preview, join, leave and snapshot results', () => {
  type Snapshot = contracts.RoomSnapshot;
  type Preview = contracts.RoomPreviewResponse;
  type JoinAck = NonNullable<Parameters<contracts.ClientToServerEvents['room:join']>[1]>;
  type LeaveAck = NonNullable<Parameters<contracts.ClientToServerEvents['room:leave']>[1]>;
  expectTypeOf<contracts.CreateRoomResponse['entry']>().toEqualTypeOf<contracts.RoomEntry | undefined>();
  expectTypeOf<contracts.JoinRoomResponse['entry']>().toEqualTypeOf<contracts.RoomEntry | undefined>();
  expectTypeOf<{ ok: boolean; message: string }>().toExtend<contracts.LeaveRoomResponse>();
  expectTypeOf<{ ok: true; roomId: string; join: contracts.EntryDecision; silent: contracts.EntryDecision; preview: null }>().toExtend<Preview>();
  expectTypeOf<Omit<NonNullable<Preview['preview']>, 'previewEnabled'>>().toExtend<NonNullable<Preview['preview']>>();
  expectTypeOf<NonNullable<Preview['preview']>['previewEnabled']>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<Omit<Snapshot, 'seating' | 'entryRequestId'>>().toExtend<Snapshot>();
  expectTypeOf<Snapshot['seating']>().toEqualTypeOf<contracts.RoomSeating | null | undefined>();
  expectTypeOf<Snapshot['entryRequestId']>().toEqualTypeOf<string | undefined>();
  expectTypeOf<Parameters<JoinAck>[0]>().toEqualTypeOf<contracts.AckResult<Snapshot>>();
  expectTypeOf<Parameters<LeaveAck>[0]>().toEqualTypeOf<contracts.AckResult<contracts.RoomLeaveResult>>();
  for (const code of ['ALREADY_SEATED', 'ENTRY_NOT_FOUND', 'HALL_UNAVAILABLE'] as const) {
    const denial = { ok: false, code, message: 'Unavailable' } satisfies contracts.AckResult;
    expect(denial).toEqual({ ok: false, code, message: 'Unavailable' });
  }
});

test('hall sync supports every ordered subset and rejects duplicate or unknown scopes', () => {
  const sync = contracts.hallSyncSchema;
  expect(sync).toBeDefined();
  const scopes = ['tables', 'friends', 'preferences'];
  const selections = [[], ...scopes.flatMap(first => [
    [first], ...scopes.filter(scope => scope !== first).flatMap(second => [
      [first, second], [first, second, scopes.find(scope => scope !== first && scope !== second)],
    ]),
  ])];
  expect(selections).toHaveLength(16);
  for (const selection of selections) expect(sync.parse({ scopes: selection })).toEqual({ scopes: selection });
  for (const invalid of [
    {}, { scopes: null }, { scopes: 'tables' }, { scopes: ['rooms'] }, { scopes: ['tables', 'tables'] },
    { scopes: [...scopes, 'tables'] }, { scopes, userId },
  ]) expect(sync.safeParse(invalid).success).toBe(false);

  const ack = { epoch: stamp.epoch, revisions: { tables: 0, friends: 1, preferences: 2 } };
  expect(contracts.hallSyncResultSchema.parse(ack)).toEqual(ack);
  expect(contracts.hallSyncResultSchema.safeParse({ ...ack, revisions: { tables: 0, friends: 1 } }).success).toBe(false);
  expect(contracts.hallSyncResultSchema.safeParse({ ...ack, revisions: { ...ack.revisions, rooms: 1 } }).success).toBe(false);
  type SyncAck = NonNullable<Parameters<contracts.ClientToServerEvents['hall:sync']>[1]>;
  expectTypeOf<Parameters<SyncAck>[0]>().toEqualTypeOf<contracts.AckResult<contracts.HallSyncResult>>();
});

test('invalidation and stamps reject authority details, invalid revisions and invalid freshness windows', () => {
  const { hallInvalidateSchema, hallStampSchema } = contracts;
  expect(hallInvalidateSchema).toBeDefined();
  const invalidate = { epoch: stamp.epoch, revision: 7, scope: 'friends' };
  expect(hallInvalidateSchema.parse(invalidate)).toEqual(invalidate);
  for (const invalid of [{ scope: 'rooms' }, { roomId }, { userId }, { reason: 'privacy' }, { epoch: '' }]) {
    expect(hallInvalidateSchema.safeParse({ ...invalidate, ...invalid }).success).toBe(false);
  }
  expect(hallStampSchema.parse(stamp)).toEqual(stamp);
  for (const revision of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Infinity, '1']) {
    expect(hallStampSchema.safeParse({ ...stamp, revision }).success).toBe(false);
    expect(hallInvalidateSchema.safeParse({ ...invalidate, revision }).success).toBe(false);
  }
  for (const validUntil of [
    '2026-12-31T12:00:30.001Z', '2026-12-31T12:00:30.0001Z', '2026-12-31T11:59:59.999Z',
    '2026-12-31T12:00:30', '2026-12-31T12:00:30+00:00', '2026-02-30T12:00:30Z',
  ]) expect(hallStampSchema.safeParse({ ...stamp, validUntil }).success).toBe(false);
  expectTypeOf<Parameters<contracts.ServerToClientEvents['hall:invalidate']>[0]>().toEqualTypeOf<contracts.HallInvalidate>();
  expect(contracts.clientEventSchemas).not.toHaveProperty('hall:invalidate');
});

test('hall seating query accepts one or up to 24 repeated IDs and deduplicates normalized IDs', () => {
  const schema = contracts.hallSeatingQuerySchema;
  expect(schema).toBeDefined();
  const ids = Array.from({ length: 25 }, (_, i) => roomId.slice(0, -2) + (i + 1).toString(16).padStart(2, '0'));
  expect(schema.parse({ roomId })).toEqual({ roomId: [roomId] });
  expect(schema.parse({ roomId: ids.slice(0, 24) })).toEqual({ roomId: ids.slice(0, 24) });
  expect(schema.parse({ roomId: [roomId, roomId.toUpperCase(), sessionId] })).toEqual({ roomId: [roomId, sessionId] });
  for (const query of [{}, { roomId: [] }, { roomId: ids }, { roomId: [roomId, 'bad'] }, { roomId, userId }]) {
    expect(schema.safeParse(query).success).toBe(false);
  }
});

test('library anchors follow table order and reject every version 1 anchor', () => {
  const anchors = Array.from({ length: 10 }, (_, index) => 'L' + (index + 1));
  expect(contracts.anchorIdSchema.options).toEqual(anchors);
  for (const anchor of anchors) expect(contracts.anchorIdSchema.parse(anchor)).toBe(anchor);
  for (let index = 1; index <= 8; index++)
    expect(contracts.anchorIdSchema.safeParse('T' + index).success).toBe(false);
});

test('public seating supports overflow and neutral seats while rejecting private details', () => {
  const schema = contracts.hallSeatingResponseSchema;
  expect(schema).toBeDefined();
  const neutral = { seatId: 's01', displayName: null };
  const named = { seatId: 's20', displayName: 'Mira' };
  const table = { roomId, anchorId: null, seats: [neutral, named] };
  const result = { ok: true, stamp, mapVersion: 2, tables: [table, { roomId: sessionId, anchorId: 'L10', seats: [] }] };
  expect(schema.parse(result)).toEqual(result);
  expect(schema.parse({ ...result, tables: [] }).tables).toEqual([]);
  expect(schema.safeParse({ ...result, mapVersion: 1 }).success).toBe(false);
  for (const invalid of [
    { anchorId: 'L11' }, { anchorId: 'L0' }, { anchorId: 'L01' }, { anchorId: undefined }, { sessionId },
    { seats: [neutral, neutral] }, { seats: [{ seatId: 's01' }] },
    { seats: [{ ...neutral, userId }] }, { seats: [{ ...neutral, look }] }, { seats: [{ ...neutral, connected: true }] },
    { seats: [{ ...neutral, seatId: 's00' }] }, { seats: [{ ...neutral, seatId: 's21' }] },
  ]) expect(schema.safeParse({ ...result, tables: [{ ...table, ...invalid }] }).success).toBe(false);
});

test('Friends include a nullable table ref and reject additional location or status', () => {
  const schema = contracts.hallFriendsResponseSchema;
  expect(schema).toBeDefined();
  const hidden = { userId, displayName: 'Mira', table: null };
  const located = { userId: requestId, displayName: 'An', table: { roomId, title: 'Focus' } };
  const result = { ok: true, stamp, friends: [located, hidden] };
  expect(schema.parse(result)).toEqual(result);
  expect(schema.safeParse({ ...result, friends: Array.from({ length: 501 }, () => hidden) }).success).toBe(false);
  for (const invalid of [{ table: undefined }, { table: { ...located.table, seatId: 's01' } }, { lastRoomId: roomId }, { status: 'watching' }]) {
    expect(schema.safeParse({ ...result, friends: [{ ...hidden, ...invalid }] }).success).toBe(false);
  }
});

test('room seating is a strict, revisioned replacement with disconnected holders', () => {
  const schema = contracts.roomSeatingSchema;
  expect(schema).toBeDefined();
  const seat = { seatId: 's01', userId, connected: false, look };
  const seating = { roomId, sessionId, seatRevision: 7, seats: [seat] };
  expect(schema.parse(seating)).toEqual(seating);
  expect(schema.parse({ ...seating, seats: [] }).seats).toEqual([]);
  expect(schema.safeParse({ ...seating, seatRevision: -1 }).success).toBe(false);
  expect(schema.safeParse({ ...seating, seats: [seat, { ...seat, seatId: 's02' }] }).success).toBe(false);
  expect(schema.safeParse({ ...seating, seats: [seat, { ...seat, userId: requestId }] }).success).toBe(false);
  for (const invalid of [{ state: 'pending' }, { displayName: 'Mira' }, { connected: 'true' }, { look: { ...look, catalogVersion: 2 } }]) {
    expect(schema.safeParse({ ...seating, seats: [{ ...seat, ...invalid }] }).success).toBe(false);
  }
  expectTypeOf<Parameters<contracts.ServerToClientEvents['room:seating']>[0]>().toEqualTypeOf<contracts.RoomSeating>();
  expect(contracts.clientEventSchemas).not.toHaveProperty('room:seating');
});

test('083 Watch and 087 media commands retain their existing wire checks', () => {
  const commands = contracts.clientEventSchemas;
  expect(commands['room:preview:set'].parse({ roomId, requestId, enabled: false })).toEqual({ roomId, requestId, enabled: false });
  expect(commands['room:join'].parse({ roomId, lurk: true, mediaState: { isMicOn: true } })).toEqual({ roomId, lurk: true });
  const media = { roomId, requestId, grantId: sessionId, mediaEpoch: 1, source: 'screen_share', enabled: true };
  expect(commands['media:source'].parse(media)).toEqual(media);
  expect(commands['media:source'].safeParse({ ...media, mediaEpoch: 0 }).success).toBe(false);
  expect(contracts.loginSchema.parse({ email: 'mira@example.test', password: 'pass', timeZone: 42 })).toEqual({
    email: 'mira@example.test', password: 'pass', timeZone: undefined,
  });
});
