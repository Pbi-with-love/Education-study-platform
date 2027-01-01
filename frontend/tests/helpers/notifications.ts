import { act, waitFor } from '@testing-library/react';
import type { Notification, NotificationType } from '@nexus/contracts';
import { expect } from 'vitest';
import type { FakeSocket, FakeSocketPool } from './fake-socket';

export const defaultNotificationSettings: Record<NotificationType, boolean> = {
  mention: true,
  question_answered: true,
  answer_accepted: true,
  group_session_started: true,
  group_invited: true,
  note_public_asked: true,
  board_question_answered: true,
};

let seq = 0;

export function makeNotification(overrides: Partial<Notification> = {}): Notification {
  seq += 1;
  return {
    id: overrides.id ?? `notif-${seq}`,
    type: overrides.type ?? 'mention',
    createdAt: overrides.createdAt ?? '2026-12-25T06:00:00.000Z',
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

export function waitForNotificationSocket(pool: FakeSocketPool): Promise<FakeSocket> {
  return waitFor(() => {
    const socket = pool.live;
    expect(socket.connected).toBe(true);
    expect(socket.listenerCount('notification:new')).toBeGreaterThan(0);
    return socket;
  });
}

export async function emitNotificationNew(
  socket: FakeSocket,
  notification: Notification,
  unread: number,
): Promise<void> {
  await act(async () => {
    socket.trigger('notification:new', { notification, unread });
  });
}

export async function emitNotificationRead(socket: FakeSocket, unread: number): Promise<void> {
  await act(async () => {
    socket.trigger('notification:read', { unread });
  });
}
