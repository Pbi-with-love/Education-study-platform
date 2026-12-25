import crypto from 'node:crypto';
import type { z } from 'zod';
import type {
  CreateGroupPayload, ErrorCode, Group, GroupRole, GroupsResponse, GroupPreviewResponse, Person, updateGroupSchema,
} from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { Conflict, type Database } from '../../../platform/db.ts';
import { recordEvents } from '../../../platform/events.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import type { Identity } from '../../identity/index.ts';
import { canEnter, canInGroup, leaveResult, GROUP_SIZE, type GroupCommand } from '../policies/policy.ts';
import type { GroupClient, GroupRepository, GroupRow, MemberRow } from '../repositories/repository.ts';

const errors = {
  GROUP_NOT_FOUND: ['Group not found.', 404],
  NOT_OWNER: ['Only the owner can do this.', 403],
  NOT_MODERATOR: ['Only the owner or a moderator can do this.', 403],
  INVALID_TARGET: ['You cannot do this to the owner, another moderator or yourself.', 403],
  MEMBER_NOT_FOUND: ['This user is not a member of the group.', 404],
  GROUP_FULL: ['The group is full.', 409],
  ALREADY_MEMBER: ['This user is already a member.', 409],
  OWNER_MUST_HAND_OVER: ['Hand over the group before you leave.', 409],
  INVITE_INVALID: ['This invite is no longer valid.', 403],
} satisfies Partial<Record<ErrorCode, [string, number]>>;
const refuse = (code: keyof typeof errors) => new AppError(code, ...errors[code] as [string, number]);
function check(denial: keyof typeof errors | null) {
  if (denial) throw refuse(denial);
}

type After = () => void | Promise<void>;
/** What the group's room does about a change, in the same transaction. Each returns what to do after the commit. */
export type GroupRoom = {
  memberLeft(groupId: string, userId: string, tx: Database): Promise<After>;
  sync(group: { id: string; name: string; ownerUserId: string }, tx: Database): Promise<After>;
  close(groupId: string, tx: Database): Promise<After>;
};

export type GroupPorts = {
  room: GroupRoom;
  identity: Pick<Identity, 'publicProfiles' | 'findByUsername' | 'timeZone'>;
  clearNoteShares: (groupId: string, userId: string, tx: Database) => Promise<void>;
  // Called after the commit.
  notify: (userIds: string[], groupId: string) => void;
};
type Locked = {
  client: GroupClient; tx: Database; group: GroupRow; members: MemberRow[]; role: GroupRole;
  // Says that something changed; `also` are people who are no members (any more).
  changed: (...also: string[]) => void;
  later: (run: After) => void;
};

export function createGroupService({ repo, identity, notify, room, clearNoteShares }: GroupPorts & { repo: GroupRepository }) {
  const allowInvite = slidingWindow(20, 10 * 60_000);

  async function people(ids: string[], tx?: Database) {
    const profiles = await identity.publicProfiles(ids, tx);
    // Nothing for an account deleted since its id was read.
    return (userId: string): Person | undefined => {
      const profile = profiles.get(userId);
      if (!profile) return;
      const { username, displayName, avatarUrl } = profile;
      return { userId, username, displayName, avatarUrl };
    };
  }

  async function view(userId: string, groupId: string, client: GroupClient, tx?: Database): Promise<Group> {
    const group = (await client.group(groupId)).rows[0];
    const members = await client.members(groupId);
    const role = members.find(member => member.userId === userId)?.role;
    if (!group || !role) throw refuse('GROUP_NOT_FOUND');
    const staff = role !== 'member';
    const invitations = staff ? (await client.invitations(groupId)).rows : [];
    const person = await people([...members, ...invitations].map(row => row.userId), tx);
    const { id, name, icon, color, timeZone, ownerUserId, inviteCode, inviteExpiresAt, inviteLive } = group;
    return {
      id, name, icon, color, timeZone, ownerUserId, maxMembers: GROUP_SIZE,
      members: members.flatMap(member => {
        const found = person(member.userId);
        return found ? [{ ...found, joinedAt: member.joinedAt.toISOString(), role: member.role }] : [];
      }),
      inviteLink: staff && inviteCode && inviteLive ? { code: inviteCode, expiresAt: inviteExpiresAt!.toISOString() } : null,
      invitations: invitations.flatMap(row => {
        const found = person(row.userId);
        return found ? [{ person: found, createdAt: row.createdAt.toISOString() }] : [];
      }),
    };
  }

  /** A transaction that tells everyone concerned once it has committed, if anything changed. */
  async function announced<R>(groupId: string,
    work: (client: GroupClient, tx: Database, changed: Locked['changed'], later: Locked['later']) => Promise<R>) {
    const after: After[] = [];
    let audience: string[] = [];
    let also: string[] | undefined;
    const result = await repo.transaction(async (client, tx) => {
      const value = await work(client, tx, (...ids) => { also = ids; }, run => after.push(run));
      if (also) audience = [...new Set([...(await client.members(groupId)).map(member => member.userId), ...also])];
      return value;
    });
    if (also) notify(audience, groupId);
    for (const run of after) await run();
    return result;
  }

  /** Locks the group, then reads who the caller is. Strangers and unknown ids look the same. */
  function asMember<R>(userId: string, groupId: string, command: GroupCommand, work: (locked: Locked) => Promise<R>) {
    return announced(groupId, async (client, tx, changed, later) => {
      const group = (await client.lockGroup(groupId)).rows[0];
      const members = await client.members(groupId);
      const role = members.find(member => member.userId === userId)?.role;
      if (!group || !role) throw refuse('GROUP_NOT_FOUND');
      check(canInGroup(role, command));
      return work({ client, tx, group, members, role, changed, later });
    });
  }

  function memberOf(members: MemberRow[], userId: string) {
    const target = members.find(member => member.userId === userId);
    if (!target) throw refuse('MEMBER_NOT_FOUND');
    return target;
  }

  async function list(userId: string): Promise<GroupsResponse> {
    const groups = (await repo.myGroups(userId)).rows.map(({ joinedAt: _, ...group }) => group);
    const invitations = (await repo.myInvitations(userId)).rows;
    const person = await people(invitations.flatMap(row => row.invitedBy ?? []));
    return { ok: true, groups, invitations: invitations.map(({ invitedBy, createdAt, ...group }) =>
      ({ group, invitedBy: invitedBy ? person(invitedBy) ?? null : null, createdAt: createdAt.toISOString() })) };
  }

  /** The members, for someone who is one of them. */
  async function requireMember(groupId: string, userId: string, tx?: Database) {
    const members = await (tx ? repo.within(tx) : repo).members(groupId);
    if (!members.some(member => member.userId === userId)) throw refuse('GROUP_NOT_FOUND');
    return members;
  }

  async function syncRoom(client: GroupClient, tx: Database, groupId: string) {
    const { name, ownerUserId } = (await client.group(groupId)).rows[0];
    return room.sync({ id: groupId, name, ownerUserId }, tx);
  }

  const read = async (userId: string, groupId: string) => ({ ok: true, group: await view(userId, groupId, repo) });

  function create(userId: string, input: CreateGroupPayload) {
    return repo.transaction(async (client, tx) => {
      const zone = await identity.timeZone(userId, tx) ?? 'UTC';
      const { id } = (await client.insertGroup(userId, input.name, input.icon, input.color, zone)).rows[0];
      await client.addMember(id, userId);
      return { ok: true, group: await view(userId, id, client, tx) };
    });
  }

  function edit(userId: string, groupId: string, { name, icon, color }: z.infer<typeof updateGroupSchema>) {
    return asMember(userId, groupId, 'edit', async ({ client, tx, changed, later }) => {
      if ((await client.update(groupId, name ?? null, icon ?? null, color ?? null)).rowCount) {
        changed();
        later(await syncRoom(client, tx, groupId));
      }
      return { ok: true, group: await view(userId, groupId, client, tx) };
    });
  }

  function setRole(userId: string, groupId: string, targetId: string, next: 'member' | 'moderator') {
    return asMember(userId, groupId, 'set-role', async ({ client, tx, members, role, changed }) => {
      const target = memberOf(members, targetId);
      check(canInGroup(role, 'set-role', target.role));
      if (target.role !== next) {
        await client.setRole(groupId, targetId, next);
        changed();
      }
      return { ok: true, group: await view(userId, groupId, client, tx) };
    });
  }

  function remove(userId: string, groupId: string, targetId: string) {
    return asMember(userId, groupId, 'remove', async ({ client, tx, members, role, changed, later }) => {
      check(canInGroup(role, 'remove', memberOf(members, targetId).role));
      await client.removeMember(groupId, targetId);
      // So that the person cannot walk back in.
      await client.clearLink(groupId);
      later(await room.memberLeft(groupId, targetId, tx));
      await clearNoteShares(groupId, targetId, tx);
      changed(targetId);
      return { ok: true };
    });
  }

  function handOver(userId: string, groupId: string, targetId: string) {
    return asMember(userId, groupId, 'hand-over', async ({ client, tx, members, changed, later }) => {
      memberOf(members, targetId);
      if (targetId !== userId) {
        await client.setOwner(groupId, targetId);
        later(await syncRoom(client, tx, groupId));
        changed();
      }
      return { ok: true, group: await view(userId, groupId, client, tx) };
    });
  }

  /** Read before the delete, which takes the challenges along; the result runs after the commit. */
  async function partnersOf(groupId: string, client: GroupClient) {
    const partners: { id: string; audience: string[] }[] = [];
    for (const { id } of (await client.challengePartners(groupId)).rows)
      partners.push({ id, audience: (await client.members(id)).map(member => member.userId) });
    return (without?: string) => {
      for (const { id, audience } of partners) notify(audience.filter(member => member !== without), id);
    };
  }

  function leave(userId: string, groupId: string) {
    return asMember(userId, groupId, 'leave', async ({ client, tx, members, role, changed, later }) => {
      const result = leaveResult({ isOwner: role === 'owner', memberCount: members.length });
      if (result === 'OWNER_MUST_HAND_OVER') throw refuse(result);
      if (result === 'leave') {
        await client.removeMember(groupId, userId);
        later(await room.memberLeft(groupId, userId, tx));
        await clearNoteShares(groupId, userId, tx);
        changed(userId);
      } else {
        // Before the delete, which takes the group off the room.
        later(await room.close(groupId, tx));
        const invited = (await client.invitations(groupId)).rows.map(row => row.userId);
        const tellPartners = await partnersOf(groupId, client);
        later(() => tellPartners());
        await clearNoteShares(groupId, userId, tx);
        await client.deleteGroup(groupId);
        changed(userId, ...invited);
      }
      return { ok: true };
    });
  }

  function makeLink(userId: string, groupId: string) {
    return asMember(userId, groupId, 'invite-link', async ({ client, changed }) => {
      const code = crypto.randomBytes(16).toString('base64url');
      const { expiresAt } = (await client.setLink(groupId, code)).rows[0];
      changed();
      return { ok: true, inviteLink: { code, expiresAt: expiresAt.toISOString() } };
    });
  }

  function withdrawLink(userId: string, groupId: string) {
    return asMember(userId, groupId, 'invite-link', async ({ client, changed }) => {
      if ((await client.clearLink(groupId)).rowCount) changed();
      return { ok: true };
    });
  }

  /** Resolves to whether the invitation is new. */
  async function invite(userId: string, groupId: string, username: string) {
    if (!allowInvite(userId)) throw new AppError('RATE_LIMITED');
    try {
      return await asMember(userId, groupId, 'invite', async ({ client, tx, members, changed }) => {
        const invited = await identity.findByUsername(username, tx);
        if (!invited) throw new AppError('USER_NOT_FOUND');
        if (members.some(member => member.userId === invited)) throw refuse('ALREADY_MEMBER');
        if ((await client.isInvited(groupId, invited)).rowCount) return false;
        if (members.length >= GROUP_SIZE) throw refuse('GROUP_FULL');
        await client.addInvitation(groupId, invited, userId);
        await recordEvents(tx, [{ type: 'group.invited', userId: invited, payload: { groupId } }]);
        changed(invited);
        return true;
      });
    } catch (error) {
      // The invited account was deleted while we were writing.
      if ((error as { code?: string }).code === '23503') throw new AppError('USER_NOT_FOUND');
      throw error;
    }
  }

  function endInvitation(userId: string, groupId: string, targetId: string) {
    const end = async (client: GroupClient, changed: Locked['changed']) => {
      if ((await client.removeInvitation(groupId, targetId)).rowCount) changed(targetId);
      return { ok: true };
    };
    if (targetId !== userId)
      return asMember(userId, groupId, 'take-back', ({ client, changed }) => end(client, changed));
    // Declining needs no membership, and repeating it says the same.
    return announced(groupId, async (client, _tx, changed) => {
      await client.lockGroup(groupId);
      return end(client, changed);
    });
  }

  async function entry(userId: string, groupId: string, code: string | undefined, client: GroupClient, group?: GroupRow) {
    const members = await client.members(groupId);
    const valid = code !== undefined && !!(await client.validCode(groupId, code)).rowCount;
    const decision = canEnter({
      isMember: members.some(member => member.userId === userId),
      isInvited: !!(await client.isInvited(groupId, userId)).rowCount,
      codeState: code === undefined ? 'none' : valid ? 'valid' : 'invalid',
      memberCount: members.length,
    });
    if (decision === 'GROUP_NOT_FOUND' || decision === 'INVITE_INVALID') throw refuse(decision);
    // Only a group that is there can have members, invitations or a valid code.
    return { decision, members, group: group! };
  }

  async function preview(userId: string, groupId: string, code?: string): Promise<GroupPreviewResponse> {
    const found = (await repo.group(groupId)).rows[0];
    const { decision, members, group } = await entry(userId, groupId, code, repo, found);
    const person = await people([group.ownerUserId]);
    const { id, name, icon, color, ownerUserId } = group;
    const owner = person(ownerUserId);
    if (!owner) throw refuse('GROUP_NOT_FOUND');
    return { ok: true, isMember: decision === 'member', isFull: members.length >= GROUP_SIZE,
      group: { id, name, icon, color, memberCount: members.length, ownerName: owner.displayName } };
  }

  function join(userId: string, groupId: string, code?: string) {
    return announced(groupId, async (client, tx, changed) => {
      const found = (await client.lockGroup(groupId)).rows[0];
      const { decision } = await entry(userId, groupId, code, client, found);
      if (decision === 'GROUP_FULL') throw refuse(decision);
      if (decision === 'enter') {
        await client.addMember(groupId, userId);
        await client.removeInvitation(groupId, userId);
        changed();
      }
      return { ok: true, group: await view(userId, groupId, client, tx) };
    });
  }

  /** For account deletion: hands over or deletes what the user owns, and takes them out of every group. */
  async function releaseUser(userId: string, tx: Database) {
    const client = repo.within(tx);
    const concerned = async () => (await client.concerned(userId)).rows.map(row => row.id);
    const locked = await concerned();
    await client.lockGroups(locked);
    if ((await concerned()).some(id => !locked.includes(id))) throw new Conflict();
    const after: { groupId: string; audience: string[] }[] = [];
    const rooms: After[] = [];
    for (const groupId of locked) {
      const group = (await client.group(groupId)).rows[0];
      let gone: string[] = [];
      if (group?.ownerUserId === userId) {
        const next = (await client.successor(groupId, userId)).rows[0];
        if (next) {
          await client.setOwner(groupId, next.userId);
          rooms.push(await syncRoom(client, tx, groupId));
        } else {
          rooms.push(await room.close(groupId, tx));
          gone = (await client.invitations(groupId)).rows.map(row => row.userId);
          const tellPartners = await partnersOf(groupId, client);
          rooms.push(() => tellPartners(userId));
          await client.deleteGroup(groupId);
        }
      }
      if ((await client.removeMember(groupId, userId)).rowCount)
        rooms.push(await room.memberLeft(groupId, userId, tx));
      await client.removeInvitation(groupId, userId);
      const audience = [...(await client.members(groupId)).map(member => member.userId), ...gone];
      after.push({ groupId, audience: audience.filter(id => id !== userId) });
    }
    return async () => {
      for (const { groupId, audience } of after) notify(audience, groupId);
      const results = await Promise.allSettled(rooms.map(async run => run()));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    };
  }

  async function exportUser(userId: string, tx: Database) {
    const client = repo.within(tx);
    return {
      memberships: (await client.myGroups(userId)).rows
        .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())
        .map(({ id, name, role, joinedAt }) => ({ id, name, role, joinedAt })),
      invitations: (await client.myInvitations(userId)).rows
        .map(({ id, name, createdAt }) => ({ groupId: id, name, createdAt })),
    };
  }

  return { list, read, create, edit, setRole, remove, handOver, leave, makeLink, withdrawLink,
    invite, endInvitation, preview, join, releaseUser, exportUser, requireMember, asMember, announced };
}
export type GroupService = ReturnType<typeof createGroupService>;
