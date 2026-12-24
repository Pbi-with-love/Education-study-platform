import { act, renderHook } from '@testing-library/react';
import type { LiveParticipant } from '@nexus/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLocalMedia } from '../../src/features/room/media/useLocalMedia';
import { useWebRtc } from '../../src/features/room/media/useWebRtc';
import type { TypedSocket } from '../../src/lib/socket';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureOtherLiveParticipant } from '../helpers/fixtures';
import { makeTrack, mockMedia } from '../helpers/media';

const person = (userId: string, socketId: string): LiveParticipant => ({
  ...fixtureOtherLiveParticipant,
  userId,
  socketId,
});
const maya = person('user-maya', 'sock-maya');
const sam = person('user-sam', 'sock-sam');

function rtc(initial: { participants?: LiveParticipant[]; isLurking?: boolean } = {}) {
  const socket = createFakeSocket();
  const localStreamRef = { current: null as MediaStream | null };
  const onRemoteStream = vi.fn<(socketId: string, stream: MediaStream) => void>();
  const onPeerDisconnected = vi.fn();
  const hook = renderHook(
    (props: { participants?: LiveParticipant[]; isLurking?: boolean }) =>
      useWebRtc({
        socket: socket as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef,
        onRemoteStream,
        onPeerDisconnected,
        myUserId: 'user-me',
        ...props,
      }),
    { initialProps: initial },
  );
  const offer = (socketId: string) =>
    act(async () => {
      await hook.result.current.initiateOffer(socketId);
    });
  const peer = (socketId: string) => hook.result.current.peersRef.current.get(socketId)!;
  const receive = (event: string, payload: object) =>
    act(async () => {
      socket.trigger(event, { roomId: 'room-1', ...payload });
    });
  return { ...hook, socket, localStreamRef, onRemoteStream, offer, peer, receive };
}

const remoteOffer = (sourceSocketId: string) => ({
  sourceSocketId,
  description: { type: 'offer', sdp: 'offer' },
});
const remoteAnswer = (sourceSocketId: string) => ({
  sourceSocketId,
  description: { type: 'answer', sdp: 'answer' },
});
const ice = (sourceSocketId: string) => ({
  sourceSocketId,
  candidate: { candidate: 'candidate:1' },
});

describe('media faults: peers', () => {
  it.each([
    ['leaves', 'participant:left', { userId: maya.userId }, [sam]],
    [
      'drops',
      'participant:updated',
      { participant: { ...maya, connected: false, socketId: null } },
      [{ ...maya, connected: false, socketId: null }, sam],
    ],
  ])('one person %s: the others keep their peers', async (_name, event, payload, after) => {
    const t = rtc({ participants: [maya, sam] });
    await t.offer('sock-maya');
    await t.offer('sock-sam');

    await t.receive(event, payload);
    t.rerender({ participants: after });

    expect([...t.result.current.peersRef.current.keys()]).toEqual(['sock-sam']);
  });

  it('answers as a viewer after becoming one, not with the value of the first render', async () => {
    const t = rtc({ isLurking: false });
    t.rerender({ isLurking: true });

    await t.receive('webrtc:offer', remoteOffer('sock-x'));

    expect(t.peer('sock-x').getTransceivers().map((x) => x.direction)).toEqual([
      'recvonly',
      'recvonly',
    ]);
  });

  it('survives a track that cannot be replaced on the offer', async () => {
    const original = RTCPeerConnection.prototype.addTransceiver;
    const spy = vi.spyOn(RTCPeerConnection.prototype, 'addTransceiver').mockImplementation(function (
      this: RTCPeerConnection,
      ...args: Parameters<RTCPeerConnection['addTransceiver']>
    ) {
      const transceiver = original.apply(this, args);
      transceiver.sender.replaceTrack = () => Promise.reject(new Error('closed'));
      return transceiver;
    });
    const t = rtc();
    t.localStreamRef.current = new MediaStream([makeTrack('audio') as unknown as MediaStreamTrack]);

    await t.offer('sock-x');

    expect(t.socket.emitted.map((e) => e.event)).toContain('webrtc:offer');
    spy.mockRestore();
  });

  it('builds a new remote stream for a socket whose peer was closed', async () => {
    const t = rtc();
    const track = () => makeTrack('video') as unknown as MediaStreamTrack;
    const [first, second] = [track(), track()];
    await t.offer('sock-x');
    act(() => t.peer('sock-x').ontrack?.({ streams: [], track: first } as unknown as RTCTrackEvent));
    act(() => t.result.current.closePeer('sock-x'));
    await t.offer('sock-x');
    act(() => t.peer('sock-x').ontrack?.({ streams: [], track: second } as unknown as RTCTrackEvent));

    expect(t.onRemoteStream.mock.lastCall![1].getTracks()).toEqual([second]);
  });

  it('drops a candidate that has no peer', async () => {
    const t = rtc();
    const add = vi.spyOn(RTCPeerConnection.prototype, 'addIceCandidate');
    await t.receive('webrtc:ice-candidate', ice('sock-x'));
    await t.offer('sock-x');
    await t.receive('webrtc:answer', remoteAnswer('sock-x'));

    expect(add).not.toHaveBeenCalled();
    add.mockRestore();
  });

  it('adds a candidate that came while an offer was being applied', async () => {
    let apply!: () => void;
    const original = RTCPeerConnection.prototype.setRemoteDescription;
    let ready = false;
    const set = vi
      .spyOn(RTCPeerConnection.prototype, 'setRemoteDescription')
      .mockImplementation(async function (this: RTCPeerConnection, description) {
        await new Promise<void>((resolve) => (apply = resolve));
        await Reflect.apply(original, this, [description]);
        ready = true;
      });
    const added: unknown[] = [];
    const add = vi
      .spyOn(RTCPeerConnection.prototype, 'addIceCandidate')
      .mockImplementation(async (candidate) => {
        if (!ready) throw new Error('no remote description');
        added.push(candidate);
      });
    const t = rtc();

    await t.receive('webrtc:offer', remoteOffer('sock-x'));
    await t.receive('webrtc:ice-candidate', ice('sock-x'));
    await act(async () => apply());

    expect(added).toHaveLength(1);
    set.mockRestore();
    add.mockRestore();
  });
});

describe('media faults: own devices', () => {
  let media: ReturnType<typeof mockMedia>;
  afterEach(() => media.restore());

  function local(options: { hold?: boolean; canUseCamera?: () => boolean } = {}) {
    media = mockMedia({ hold: options.hold });
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useLocalMedia({ onError, canUseCamera: options.canUseCamera }),
    );
    const run = (action: (hook: ReturnType<typeof useLocalMedia>) => unknown) =>
      act(async () => {
        action(result.current);
      });
    const settle = (action: () => void) => act(async () => action());
    return { result, run, settle, onError };
  }
  const asked = () => media.getUserMedia.mock.calls.map(([c]) => [Boolean(c?.audio), Boolean(c?.video)]);
  const stopped = () => media.tracks.map((t) => t.stop.mock.calls.length > 0);

  it('asks only for the missing kind and stops every track on leaving', async () => {
    const t = local();
    await t.run((h) => h.toggleMic());
    await t.run((h) => h.toggleCamera());

    expect(asked()).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(t.result.current.localStreamRef.current!.getTracks()).toEqual(media.tracks);

    await t.run((h) => h.stopLocalStream());
    expect(stopped()).toEqual([true, true]);
  });

  it('keeps no stopped track: a later click asks again', async () => {
    const t = local({ hold: true });
    await t.run((h) => h.requestMedia({ mic: true, camera: true }));
    await t.run((h) => h.muteMic());
    await t.settle(media.pending[0].grant);

    expect(t.result.current.localStreamRef.current!.getAudioTracks()).toEqual([]);
    expect(t.result.current.isMicOn).toBe(false);

    await t.run((h) => h.toggleMic());
    expect(asked()).toEqual([
      [true, true],
      [true, false],
    ]);
  });

  it('never raises a wish when one device is missing', async () => {
    const t = local({ hold: true });
    await t.run((h) => h.requestMedia({ mic: true, camera: true }));
    await t.run((h) => h.muteMic());
    await t.settle(() => media.pending[0].deny('NotFoundError'));
    // only the camera is still wanted
    await t.settle(media.pending[1].grant);

    expect(asked()).toEqual([
      [true, true],
      [false, true],
    ]);
    expect(t.result.current.isMicOn).toBe(false);
    expect(t.result.current.isCameraOn).toBe(true);
  });

  it('keeps the mic working on a machine without a camera', async () => {
    const t = local({ hold: true });
    await t.run((h) => h.requestMedia({ mic: true, camera: true }));
    await t.settle(() => media.pending[0].deny('NotFoundError'));
    await t.settle(media.pending[1].grant);
    await t.settle(() => media.pending[2].deny('NotFoundError'));

    expect(t.result.current.isMicOn).toBe(true);
    expect(t.result.current.isCameraOn).toBe(false);
  });

  it('a refused camera leaves a running mic on', async () => {
    const t = local({ hold: true });
    await t.run((h) => h.toggleMic());
    await t.settle(media.pending[0].grant);
    await t.run((h) => h.toggleCamera());
    await t.settle(() => media.pending[1].deny());

    expect(t.result.current.isMicOn).toBe(true);
    expect(t.result.current.isCameraOn).toBe(false);
    expect(t.onError).toHaveBeenCalledTimes(1);
  });

  it('checks the camera limit again when permission arrives', async () => {
    let free = true;
    const t = local({ hold: true, canUseCamera: () => free });
    await t.run((h) => h.toggleCamera());
    free = false;
    await t.settle(media.pending[0].grant);

    expect(stopped()).toEqual([true]);
    expect(t.result.current.isCameraOn).toBe(false);
    expect(t.onError).toHaveBeenCalledWith(
      '4 cameras are already on. Try again when someone turns theirs off.',
    );
  });
});
