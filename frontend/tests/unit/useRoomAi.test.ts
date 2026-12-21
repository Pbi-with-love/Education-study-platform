import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TypedSocket } from '../../src/types/socket';
import { useRoomAi } from '../../src/features/study-room/hooks/useRoomAi';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureUser } from '../helpers/fixtures';

describe('hooks/useRoomAi', () => {
  it('sends room/private AI prompts, receives AI responses, and cleans up listeners', () => {
    const fakeSocket = createFakeSocket();
    const { result, unmount } = renderHook(() =>
      useRoomAi({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        sessionId: 'session-1',
        currentUser: fixtureUser,
        centerTab: 'room-ai',
      }),
    );

    expect(fakeSocket.totalListenerCount()).toBe(2);

    act(() => {
      result.current.setRoomAiInput('   ');
      result.current.setPrivateAiInput('   ');
    });
    act(() => {
      result.current.handleRoomAiSend();
      result.current.handlePrivateAiSend();
    });
    expect(fakeSocket.emitted).toHaveLength(0);

    act(() => {
      result.current.setRoomAiInput('Summarize Dijkstra');
    });
    act(() => {
      result.current.handleRoomAiSend();
    });
    expect(fakeSocket.emitted[0]).toEqual({
      event: 'ai:room:ask',
      args: [{ roomId: 'room-1', sessionId: 'session-1', body: 'Summarize Dijkstra' }],
    });
    expect(result.current.roomAiInput).toBe('');

    act(() => {
      result.current.setPrivateAiInput('Explain relaxation');
    });
    act(() => {
      result.current.handlePrivateAiSend();
    });
    expect(result.current.privateAiMessages).toHaveLength(1);
    expect(result.current.privateAiMessages[0].isQuestion).toBe(true);
    expect(fakeSocket.emitted[1]).toEqual({
      event: 'ai:private:ask',
      args: [{ body: 'Explain relaxation' }],
    });

    act(() => {
      fakeSocket.trigger('ai:room:new', {
        id: 'ai-1',
        body: 'Dijkstra uses a min-heap.',
        createdAt: '2026-12-20T10:00:00.000Z',
        senderName: 'NexusAI',
        senderAvatarUrl: null,
      });
      fakeSocket.trigger('ai:private:new', {
        id: 'priv-1',
        body: 'Relaxation updates shorter paths.',
        createdAt: '2026-12-20T10:01:00.000Z',
      });
    });

    expect(result.current.roomAiMessages).toHaveLength(1);
    expect(result.current.privateAiMessages).toHaveLength(2);

    act(() => {
      result.current.resetAiMessages();
    });
    expect(result.current.roomAiMessages).toHaveLength(0);
    expect(result.current.privateAiMessages).toHaveLength(0);

    unmount();
    expect(fakeSocket.totalListenerCount()).toBe(0);
  });
});
