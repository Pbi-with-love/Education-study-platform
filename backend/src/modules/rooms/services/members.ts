import type { MemberCommand } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import crypto from 'node:crypto';
import type { createEntry } from './entry.ts';
import type { RoomDeps } from './view.ts';

export function createMembers({
  repo,
  identity,
  sessions,
  authorize,
  media,
  banChanged,
}: Pick<RoomDeps, 'repo' | 'identity' | 'sessions' | 'media' | 'banChanged'> & { authorize: ReturnType<typeof createEntry>['authorize'] }) {
  function createInvite(userId: string, roomId: string) {
    return repo.transaction(async (client) => {
      await authorize(client, roomId, userId);
      const code = crypto.randomBytes(16).toString('base64url');
      const invite = (await client.insertInvite(roomId, userId, code)).rows[0];
      if (!invite) throw new AppError('INTERNAL');
      return { ok: true, invite };
    });
  }

  function revokeInvite(userId: string, inviteId: string) {
    return repo.transaction(async (client) => {
      const invite = (await client.inviteRoom(inviteId)).rows[0];
      if (!invite) throw new AppError('INVITE_NOT_FOUND', 'Invite not found.', 404);
      await authorize(client, invite.room_id, userId);
      await client.revokeInvite(inviteId);
      return { ok: true };
    });
  }

  function getAccess(userId: string, roomId: string) {
    return repo.transaction(async (client, tx) => {
      await authorize(client, roomId, userId);
      const members = (await client.managedMembers(roomId)).rows;
      const profiles = await identity.publicProfiles(members.map((m) => m.user_id), tx);
      const people = (status: string) => members
        .filter((m) => m.member_status === status)
        .map(({ user_id }) => {
          const { username, displayName, avatarUrl } = profiles.get(user_id)!;
          return { userId: user_id, username, displayName, avatarUrl };
        });
      const invites = (await client.liveInvites(roomId)).rows;
      return { ok: true, invites, moderators: people('active'), banned: people('banned') };
    });
  }

  async function changeMember(caller: string, roomId: string, userId: string, body: MemberCommand) {
    const command = 'role' in body ? 'role' : body.action;
    const removal = command === 'kick' || command === 'ban';
    const { member, closed, changed } = await repo.transaction(async (client, tx) => {
      await authorize(client, roomId, caller, command, userId);
      const target = (await client.membership(roomId, userId)).rows[0];
      if (!target || ((command === 'role' || command === 'kick') && target.member_status !== 'active'))
        throw new AppError('MEMBER_NOT_FOUND', 'This user is not a member of the room.', 404);

      let { role, member_status: status } = target;
      if ('role' in body) role = body.role;
      else if (removal) {
        role = 'member';
        status = command === 'kick' ? 'left' : 'banned';
      } else if (status === 'banned') status = 'left';

      if (target.role !== role || target.member_status !== status)
        await client.updateMember(roomId, userId, role, status);
      if (removal) await media?.markModeration(tx, roomId, userId);
      const closed = removal ? await sessions.closeAttendance(roomId, userId, tx) : undefined;
      return { member: { userId, role, status }, closed, changed: target.role !== role };
    });
    if (command === 'ban' || command === 'unban') banChanged?.(userId);
    if (closed) {
      const confirmed = media?.moderation(roomId, userId);
      sessions.removeSockets(roomId, userId, command === 'kick' ? 'kicked' : 'banned', closed);
      await confirmed;
    } else if (changed) {
      media?.userLeft(roomId, userId);
      await sessions.memberChanged(roomId, userId);
    }
    return { ok: true, member };
  }
  return { createInvite, revokeInvite, getAccess, changeMember };
}
