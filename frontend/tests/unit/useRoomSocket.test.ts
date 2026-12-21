import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TypedSocket } from '../../src/types/socket';
import { useRoomSocket } from '../../src/features/study-room/hooks/useRoomSocket';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureParticipant, fixtureRoomJoinedPayload } from '../helpers/fixtures';

describe('hooks/useRoomSocket', () => {
  it('binds room listeners and removes every listener on teardown and unmount', () => {
    const fakeSocket = createFakeSocket();
    const onJoinedState = vi.fn();
    const onInitiateOffer = vi.fn();
    const onPeerLeave = vi.fn();
    const onRoomClosed = vi.fn();
    const onStatusMessage = vi.fn();
    const onError = vi.fn();

    const { result, unmount } = renderHook(() =>
      useRoomSocket({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        isHost: true,
        onJoinedState,
        onInitiateOffer,
        onPeerLeave,
        onRoomClosed,
        onStatusMessage,
        onError,
      }),
    );

    expect(fakeSocket.totalListenerCount()).toBe(9);

    act(() => {
      result.current.teardown();
    });
    expect(fakeSocket.totalListenerCount()).toBe(0);

    unmount();
    expect(fakeSocket.totalListenerCount()).toBe(0);
  });

  it('handles room lifecycle, participants, phase, status, and host close', async () => {
    const fakeSocket = createFakeSocket();
    const onJoinedState = vi.fn();
    const onInitiateOffer = vi.fn();
    const onPeerLeave = vi.fn();
    const onRoomClosed = vi.fn();
    const onStatusMessage = vi.fn();
    const onError = vi.fn();

    const { result, unmount } = renderHook(() =>
      useRoomSocket({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        isHost: true,
        onJoinedState,
        onInitiateOffer,
        onPeerLeave,
        onRoomClosed,
        onStatusMessage,
        onError,
      }),
    );

    await act(async () => {
      fakeSocket.trigger('room:joined', {
        ...fixtureRoomJoinedPayload,
        participants: [
          fixtureParticipant,
          { ...fixtureParticipant, socketId: fixtureRoomJoinedPayload.selfSocketId },
        ],
      });
    });

    expect(result.current.participants).toHaveLength(1);
    expect(result.current.roomPhase).toBe('DISCUSSION');
    expect(onJoinedState).toHaveBeenCalledTimes(1);
    expect(onInitiateOffer).toHaveBeenCalledWith('sock-maya');

    act(() => {
      fakeSocket.trigger('participant:status', {
        roomId: 'room-1',
        socketId: 'sock-maya',
        userId: 'user-2',
        status: 'stuck',
      });
    });
    expect(result.current.participants[0].status).toBe('stuck');

    act(() => {
      fakeSocket.trigger('room:phase:changed', { roomId: 'room-1', phase: 'SOLUTION' });
    });
    expect(result.current.roomPhase).toBe('SOLUTION');

    act(() => {
      result.current.handleSetPhase('PROBLEM');
      result.current.handleSetStatus('coding');
      result.current.handleCloseRoom();
    });

    expect(result.current.myStatus).toBe('coding');
    expect(result.current.isClosingRoom).toBe(true);
    expect(fakeSocket.emitted).toEqual([
      { event: 'room:phase:set', args: [{ roomId: 'room-1', phase: 'PROBLEM' }] },
      { event: 'participant:status', args: [{ roomId: 'room-1', status: 'coding' }] },
      { event: 'room:close', args: [{ roomId: 'room-1' }] },
    ]);

    act(() => {
      fakeSocket.trigger('room:user-left', { roomId: 'room-1', socketId: 'sock-maya' });
    });
    expect(result.current.participants).toHaveLength(0);
    expect(onPeerLeave).toHaveBeenCalledWith('sock-maya');

    act(() => {
      fakeSocket.trigger('room:close:error', { roomId: 'room-1', message: 'Not allowed' });
    });
    expect(result.current.isClosingRoom).toBe(false);
    expect(onError).toHaveBeenCalledWith('Not allowed');

    await act(async () => {
      fakeSocket.trigger('room:closed', {
        roomId: 'room-1',
        closedByUserId: 'user-1',
        message: 'Closed by host',
      });
    });
    expect(onRoomClosed).toHaveBeenCalledWith('Closed by host');

    unmount();
    expect(fakeSocket.totalListenerCount()).toBe(0);
  });
});
