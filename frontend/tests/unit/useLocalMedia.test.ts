import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLocalMedia } from '../../src/features/room/media/useLocalMedia';

describe('hooks/useLocalMedia', () => {
  const originalGetUserMedia = navigator.mediaDevices.getUserMedia;

  afterEach(() => {
    navigator.mediaDevices.getUserMedia = originalGetUserMedia;
  });

  it('prepares local stream, toggles mic/camera, emits media updates, and stops tracks', async () => {
    const audioTrack = { enabled: true, stop: vi.fn() };
    const videoTrack = { enabled: true, stop: vi.fn() };
    const fakeStream = {
      getTracks: () => [audioTrack, videoTrack],
      getAudioTracks: () => [audioTrack],
      getVideoTracks: () => [videoTrack],
    } as unknown as MediaStream;

    navigator.mediaDevices.getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    const onMediaChange = vi.fn();

    const { result } = renderHook(() =>
      useLocalMedia({
        onMediaChange,
      }),
    );

    const fakeVideoEl = { srcObject: null } as unknown as HTMLVideoElement;
    act(() => {
      result.current.bindLocalVideo(fakeVideoEl);
    });

    await act(async () => {
      const prepared = await result.current.prepareLocalMedia();
      expect(prepared.isMicOn).toBe(true);
      expect(prepared.isCameraOn).toBe(true);
    });
    expect(fakeVideoEl.srcObject).toBe(fakeStream);

    act(() => {
      result.current.toggleMic();
    });
    expect(result.current.isMicOn).toBe(false);
    expect(audioTrack.enabled).toBe(false);
    expect(onMediaChange).toHaveBeenNthCalledWith(1, { isMicOn: false, isCameraOn: true });

    act(() => {
      result.current.toggleCamera();
    });
    expect(result.current.isCameraOn).toBe(false);
    expect(videoTrack.enabled).toBe(false);
    expect(onMediaChange).toHaveBeenNthCalledWith(2, { isMicOn: false, isCameraOn: false });

    act(() => {
      result.current.stopLocalStream();
    });
    expect(audioTrack.stop).toHaveBeenCalledTimes(1);
    expect(videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(result.current.localStreamRef.current).toBeNull();
    expect(fakeVideoEl.srcObject).toBeNull();
  });

  it('handles getUserMedia permission denial gracefully', async () => {
    navigator.mediaDevices.getUserMedia = vi.fn().mockRejectedValue(new Error('Denied'));
    const onError = vi.fn();

    const { result } = renderHook(() =>
      useLocalMedia({
        onError,
      }),
    );

    await act(async () => {
      const prepared = await result.current.prepareLocalMedia();
      expect(prepared).toEqual({ stream: null, isMicOn: false, isCameraOn: false });
    });

    expect(result.current.isMicOn).toBe(false);
    expect(result.current.isCameraOn).toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'Camera/mic permission denied. You can still join but media will be off.',
    );
  });
});
