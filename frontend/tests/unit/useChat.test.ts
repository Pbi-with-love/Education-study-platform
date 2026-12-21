import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TypedSocket } from '../../src/types/socket';
import { useChat } from '../../src/features/study-room/hooks/useChat';
import { createFakeSocket } from '../helpers/fake-socket';

describe('hooks/useChat', () => {
  it('ignores empty/whitespace input and emits chat:send with or without context prefix', () => {
    const fakeSocket = createFakeSocket();
    const { result, unmount } = renderHook(() =>
      useChat({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        sessionId: 'session-1',
        currentUserId: 'user-1',
      }),
    );

    act(() => {
      result.current.setChatInput('   ');
    });
    act(() => {
      result.current.handleSendMessage();
    });
    expect(fakeSocket.emitted).toHaveLength(0);

    act(() => {
      result.current.setChatInput('Hello world');
    });
    act(() => {
      result.current.handleSendMessage();
    });
    expect(fakeSocket.emitted[0]).toEqual({
      event: 'chat:send',
      args: [{ roomId: 'room-1', sessionId: 'session-1', body: 'Hello world' }],
    });
    expect(result.current.chatInput).toBe('');

    act(() => {
      result.current.setChatContext('💡');
      result.current.setChatInput('Try BFS');
    });
    act(() => {
      result.current.handleSendMessage();
    });
    expect(fakeSocket.emitted[1]).toEqual({
      event: 'chat:send',
      args: [{ roomId: 'room-1', sessionId: 'session-1', body: '💡 Try BFS' }],
    });

    unmount();
    expect(fakeSocket.totalListenerCount()).toBe(0);
  });

  it('appends chat:new and handles reaction:new, reaction:removed, and toggle', () => {
    const fakeSocket = createFakeSocket();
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
        id: 'msg-1',
        body: 'Hi',
        messageType: 'text',
        createdAt: '2026-12-20T10:00:00.000Z',
        senderUserId: 'user-2',
        senderName: 'Maya',
        senderAvatarUrl: null,
      });
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0].id).toBe('msg-1');

    act(() => {
      result.current.handleReaction('msg-1', '👍');
    });
    expect(fakeSocket.emitted[0]).toEqual({
      event: 'reaction:send',
      args: [{ roomId: 'room-1', messageId: 'msg-1', reaction: '👍' }],
    });

    act(() => {
      fakeSocket.trigger('reaction:new', {
        roomId: 'room-1',
        messageId: 'msg-1',
        reaction: '👍',
        userId: 'user-1',
        username: 'alex',
      });
    });
    expect(result.current.reactions['msg-1']).toHaveLength(1);

    act(() => {
      result.current.handleReaction('msg-1', '👍');
    });
    expect(fakeSocket.emitted[1]).toEqual({
      event: 'reaction:remove',
      args: [{ roomId: 'room-1', messageId: 'msg-1', reaction: '👍' }],
    });

    act(() => {
      fakeSocket.trigger('reaction:removed', {
        roomId: 'room-1',
        messageId: 'msg-1',
        reaction: '👍',
        userId: 'user-1',
      });
    });
    expect(result.current.reactions['msg-1']).toHaveLength(0);
  });
});
