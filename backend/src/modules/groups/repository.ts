import type { GroupColor, GroupIcon } from '@nexus/contracts';
import { transactional, type Database, type Pool } from '../../platform/db.ts';

export type GroupRow = {
  id: string; name: string; icon: GroupIcon; color: GroupColor; timeZone: string; ownerUserId: string;
  inviteCode: string | null; inviteExpiresAt: Date | null; inviteLive: boolean | null;
};
export type MemberRow = { userId: string; joinedAt: Date; role: 'owner' | 'moderator' | 'member' };
type Brief = { id: string; name: string; icon: GroupIcon; color: GroupColor; memberCount: number };

const group = `SELECT id,name,icon,color,time_zone AS "timeZone",owner_user_id AS "ownerUserId",
  invite_code AS "inviteCode",invite_expires_at AS "inviteExpiresAt",
  invite_expires_at>clock_timestamp() AS "inviteLive" FROM study_groups WHERE id=$1`;
const brief = `g.id,g.name,g.icon,g.color,
  (SELECT count(*)::int FROM group_members c WHERE c.group_id=g.id) AS "memberCount"`;

function methods(db: Database) {
  return {
    group(groupId: string) {
      return db.query<GroupRow>(group, [groupId]);
    },
    // Every change of members, owner, link or invitations takes this lock first.
    lockGroup(groupId: string) {
      return db.query<GroupRow>(group + ' FOR NO KEY UPDATE', [groupId]);
    },
    lockGroups(groupIds: string[]) {
      return db.query('SELECT 1 FROM study_groups WHERE id=ANY($1) ORDER BY id FOR NO KEY UPDATE', [groupIds]);
    },
    validCode(groupId: string, code: string) {
      return db.query('SELECT 1 FROM study_groups WHERE id=$1 AND invite_code=$2 AND invite_expires_at>clock_timestamp()',
        [groupId, code]);
    },
    async members(groupId: string) {
      return (await db.query<MemberRow>(
        `SELECT m.user_id AS "userId",m.joined_at AS "joinedAt",
           CASE WHEN m.user_id=g.owner_user_id THEN 'owner' ELSE m.role END AS role
         FROM group_members m JOIN study_groups g ON g.id=m.group_id WHERE m.group_id=$1
         ORDER BY m.joined_at,m.user_id`, [groupId])).rows;
    },
    isMember(groupId: string, userId: string) {
      return db.query('SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2', [groupId, userId]);
    },
    myGroups(userId: string) {
      return db.query<Brief & { role: MemberRow['role']; joinedAt: Date }>(
        `SELECT ${brief},m.joined_at AS "joinedAt",
           CASE WHEN g.owner_user_id=m.user_id THEN 'owner' ELSE m.role END AS role
         FROM group_members m JOIN study_groups g ON g.id=m.group_id WHERE m.user_id=$1
         ORDER BY g.name,g.created_at,g.id`, [userId]);
    },
    myInvitations(userId: string) {
      return db.query<Brief & { invitedBy: string | null; createdAt: Date }>(
        `SELECT ${brief},i.invited_by AS "invitedBy",i.created_at AS "createdAt"
         FROM group_invitations i JOIN study_groups g ON g.id=i.group_id WHERE i.user_id=$1
         ORDER BY i.created_at,g.id`, [userId]);
    },
    invitations(groupId: string) {
      return db.query<{ userId: string; createdAt: Date }>(
        `SELECT user_id AS "userId",created_at AS "createdAt" FROM group_invitations
         WHERE group_id=$1 ORDER BY created_at,user_id`, [groupId]);
    },
    places(userId: string, groupIds: string[]) {
      return db.query<{ id: string; name: string; icon: GroupIcon; color: GroupColor; isMember: boolean }>(
        `SELECT g.id,g.name,g.icon,g.color,m.user_id IS NOT NULL AS "isMember" FROM study_groups g
         LEFT JOIN group_members m ON m.group_id=g.id AND m.user_id=$1
         WHERE g.id=ANY($2) AND (m.user_id IS NOT NULL
           OR EXISTS (SELECT 1 FROM group_invitations i WHERE i.group_id=g.id AND i.user_id=$1))`, [userId, groupIds]);
    },
    inviter(groupId: string, userId: string) {
      return db.query<{ invitedBy: string | null }>(
        'SELECT invited_by AS "invitedBy" FROM group_invitations WHERE group_id=$1 AND user_id=$2', [groupId, userId]);
    },
    isInvited(groupId: string, userId: string) {
      return db.query('SELECT 1 FROM group_invitations WHERE group_id=$1 AND user_id=$2', [groupId, userId]);
    },
    concerned(userId: string) {
      return db.query<{ id: string }>(
        `SELECT group_id AS id FROM group_members WHERE user_id=$1
         UNION SELECT group_id FROM group_invitations WHERE user_id=$1`, [userId]);
    },
    belongsAnywhere(userId: string) {
      return db.query('SELECT 1 FROM group_members WHERE user_id=$1 LIMIT 1', [userId]);
    },
    successor(groupId: string, leaving: string) {
      return db.query<{ userId: string }>(
        `SELECT user_id AS "userId" FROM group_members WHERE group_id=$1 AND user_id<>$2
         ORDER BY role='moderator' DESC,joined_at,user_id LIMIT 1`, [groupId, leaving]);
    },
    insertGroup(ownerId: string, name: string, icon: string, color: string, zone: string) {
      return db.query<{ id: string }>(
        'INSERT INTO study_groups(owner_user_id,name,icon,color,time_zone) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [ownerId, name, icon, color, zone]);
    },
    update(groupId: string, name: string | null, icon: string | null, color: string | null) {
      return db.query(
        `UPDATE study_groups SET name=COALESCE($2,name),icon=COALESCE($3,icon),color=COALESCE($4,color)
         WHERE id=$1 AND (name,icon,color) IS DISTINCT FROM (COALESCE($2,name),COALESCE($3,icon),COALESCE($4,color))`,
        [groupId, name, icon, color]);
    },
    async setOwner(groupId: string, userId: string) {
      await db.query('UPDATE study_groups SET owner_user_id=$2 WHERE id=$1', [groupId, userId]);
      await db.query("UPDATE group_members SET role='member' WHERE group_id=$1 AND user_id=$2", [groupId, userId]);
    },
    setRole(groupId: string, userId: string, role: 'member' | 'moderator') {
      return db.query('UPDATE group_members SET role=$3 WHERE group_id=$1 AND user_id=$2', [groupId, userId, role]);
    },
    addMember(groupId: string, userId: string) {
      return db.query('INSERT INTO group_members(group_id,user_id) VALUES($1,$2)', [groupId, userId]);
    },
    removeMember(groupId: string, userId: string) {
      return db.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [groupId, userId]);
    },
    deleteGroup(groupId: string) {
      return db.query('DELETE FROM study_groups WHERE id=$1', [groupId]);
    },
    setLink(groupId: string, code: string) {
      return db.query<{ expiresAt: Date }>(
        `UPDATE study_groups SET invite_code=$2,invite_expires_at=clock_timestamp()+interval '7 days'
         WHERE id=$1 RETURNING invite_expires_at AS "expiresAt"`, [groupId, code]);
    },
    clearLink(groupId: string) {
      return db.query('UPDATE study_groups SET invite_code=NULL,invite_expires_at=NULL WHERE id=$1 AND invite_code IS NOT NULL',
        [groupId]);
    },
    addInvitation(groupId: string, userId: string, invitedBy: string) {
      return db.query('INSERT INTO group_invitations(group_id,user_id,invited_by) VALUES($1,$2,$3)',
        [groupId, userId, invitedBy]);
    },
    removeInvitation(groupId: string, userId: string) {
      return db.query('DELETE FROM group_invitations WHERE group_id=$1 AND user_id=$2', [groupId, userId]);
    },
  };
}
export function createGroupRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type GroupRepository = ReturnType<typeof createGroupRepository>;
export type GroupClient = ReturnType<typeof methods>;
