import { describe, expect, test } from 'vitest';
import * as policy from '../../src/modules/rooms/policies/policy.ts';

// canEnter(room, entrant): ErrorCode | null. Read through the namespace so a missing rule shows as a failed assertion.
const canEnter = (room: object | undefined, entrant: object): unknown =>
  (policy as { canEnter?: typeof canEnter }).canEnter?.(room, entrant);

const open = { status: 'active', visibility: 'public', host_user_id: 'host', max_capacity: 3 };
const hidden = { ...open, visibility: 'private' };
const outsider = { isGroupMember: false, invite: 'none', userId: 'u', memberStatus: undefined, inside: false, insideCount: 0 };
const host = { ...outsider, userId: 'host' };
const member = { ...outsider, memberStatus: 'active' };
const banned = { ...outsider, memberStatus: 'banned' };
const full = { insideCount: 3 };

describe('entry policy', () => {
  test.each<[string, object | undefined, object, string | null]>([
    ['group member of a private room', hidden, { ...outsider, isGroupMember: true }, null],
    ['group member, silent', hidden, { ...outsider, isGroupMember: true, silent: true }, null],
    ['group member who left the room', hidden, { ...outsider, isGroupMember: true, memberStatus: 'left' }, null],
    ['group member who is banned', hidden, { ...banned, isGroupMember: true }, 'BANNED'],
    ['group member of a full room', hidden, { ...outsider, ...full, isGroupMember: true }, 'ROOM_FULL'],
    ['group member of a closed room', { ...hidden, status: 'archived' }, { ...outsider, isGroupMember: true }, 'ROOM_CLOSED'],
    ['silent in full room', open, { ...outsider, ...full, silent: true }, null],
    ['silent banned', open, { ...banned, silent: true }, 'BANNED'],
    ['silent private', hidden, { ...outsider, silent: true }, 'INVITE_REQUIRED'],
    ['silent invalid', hidden, { ...outsider, silent: true, invite: 'invalid' }, 'INVITE_INVALID'],
    ['missing room', undefined, { ...banned, ...full }, 'ROOM_NOT_FOUND'],
    ['closed room beats ban', { ...hidden, status: 'archived' }, { ...banned, ...full }, 'ROOM_CLOSED'],
    ['paused room, even for the host', { ...open, status: 'paused' }, host, 'ROOM_CLOSED'],
    ['ban beats privacy and fullness', hidden, { ...banned, ...full }, 'BANNED'],
    ['ban applies to someone inside', open, { ...banned, inside: true }, 'BANNED'],
    ['valid invite', hidden, { ...outsider, invite: 'valid' }, null],
    ['invalid invite beats full', hidden, { ...outsider, ...full, invite: 'invalid' }, 'INVITE_INVALID'],
    ['valid invite cannot bypass capacity', hidden, { ...outsider, ...full, invite: 'valid' }, 'ROOM_FULL'],
    ['valid invite cannot bypass ban', hidden, { ...banned, invite: 'valid' }, 'BANNED'],
    ['privacy beats fullness', hidden, { ...outsider, ...full }, 'INVITE_REQUIRED'],
    ['member who left a private room', hidden, { ...outsider, memberStatus: 'left' }, 'INVITE_REQUIRED'],
    ['inside does not open a private room', hidden, { ...outsider, inside: true }, 'INVITE_REQUIRED'],
    ['unlisted behaves like private', { ...open, visibility: 'unlisted' }, outsider, 'INVITE_REQUIRED'],
    ['unlisted lets a member in', { ...open, visibility: 'unlisted' }, member, null],
    ['private room, host', hidden, host, null],
    ['private room, active member', hidden, member, null],
    ['public room, newcomer', open, outsider, null],
    ['last free place', open, { ...outsider, insideCount: 2 }, null],
    ['full room', open, { ...outsider, ...full }, 'ROOM_FULL'],
    ['over capacity', open, { ...outsider, insideCount: 4 }, 'ROOM_FULL'],
    ['full room, member not inside', hidden, { ...member, ...full }, 'ROOM_FULL'],
    ['full room, host', open, { ...host, ...full }, null],
    ['full room, someone inside', open, { ...member, ...full, inside: true }, null],
  ])('%s', (_, room, entrant, code) => {
    expect(canEnter(room, entrant)).toBe(code);
  });
});

test('pass matrix across room status, visibility, membership, invites and entry mode', () => {
  for (const status of ['active','paused','archived'])
    for (const visibility of ['private','unlisted','public'])
      for (const memberStatus of [undefined,'active','left','muted','banned'])
        for (const invite of ['none','valid','invalid'])
          for (const silent of [true,false]) {
            const room = {...open,status,visibility};
            const who = {...outsider,...full,memberStatus,invite,silent};
            const ordinary = canEnter(room,who);
            expect(canEnter(room,{...who,hasPass:false})).toBe(ordinary);
            expect(canEnter(room,{...who,hasPass:true})).toBe(silent && status==='active' ? null : ordinary);
          }
  expect(canEnter(undefined,{...outsider,silent:true,hasPass:true})).toBe('ROOM_NOT_FOUND');
});
