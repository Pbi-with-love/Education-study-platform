import crypto from 'node:crypto';
import type { GroupChallenge, GroupChallengeResponse, GroupWeek } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { Database } from '../../../platform/db.ts';
import { canInGroup, challengeState, countedMinutes, type GroupCommand } from '../policies/policy.ts';
import type { ChallengeRow, GroupClient, GroupRepository } from '../repositories/repository.ts';
import type { createGroupService } from './service.ts';

const errors: Record<string, [string, number]> = {
  CHALLENGE_INVALID: ['This challenge code is not valid.', 403],
  CHALLENGE_RUNNING: ['Your group is already in a challenge.', 409],
  INVALID_STATE: ['No challenge is running.', 409],
  INVALID_TARGET: ['You cannot do this to the owner, another moderator or yourself.', 403],
  GROUP_NOT_FOUND: ['Group not found.', 404],
  NOT_OWNER: ['Only the owner can do this.', 403],
};
const refuse = (code: 'CHALLENGE_INVALID' | 'CHALLENGE_RUNNING' | 'INVALID_STATE' | 'INVALID_TARGET' | 'GROUP_NOT_FOUND' | 'NOT_OWNER') =>
  new AppError(code, ...errors[code]);
const SHOWN_AFTER = 7 * 24 * 60 * 60_000;

/** The measured focus of a group whose cycles ended in [from, to]. */
export type GroupFocus = (groupId: string, from: Date, to: Date, tx?: Database) =>
  Promise<{ startedAt: Date; endedAt: Date; seconds: number }[]>;

type Deps = {
  repo: GroupRepository;
  groups: Pick<ReturnType<typeof createGroupService>, 'asMember' | 'announced' | 'requireMember'>;
  groupFocus: GroupFocus;
  notify: (userIds: string[], groupId: string) => void;
  now?: () => Date;
};

export function createChallengeService({ repo, groups, groupFocus, notify, now = () => new Date() }: Deps) {
  async function ownerOf(userId: string, groupId: string, command: GroupCommand, client: GroupClient) {
    const role = (await client.members(groupId)).find(member => member.userId === userId)?.role;
    if (!role) throw refuse('GROUP_NOT_FOUND');
    if (canInGroup(role, command)) throw refuse('NOT_OWNER');
  }

  async function running(client: GroupClient, groupId: string) {
    const latest = (await client.latestChallenge(groupId)).rows[0];
    return latest && challengeState(latest, now()).state === 'running' ? latest : undefined;
  }

  async function week(groupId: string, client: GroupClient, tx?: Database): Promise<GroupWeek> {
    const bounds = (await client.weekOf(groupId, now())).rows[0];
    // Deleted since the members were read.
    if (!bounds) throw refuse('GROUP_NOT_FOUND');
    const { startsAt, endsAt, timeZone, goalMinutes } = bounds;
    // A cycle that ends exactly on the end belongs to the next week.
    const seconds = (await groupFocus(groupId, startsAt, endsAt, tx))
      .reduce((sum, cycle) => cycle.endedAt < endsAt ? sum + cycle.seconds : sum, 0);
    return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), timeZone,
      minutes: Math.round(seconds / 60), goalMinutes };
  }

  async function view(groupId: string, row: ChallengeRow | undefined, client: GroupClient, tx?: Database):
    Promise<GroupChallenge | null> {
    const at = now();
    if (!row || at.getTime() >= (row.stoppedAt ?? row.endsAt).getTime() + SHOWN_AFTER) return null;
    const otherId = row.challengerGroupId === groupId ? row.opponentGroupId : row.challengerGroupId;
    const other = (await client.group(otherId)).rows[0];
    // Deleted since the challenge was read.
    if (!other) return null;
    const { startsAt, endsAt } = row;
    const { state, asOf } = challengeState(row, at);
    const ours = await groupFocus(groupId, startsAt, endsAt, tx);
    const us = countedMinutes(ours, startsAt, asOf);
    const them = countedMinutes(await groupFocus(otherId, startsAt, endsAt, tx), startsAt, asOf);
    return {
      startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), state, asOf: asOf.toISOString(),
      us: { minutes: us }, them: { name: other.name, icon: other.icon, color: other.color, minutes: them },
      ourMinutesNow: state === 'running' ? countedMinutes(ours, startsAt, at < endsAt ? at : endsAt) : null,
      outcome: state !== 'ended' ? null : us > them ? 'won' : us < them ? 'lost' : 'tie',
    };
  }

  async function readWeek(userId: string, groupId: string) {
    await groups.requireMember(groupId, userId);
    return { ok: true, week: await week(groupId, repo) };
  }

  function setGoal(userId: string, groupId: string, minutes: number | null) {
    return groups.asMember(userId, groupId, 'weekly-goal', async ({ client, tx, changed }) => {
      if ((await client.setWeeklyGoal(groupId, minutes)).rowCount) changed();
      return { ok: true, week: await week(groupId, client, tx) };
    });
  }

  async function read(userId: string, groupId: string): Promise<GroupChallengeResponse> {
    const members = await groups.requireMember(groupId, userId);
    const owner = members.some(member => member.userId === userId && member.role === 'owner');
    const link = owner ? (await repo.challengeLink(groupId)).rows[0] : undefined;
    return { ok: true, challenge: await view(groupId, (await repo.latestChallenge(groupId)).rows[0], repo),
      link: link ? { code: link.code, expiresAt: link.expiresAt.toISOString() } : null };
  }

  function makeLink(userId: string, groupId: string) {
    return groups.asMember(userId, groupId, 'challenge', async ({ client, changed }) => {
      if (await running(client, groupId)) throw refuse('CHALLENGE_RUNNING');
      const code = crypto.randomBytes(16).toString('base64url');
      const { expiresAt } = (await client.setChallengeLink(groupId, code)).rows[0];
      changed();
      return { ok: true, link: { code, expiresAt: expiresAt.toISOString() } };
    });
  }

  function withdrawLink(userId: string, groupId: string) {
    return groups.asMember(userId, groupId, 'challenge', async ({ client, changed }) => {
      if ((await client.clearChallengeLinks([groupId])).rowCount) changed();
      return { ok: true };
    });
  }

  /** The group that made the code, if it is one this group may accept. */
  async function challengerOf(client: GroupClient, groupId: string, code: string) {
    const id = (await client.challenger(code)).rows[0]?.id;
    if (!id) throw refuse('CHALLENGE_INVALID');
    if (id === groupId) throw refuse('INVALID_TARGET');
    return id;
  }

  async function preview(userId: string, groupId: string, code: string) {
    await ownerOf(userId, groupId, 'challenge', repo);
    if (await running(repo, groupId)) throw refuse('CHALLENGE_RUNNING');
    const from = (await repo.group(await challengerOf(repo, groupId, code))).rows[0];
    if (!from) throw refuse('CHALLENGE_INVALID');
    const { name, icon, color } = from;
    return { ok: true, from: { name, icon, color } };
  }

  function accept(userId: string, groupId: string, code: string) {
    return groups.announced(groupId, async (client, tx, changed, later) => {
      const found = (await client.challenger(code)).rows[0]?.id;
      // Both rows in one order, then everything is read again.
      await client.lockGroups(found ? [groupId, found] : [groupId]);
      await ownerOf(userId, groupId, 'challenge', client);
      if (await running(client, groupId)) throw refuse('CHALLENGE_RUNNING');
      const challengerId = await challengerOf(client, groupId, code);
      // A code made between the look and the lock belongs to a group that is not locked.
      if (challengerId !== found || await running(client, challengerId)) throw refuse('CHALLENGE_INVALID');
      await client.insertChallenge(challengerId, groupId);
      await client.clearChallengeLinks([groupId, challengerId]);
      changed();
      const others = (await client.members(challengerId)).map(member => member.userId);
      later(() => notify(others, challengerId));
      return { ok: true, challenge: await view(groupId, (await client.latestChallenge(groupId)).rows[0], client, tx) };
    });
  }

  function stop(userId: string, groupId: string) {
    return groups.asMember(userId, groupId, 'challenge', async ({ client, tx, changed, later }) => {
      const latest = await running(client, groupId);
      // The update says no if the other owner stopped it while we waited.
      if (!latest || now() >= latest.endsAt || !(await client.stopChallenge(latest.id)).rowCount)
        throw refuse('INVALID_STATE');
      changed();
      const otherId = latest.challengerGroupId === groupId ? latest.opponentGroupId : latest.challengerGroupId;
      const others = (await client.members(otherId)).map(member => member.userId);
      later(() => notify(others, otherId));
      return { ok: true, challenge: await view(groupId, (await client.latestChallenge(groupId)).rows[0], client, tx) };
    });
  }

  return { readWeek, setGoal, read, makeLink, withdrawLink, preview, accept, stop };
}
export type ChallengeService = ReturnType<typeof createChallengeService>;
