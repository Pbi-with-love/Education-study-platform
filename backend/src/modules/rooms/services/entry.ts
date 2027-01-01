import type { ErrorCode } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { RoomRepository, RoomRow } from '../repositories/repository.ts';
import type { Database } from '../../../platform/db.ts';
import * as policy from '../policies/policy.ts';
import { nameHost, mapRoom, type RoomDeps } from './view.ts';
function bannedError() {
  return new AppError('BANNED', 'You are banned from this room.', 403);
}
export function roomClosedError() {
  return new AppError('ROOM_CLOSED');
}
export function entryError(denial: ErrorCode) {
  if (denial === 'BANNED') return bannedError();
  if (denial === 'INVITE_INVALID') return new AppError(denial, 'This invite is no longer valid.', 403);
  if (denial === 'INVITE_REQUIRED')
    return new AppError(denial, 'You need an invite to join this room.', 403);
  if (denial === 'INVALID_STATE') return new AppError(denial, 'Room preview is disabled.', 403);
  if (denial === 'ROOM_FULL') return new AppError(denial, 'This room is full.', 409);
  if (denial === 'NOT_A_MEMBER') return new AppError(denial, undefined, 403);
  return new AppError(denial);
}

export function createEntry({
  repo,
  hasPass,
  identity,
  groups,
  sessions,
}: Pick<RoomDeps, 'repo' | 'hasPass' | 'identity' | 'groups' | 'sessions'>) {
  async function entrant(client: ReturnType<RoomRepository['within']>, room: RoomRow | undefined,
    userId: string, code?: string, tx?: Database) {
    const isGroupMember = !!room?.group_id && await groups.isMember(room.group_id, userId, tx);
    const memberStatus = room ? (await client.membership(room.id, userId)).rows[0]?.member_status : undefined;
    let invite: 'none' | 'valid' | 'invalid' = 'none';
    if (code !== undefined && room && room.visibility !== 'public' &&
        !policy.isHost(room, userId) && memberStatus !== 'active' && !isGroupMember) {
      invite = /^[\w-]{22}$/.test(code) && (await client.validInvite(room.id, code)).rowCount
        ? 'valid' : 'invalid';
    }
    return { userId, memberStatus, invite, isGroupMember };
  }
  async function decideEntry(room: RoomRow | undefined, who: Parameters<typeof policy.canEnter>[1], tx?: Database) {
    const denial = policy.canEnter(room, who);
    if (room && who.silent && (denial === 'BANNED' || denial === 'INVITE_REQUIRED' ||
      denial === 'INVITE_INVALID' || denial === 'INVALID_STATE')
        && await hasPass?.(who.userId,room.id,tx))
      return { denial: policy.canEnter(room,{...who,hasPass:true}), passViewer: true };
    return { denial, passViewer: false };
  }
  async function checkEntry(userId: string, roomId: string, tx: Database, code?: string, silent = false, lockAccount = true) {
    const client = repo.within(tx);
    await identity.checkEntryAccount(userId, tx, lockAccount);
    await client.lockForEntry(roomId);
    const room = (await client.preview(roomId)).rows[0];
    const who = await entrant(client, room, userId, code, tx);
    const { denial, passViewer } = await decideEntry(room, { ...who, inside: false, insideCount: 0, silent }, tx);
    if (denial) throw entryError(denial);
    return { room, memberStatus: who.memberStatus, passViewer };
  }
  async function admitMember(userId: string, roomId: string, tx: Database, code?: string, silent = false) {
    const { room } = await checkEntry(userId, roomId, tx, code, silent);
    const role = policy.isHost(room, userId) ? 'host' : 'member';
    if (!silent) await repo.within(tx).upsertMember(roomId, userId, role);
    const host = (await identity.publicProfiles([room.host_user_id], tx)).get(room.host_user_id);
    return mapRoom({ ...room, host_name: nameHost(room.host_user_id, host) });
  }
  async function silentAccess(roomId: string, userId: string, code?: string, tx?: Database, existingMemberRead = false) {
    const client = tx ? repo.within(tx) : repo;
    const room = (await client.findRoom(roomId)).rows[0];
    const who = await entrant(client, room, userId, code, tx);
    const mayRead = existingMemberRead && room && (who.memberStatus === 'active' || policy.isHost(room, userId));
    return decideEntry(mayRead ? { ...room, preview_enabled: true } : room,
      { ...who, silent: true, inside: false, insideCount: 0 }, tx);
  }
  async function authorize(
    client: ReturnType<RoomRepository['within']>,
    roomId: string,
    userId: string,
    command: Parameters<typeof policy.canManage>[2] = 'access',
    target?: string,
  ) {
    const room = (await client.lockForEntry(roomId)).rows[0];
    const caller = (await client.membership(roomId, userId)).rows[0];
    const denial = policy.canManage(room, {
      userId, role: caller?.role, memberStatus: caller?.member_status,
    }, command, target);
    checkManagement(denial);
  }
  return {
    entrant, decideEntry, checkEntry, admitMember, silentAccess, authorize,
    // Without `withPass`, an admin's pass of 055b opens nothing.
    async readAccess(roomId: string, userId: string, code?: string, withPass = true) {
      const { denial, passViewer } = await silentAccess(roomId, userId, code, undefined, true);
      return !withPass && passViewer ? 'INVITE_REQUIRED' : denial;
    },
    async recheckSocketMember(roomId: string, userId: string, lurk = false, code?: string, tx?: Database): Promise<boolean | void> {
      if (tx && !lurk) {
        const { memberStatus } = await checkEntry(userId, roomId, tx, undefined, false, false);
        if (memberStatus !== 'active') throw new AppError('NOT_A_MEMBER', undefined, 403);
        return;
      }
      await identity.checkEntryAccount(userId, tx);
      if (lurk) {
        const { denial, passViewer } = await silentAccess(roomId, userId, code);
        if (denial) throw entryError(denial);
        return passViewer;
      }
      const access = (await repo.socketAccess(roomId, userId)).rows[0];
      if (!policy.isOpen(access)) throw roomClosedError();
      if (access.member_status === 'banned')
        throw bannedError();
      if (access.member_status !== 'active') throw new AppError('NOT_A_MEMBER');
    },
    async requireSocketMember(roomId: string, userId: string, tx: Database, lurk = false, code?: string) {
      const { memberStatus, room, passViewer } = await checkEntry(userId, roomId, tx, lurk ? code : undefined, lurk);
      if (!lurk && memberStatus !== 'active') {
        // A non-member of a full room is told it is full; a chair is only counted for members later.
        const { inside, insideCount } = await sessions.places(roomId, userId, tx);
        throw !inside && insideCount >= room.max_capacity ? entryError('ROOM_FULL') : new AppError('NOT_A_MEMBER');
      }
      return { room, passViewer };
    },
  };
}

export function checkManagement(denial: ReturnType<typeof policy.canManage>) {
  if (denial === 'NOT_HOST') throw new AppError(denial, 'Only the host can change roles.');
  if (denial === 'NOT_MODERATOR')
    throw new AppError(denial, 'Only the host or a moderator can do this.', 403);
  if (denial === 'INVALID_TARGET')
    throw new AppError(denial, 'You cannot do this to the host or to yourself.', 403);
  if (denial) throw new AppError(denial);
}
