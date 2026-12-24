import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLocalMedia } from '../../src/features/room/media/useLocalMedia';
import { mockMedia } from '../helpers/media';

describe('hooks/useLocalMedia', () => {
  const originalGetUserMedia = navigator.mediaDevices.getUserMedia;

  afterEach(() => {
    navigator.mediaDevices.getUserMedia = originalGetUserMedia;
  });

  it('prepares local stream, toggles mic/camera, emits media updates, and stops tracks', async () => {
    const audioTrack = { enabled: true, stop: vi.fn() };
    const videoTrack = { enabled: true, stop: vi.fn() };
    const fakeStream = {
      getTracks: () => [audioTrack, videoTrack].filter((track) => !removed.includes(track)),
      getAudioTracks: () => [audioTrack],
      getVideoTracks: () => [videoTrack].filter((track) => !removed.includes(track)),
      removeTrack: (track: unknown) => removed.push(track),
    } as unknown as MediaStream;
    const removed: unknown[] = [];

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

    expect(result.current.isMicOn).toBe(false);
    expect(result.current.isCameraOn).toBe(false);
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.requestMedia({ mic: true, camera: true });
    });
    expect(result.current.isMicOn).toBe(true);
    expect(result.current.isCameraOn).toBe(true);
    expect(fakeVideoEl.srcObject).toBe(fakeStream);

    onMediaChange.mockClear();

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
    // Camera off switches the device off; a muted mic keeps its track.
    expect(videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(removed).toEqual([videoTrack]);
    expect(audioTrack.stop).not.toHaveBeenCalled();
    expect(onMediaChange).toHaveBeenNthCalledWith(2, { isMicOn: false, isCameraOn: false });

    act(() => {
      result.current.stopLocalStream();
    });
    expect(audioTrack.stop).toHaveBeenCalledTimes(1);
    expect(videoTrack.stop).toHaveBeenCalledTimes(1);
    expect(result.current.localStreamRef.current).toBeNull();
    expect(fakeVideoEl.srcObject).toBeNull();
  });

  it('asks for the camera again, within the limit, after it was turned off', async () => {
    const media = mockMedia();
    let free = true;
    const onError = vi.fn();
    const { result } = renderHook(() => useLocalMedia({ canUseCamera: () => free, onError }));
    await act(async () => {
      await result.current.requestMedia({ mic: true, camera: true });
    });

    act(() => result.current.toggleCamera());
    const [mic, camera] = media.tracks;
    expect(camera.stop).toHaveBeenCalledTimes(1);
    expect(mic.stop).not.toHaveBeenCalled();
    expect(result.current.localStreamRef.current?.getVideoTracks()).toHaveLength(0);

    await act(async () => result.current.toggleCamera());
    expect(media.getUserMedia).toHaveBeenLastCalledWith({ audio: false, video: true });
    expect(result.current.isCameraOn).toBe(true);

    act(() => result.current.toggleCamera());
    free = false;
    await act(async () => result.current.toggleCamera());
    expect(media.getUserMedia).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledTimes(1);
    media.restore();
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
      await result.current.requestMedia({ mic: true, camera: true });
    });
    expect(result.current.localStreamRef.current).toBeNull();

    expect(result.current.isMicOn).toBe(false);
    expect(result.current.isCameraOn).toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'Camera/mic permission denied. You can still join but media will be off.',
    );
  });
});
