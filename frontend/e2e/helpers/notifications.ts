import type { Notification } from '@nexus/contracts';
import type { FakeSocketIoController } from './fake-socket-io';

let seq = 0;

export function makeE2eNotification(overrides: Partial<Notification> = {}): Notification {
  seq += 1;
  return {
    id: overrides.id ?? `e2e-notif-${seq}`,
    type: overrides.type ?? 'mention',
    createdAt: overrides.createdAt ?? new Date(Date.now() - 5 * 60_000).toISOString(),
    isRead: overrides.isRead ?? false,
    actor:
      overrides.actor !== undefined
        ? overrides.actor
        : {
            userId: 'user-2',
            username: 'sam',
            displayName: 'Sam Rivera',
            avatarUrl: null,
          },
    room:
      overrides.room !== undefined
        ? overrides.room
        : {
            id: 'room-1',
            slug: 'dsa-graph-sprint',
            title: 'DSA Graph Sprint',
          },
    group: overrides.group !== undefined ? overrides.group : null,
    messageId: overrides.messageId ?? null,
    questionId: overrides.questionId ?? null,
    noteId: overrides.noteId ?? null,
    boardQuestionId: overrides.boardQuestionId ?? null,
  };
}

export function sendNotificationNew(
  socket: FakeSocketIoController,
  notification: Notification,
  unread: number,
): void {
  socket.emit('notification:new', { notification, unread }, 'live');
}

export function sendNotificationRead(socket: FakeSocketIoController, unread: number): void {
  socket.emit('notification:read', { unread }, 'live');
}
