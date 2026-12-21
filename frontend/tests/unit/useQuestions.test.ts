import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TypedSocket } from '../../src/types/socket';
import { useQuestions } from '../../src/features/study-room/hooks/useQuestions';
import { createFakeSocket } from '../helpers/fake-socket';

describe('hooks/useQuestions', () => {
  it('submits, upvotes, receives updates, and cleans up listeners', () => {
    const fakeSocket = createFakeSocket();
    const { result, unmount } = renderHook(() =>
      useQuestions({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
      }),
    );

    expect(fakeSocket.totalListenerCount()).toBe(2);

    act(() => {
      result.current.setQuestionInput('   ');
    });
    act(() => {
      result.current.handleSubmitQuestion();
    });
    expect(fakeSocket.emitted).toHaveLength(0);

    act(() => {
      result.current.setIsAnonymousQ(true);
      result.current.setQuestionInput('How does BFS work?');
    });
    act(() => {
      result.current.handleSubmitQuestion();
    });
    expect(fakeSocket.emitted[0]).toEqual({
      event: 'question:ask',
      args: [{ roomId: 'room-1', body: 'How does BFS work?', isAnonymous: true }],
    });
    expect(result.current.questionInput).toBe('');

    act(() => {
      fakeSocket.trigger('question:new', {
        id: 'q-1',
        body: 'How does BFS work?',
        isAnonymous: true,
        senderName: 'Anonymous',
        voteCount: 0,
        createdAt: '2026-12-20T10:00:00.000Z',
      });
    });
    expect(result.current.questions).toHaveLength(1);

    act(() => {
      result.current.handleUpvoteQuestion('q-1');
    });
    expect(fakeSocket.emitted[1]).toEqual({
      event: 'question:upvote',
      args: [{ roomId: 'room-1', questionId: 'q-1' }],
    });

    act(() => {
      fakeSocket.trigger('question:upvoted', {
        roomId: 'room-1',
        questionId: 'q-1',
        voteCount: 4,
      });
    });
    expect(result.current.questions[0].voteCount).toBe(4);

    unmount();
    expect(fakeSocket.totalListenerCount()).toBe(0);
  });
});
