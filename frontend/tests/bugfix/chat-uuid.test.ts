import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TypedSocket } from '../../src/types/socket';
import { useChat } from '../../src/features/study-room/hooks/useChat';
import { createFakeSocket } from '../helpers/fake-socket';

describe('bugfix/chat-uuid', () => {
  it('emits reaction:send with the uuid from chat:new and stores reaction:new under that uuid', () => {
    const fakeSocket = createFakeSocket();
    const uuid = '3f1c7a90-4b2e-4f1a-8c3d-9e2b1a0c4d5e';

    const { result } = renderHook(() =>
      useChat({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        sessionId: 'session-1',
        currentUserId: 'user-1',
      }),
    );

    act(() => {
      fakeSocket.trigger('chat:new', {
        id: uuid,
        roomId: 'room-1',
        sessionId: 'session-1',
        body: 'UUID message body',
        messageType: 'text',
        createdAt: '2026-12-20T10:00:00.000Z',
        senderUserId: 'user-2',
        senderName: 'Maya Chen',
        senderAvatarUrl: null,
      });
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0].id).toBe(uuid);

    act(() => {
      result.current.handleReaction(uuid, '👍');
    });

    expect(fakeSocket.emitted).toContainEqual({
      event: 'reaction:send',
      args: [{ roomId: 'room-1', messageId: uuid, reaction: '👍' }],
    });

    act(() => {
      fakeSocket.trigger('reaction:new', {
        roomId: 'room-1',
        messageId: uuid,
        reaction: '👍',
        userId: 'user-1',
        username: 'alexrivera',
      });
    });

    expect(result.current.reactions[uuid]).toEqual([
      { reaction: '👍', userId: 'user-1', username: 'alexrivera' },
    ]);
  });
});
