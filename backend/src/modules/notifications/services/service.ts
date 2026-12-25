import type { Notification, NotificationType } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { Database } from '../../../platform/db.ts';
import type { createEmitToUsers } from '../../../platform/socket.ts';
import type { Groups } from '../../groups/index.ts';
import type { Identity } from '../../identity/index.ts';
import type { Rooms } from '../../rooms/index.ts';
import { settingsFor } from '../policies/policy.ts';
import type { NewRow, NotificationRepository, Row } from '../repositories/repository.ts';

export type NotificationPorts = {
  identity: Pick<Identity, 'publicProfiles' | 'notificationSettings' | 'saveNotificationSettings' | 'suspendedIds'>;
  rooms: Pick<Rooms, 'placesFor' | 'groupIdOf' | 'bannedAmong'>;
  groups: Pick<Groups, 'placesFor' | 'members' | 'inviter'>;
  emitToUsers: ReturnType<typeof createEmitToUsers>;
};
const PAGE = 20;

export function createNotificationService({ repo, identity, rooms, groups, emitToUsers }:
NotificationPorts & { repo: NotificationRepository }) {
  /** Names are read now, so someone who is out of a place never learns its later name. */
  async function hydrate(userId: string, rows: Row[], tx?: Database): Promise<Notification[]> {
    const ids = (key: 'actorId' | 'roomId' | 'groupId') => [...new Set(rows.flatMap(row => row[key] ?? []))];
    const profiles = await identity.publicProfiles(ids('actorId'), tx);
    const roomPlaces = await rooms.placesFor(userId, ids('roomId'), tx);
    const groupPlaces = await groups.placesFor(userId, ids('groupId'), tx);
    return rows.map(row => {
      const actor = row.actorId ? profiles.get(row.actorId) : undefined;
      const group = row.groupId ? groupPlaces.get(row.groupId) : undefined;
      return {
        id: row.id, type: row.type, createdAt: row.createdAt.toISOString(), isRead: row.isRead,
        actor: actor ? { userId: row.actorId!, username: actor.username, displayName: actor.displayName,
          avatarUrl: actor.avatarUrl } : null,
        room: (row.roomId && roomPlaces.get(row.roomId)) || null,
        group: group ? { id: group.id, name: group.name, icon: group.icon, color: group.color } : null,
        messageId: row.messageId, questionId: row.questionId, noteId: row.noteId, boardQuestionId: row.boardQuestionId,
      };
    });
  }

  // The events job owns the transaction. Only deliver rows still present after it commits.
  const pending = new Map<string, () => void>();
  async function deliverBoard() {
    if (!pending.size) return;
    const ids = [...pending.keys()];
    const saved = await repo.committed(ids);
    for (const id of ids) {
      const send = pending.get(id);
      pending.delete(id);
      if (saved.has(id)) send?.();
    }
  }

  /** Stores it for those who want this type, and sends the rows that are new. */
  async function create(tx: Database, userIds: string[], n: NewRow, quietMinutes: number | null = null) {
    const saved = await identity.notificationSettings(userIds, tx);
    const suspended = await identity.suspendedIds(userIds, tx);
    const wanted = userIds.filter(id => !suspended.has(id) && settingsFor(saved.get(id))[n.type]).sort();
    if (!wanted.length) return;
    const client = repo.within(tx);
    if (quietMinutes !== null) await client.lockUsers(wanted);
    const rows = await client.insert(wanted, n, quietMinutes);
    if (!rows.length) return;
    const unread = await client.unread(rows.map(row => row.userId));
    const out = [];
    for (const { userId, ...row } of rows) out.push({ userId, notification: (await hydrate(userId, [row], tx))[0] });
    // Last, so that a failure above sends nothing.
    for (const { userId, notification } of out) {
      const send = () => emitToUsers([userId], 'notification:new', { notification, unread: unread.get(userId) ?? 0 });
      if (notification.boardQuestionId) pending.set(notification.id,send);
      else send();
    }
  }

  const unreadOf = async (userId: string) => (await repo.unread([userId])).get(userId) ?? 0;

  async function list(userId: string, before?: string) {
    if (before && !(await repo.owns(userId, before)).rowCount) throw new AppError('INVALID_INPUT');
    const rows = await repo.page(userId, PAGE + 1, before);
    return { ok: true, notifications: await hydrate(userId, rows.slice(0, PAGE)), hasMore: rows.length > PAGE,
      unread: await unreadOf(userId) };
  }

  /** `ids` null means all. */
  async function read(userId: string, ids: string[] | null) {
    const changed = (await repo.markRead(userId, ids)).rowCount;
    const unread = await unreadOf(userId);
    if (changed) emitToUsers([userId], 'notification:read', { unread });
    return { ok: true, unread };
  }

  async function settings(userId: string, tx?: Database) {
    return settingsFor((await identity.notificationSettings([userId], tx)).get(userId));
  }

  async function saveSettings(userId: string, partial: Partial<Record<NotificationType, boolean>>) {
    if (Object.keys(partial).length) await identity.saveNotificationSettings(userId, partial);
    return { ok: true, settings: await settings(userId) };
  }

  async function exportData(userId: string, tx: Database) {
    return { items: await repo.within(tx).ownData(userId), settings: await settings(userId, tx) };
  }

  return {
    deliverBoard, create, list, read, saveSettings, exportData,
    settings: async (userId: string) => ({ ok: true, settings: await settings(userId) }),
  };
}
export type NotificationService = ReturnType<typeof createNotificationService>;
