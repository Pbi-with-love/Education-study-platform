import { anchorIdSchema } from '@nexus/contracts';
import { expect, test } from 'vitest';
import { halls, placeRooms, type PlacementRoom, type Table } from '../../src/modules/rooms/policies/halls.ts';

const day = 86_400_000;
const now = Date.parse('2027-01-01T12:00:00Z');
const room = (id: string, extra: Partial<PlacementRoom> = {}): PlacementRoom =>
  ({ id, createdAt: now - 30 * day, eligible: true, lastStayAt: null, live: false, held: false, ...extra });
const table = (roomId: string, anchor = 'T1', hall = 'library'): Table => ({ roomId, hall, mapVersion: 1, anchor });
const two = [{ hall: 'library', mapVersion: 1, anchors: ['T1', 'T2'] }];
const one = [{ hall: 'library', mapVersion: 1, anchors: ['T1'] }];
const place = (rooms: PlacementRoom[], tables: Table[] = [], configured = two) =>
  placeRooms({ rooms, tables, halls: configured, now });
const nothing = { remove: [], add: [] };

test('one hall with every anchor of the wire schema', () => {
  expect(halls).toEqual([{ hall: 'library', mapVersion: 2, anchors: anchorIdSchema.options }]);
});

test('free tables go by latest study, then creation, then id, in anchor order, also to idle rooms', () => {
  const rooms = [
    room('d', { createdAt: now - 40 * day }),
    room('c', { createdAt: now - 40 * day, lastStayAt: now - 20 * day }),
    room('b', { createdAt: now - 20 * day, lastStayAt: now - 20 * day }),
    room('a', { createdAt: now - 20 * day, lastStayAt: now - 20 * day }),
  ];
  const all = [{ hall: 'library', mapVersion: 1, anchors: ['T1', 'T2', 'T3', 'T4'] }];
  expect(place(rooms, [], all)).toEqual({
    remove: [],
    add: [table('c', 'T1'), table('a', 'T2'), table('b', 'T3'), table('d', 'T4')],
  });
});

test('a new room counts from its creation and a stay never counts as earlier than it', () => {
  const rooms = [
    room('new', { createdAt: now - 1000 }),
    room('old', { lastStayAt: now - 2000 }),
  ];
  expect(place(rooms, [], one).add).toEqual([table('new')]);
  expect(place([room('x', { createdAt: now - day, lastStayAt: now - 9 * day }), room('y', { lastStayAt: now - 2 * day })],
    [], one).add).toEqual([table('x')]);
});

test('exactly seven days is active and one millisecond more is not', () => {
  const holder = room('holder', { createdAt: now - 60 * day });
  const waiting = (age: number) => room('waiting', { lastStayAt: now - age });
  expect(place([holder, waiting(7 * day)], [table('holder')], one))
    .toEqual({ remove: ['holder'], add: [table('waiting')] });
  expect(place([holder, waiting(7 * day + 1)], [table('holder')], one)).toEqual(nothing);
});

test('an idle holder keeps its table while only idle rooms wait', () => {
  expect(place([room('a'), room('b', { createdAt: now - 10 * day })], [table('a')], one)).toEqual(nothing);
});

test.each([
  ['a live stay', { live: true, held: true }],
  ['a pending hold', { held: true }],
  ['a recent stay', { lastStayAt: now - day }],
])('%s protects the table', (_, extra) => {
  expect(place([room('holder', extra), room('waiting', { createdAt: now - 1000 })], [table('holder')], one))
    .toEqual(nothing);
});

test('a live stay counts as studied now', () => {
  const rooms = [room('live', { live: true, held: true }), room('fresh', { createdAt: now - 1 })];
  expect(place(rooms, [], one).add).toEqual([table('live')]);
});

test('the longest idle holder yields, ties by creation and id, and nobody else moves', () => {
  const rooms = [
    room('b', { lastStayAt: now - 10 * day }),
    room('a', { lastStayAt: now - 20 * day }),
    room('w', { createdAt: now - day }),
  ];
  expect(place(rooms, [table('b', 'T1'), table('a', 'T2')]))
    .toEqual({ remove: ['a'], add: [table('w', 'T2')] });
  const tied = [room('b'), room('a'), room('c', { createdAt: now - 29 * day }), room('w', { createdAt: now })];
  const three = [{ hall: 'library', mapVersion: 1, anchors: ['T1', 'T2', 'T3'] }];
  expect(place(tied, [table('c', 'T1'), table('b', 'T2'), table('a', 'T3')], three))
    .toEqual({ remove: ['a'], add: [table('w', 'T3')] });
});

test('rooms that may not have a table give it up', () => {
  expect(place([room('closed', { eligible: false }), room('next')], [table('closed')], one))
    .toEqual({ remove: ['closed'], add: [table('next')] });
  expect(place([room('closed', { eligible: false, createdAt: now })], [], one)).toEqual(nothing);
});

test('a second run over its own result changes nothing', () => {
  const rooms = [room('a'), room('b', { lastStayAt: now - day }), room('c', { createdAt: now })];
  const first = place(rooms);
  expect(first.add).toHaveLength(2);
  expect(place(rooms, first.add)).toEqual(nothing);
});

test('two halls are filled in order and a room has one table in all of them', () => {
  const configured = [...one, { hall: 'attic', mapVersion: 2, anchors: ['T1'] }];
  const rooms = [room('a', { createdAt: now }), room('b'), room('c', { createdAt: now - 40 * day })];
  const result = place(rooms, [], configured);
  expect(result.add).toEqual([table('a'), { roomId: 'b', hall: 'attic', mapVersion: 2, anchor: 'T1' }]);
  expect(place(rooms, result.add, configured)).toEqual(nothing);
});
