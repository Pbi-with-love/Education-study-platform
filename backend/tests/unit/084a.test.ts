import { AccessToken, ParticipantInfo, ParticipantPermission, Room, TokenVerifier, TrackInfo, TrackSource, TrackType } from 'livekit-server-sdk';
import { expect, test, vi } from 'vitest';
import { createLiveKitProvider } from '../../src/modules/media/index.ts';
import type { MediaSource, MediaTarget } from '../../src/modules/media/index.ts';

const config = {
  url: 'ws://127.0.0.1:7880',
  apiKey: 'fixture-key',
  apiSecret: 'synthetic-fixture-key-material-for-tests-only',
};
const seated: MediaTarget = {
  room: 'room-RM_1', identity: 'participant-P1', kind: 'main', role: 'seated',
};
const watch: MediaTarget = { ...seated, identity: 'participant-P2', role: 'watch' };
const screen: MediaTarget = { ...seated, room: 'room-RM_2', kind: 'screen' };

function management() {
  const participant = new ParticipantInfo({
    identity: seated.identity, sid: 'PA_test', name: 'fixture display name', metadata: 'private fixture metadata',
    permission: new ParticipantPermission({ canSubscribe: true, canPublish: true, canPublishData: false,
      canPublishSources: [TrackSource.CAMERA, TrackSource.SCREEN_SHARE_AUDIO] }),
    tracks: [
      new TrackInfo({ sid: 'TR_mic', source: TrackSource.MICROPHONE }),
      new TrackInfo({ sid: 'TR_cam', type: TrackType.VIDEO, source: TrackSource.CAMERA }),
      new TrackInfo({ sid: 'TR_scr', type: TrackType.VIDEO, source: TrackSource.SCREEN_SHARE }),
      new TrackInfo({ sid: 'TR_other', source: TrackSource.SCREEN_SHARE_AUDIO }),
    ],
  });
  return {
    createRoom: vi.fn(async () => new Room({ name: seated.room })),
    updateParticipant: vi.fn(async () => participant),
    listParticipants: vi.fn(async () => [participant]),
    removeParticipant: vi.fn(async () => {}),
    deleteRoom: vi.fn(async () => {}),
  };
}

test.each([seated, watch, screen])('issues a restricted room grant for $role in the $kind room', async (target) => {
  const client = management();
  const provider = createLiveKitProvider(config, client);
  const credential = await provider.issueJoinCredential(target);
  const verified = await new TokenVerifier(config.apiKey, config.apiSecret).verify(credential.token, 0);
  expect(credential.url).toBe(config.url);
  expect(verified).toMatchObject({
    iss: config.apiKey, sub: target.identity,
    video: {
      room: target.room, roomJoin: true, hidden: target.role === 'watch',
      canSubscribe: false, canPublish: false, canPublishData: false, canUpdateOwnMetadata: false,
      roomAdmin: false, roomRecord: false, roomCreate: false, roomList: false, recorder: false, ingressAdmin: false,
    },
  });
  const { exp, nbf } = verified as { exp: number; nbf: number };
  expect(exp - nbf).toBeGreaterThan(0);
  expect(exp - nbf).toBeLessThanOrEqual(60);
  expect(credential.expiresAt).toBe(new Date(exp * 1000).toISOString());
  expect(verified).not.toHaveProperty('name');
  expect(verified).not.toHaveProperty('metadata');
  expect(verified).not.toHaveProperty('roomConfig');
  expect(client.createRoom).not.toHaveBeenCalled();
  expect(client.updateParticipant).not.toHaveBeenCalled();
});

test.each([
  { apiKey: '' }, { apiSecret: ' ' }, { url: '' }, { url: 'file:///local' },
  { url: 'ws://fixture:embedded@127.0.0.1:7880' },
])('rejects invalid injected configuration %j', (invalid) => {
  expect(() => createLiveKitProvider({ ...config, ...invalid }, management()))
    .toThrow(expect.objectContaining({ code: 'INVALID_INPUT' }));
});

test('rejects invalid target identifiers and a Watch screen grant without calling management', async () => {
  const client = management();
  const provider = createLiveKitProvider(config, client);
  for (const target of [{ ...seated, room: '' }, { ...seated, identity: ' ' },
    { ...seated, room: 'room/other' }, { ...screen, role: watch.role }]) {
    await expect(provider.issueJoinCredential(target)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  }
  await expect(provider.createRoom('')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(provider.listParticipants(' ')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(provider.removeParticipant(seated.room, '')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(provider.deleteRoom(' ')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  for (const call of Object.values(client)) expect(call).not.toHaveBeenCalled();
});

test.each([
  { target: seated, sources: ['microphone', 'camera'], expected: [TrackSource.MICROPHONE, TrackSource.CAMERA] },
  { target: screen, sources: ['screen_share'], expected: [TrackSource.SCREEN_SHARE] },
  { target: seated, sources: [], expected: [] },
  { target: watch, sources: [], expected: [] },
] satisfies { target: MediaTarget; sources: MediaSource[]; expected: TrackSource[] }[])(
  'sets only $sources with the $target.role receive grant', async ({ target, sources, expected }) => {
    const client = management();
    const provider = createLiveKitProvider(config, client);
    await provider.setPermissions(target, { canSubscribe: true, sources });
    expect(client.updateParticipant).toHaveBeenCalledExactlyOnceWith(target.room, target.identity, {
      permission: {
        canSubscribe: true, canPublish: expected.length > 0, canPublishSources: expected,
        canPublishData: false, canUpdateMetadata: false, hidden: target.role === 'watch',
        recorder: false, canSubscribeMetrics: false,
      },
    });
  },
);

test('can remove subscription and publishing rights together', async () => {
  const client = management();
  await createLiveKitProvider(config, client).setPermissions(watch, { canSubscribe: false, sources: [] });
  expect(client.updateParticipant).toHaveBeenCalledExactlyOnceWith(watch.room, watch.identity, {
    permission: expect.objectContaining({ canSubscribe: false, canPublish: false, hidden: true }),
  });
});

test('rejects wrong-room sources, screen audio and any Watch publishing before management', async () => {
  const client = management();
  const provider = createLiveKitProvider(config, client);
  for (const [target, sources] of [
    [seated, ['screen_share']], [screen, ['camera']], [screen, ['microphone']],
    [screen, ['screen_share_audio' as MediaSource]], [watch, ['microphone']], [{ ...screen, role: watch.role }, []],
  ] as const) {
    await expect(provider.setPermissions(target, { canSubscribe: true, sources }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' });
  }
  expect(client.updateParticipant).not.toHaveBeenCalled();
});

test('explicitly provisions, lists minimal participant and track data, removes and deletes', async () => {
  const client = management();
  const provider = createLiveKitProvider(config, client);
  expect(client.createRoom).not.toHaveBeenCalled();
  await provider.createRoom(seated.room);
  expect(client.createRoom).toHaveBeenCalledExactlyOnceWith({ name: seated.room });
  await expect(provider.listParticipants(seated.room)).resolves.toEqual([{
    identity: seated.identity, sid: 'PA_test',
    tracks: [
      { sid: 'TR_mic', source: 'microphone' }, { sid: 'TR_cam', source: 'camera' },
      { sid: 'TR_scr', source: 'screen_share' }, { sid: 'TR_other', source: null },
    ],
    permissions: { canSubscribe: true, canPublish: true, canPublishData: false, sources: ['camera', null] },
  }]);
  expect(client.listParticipants).toHaveBeenCalledExactlyOnceWith(seated.room);
  await provider.removeParticipant(seated.room, seated.identity);
  expect(client.removeParticipant).toHaveBeenCalledExactlyOnceWith(seated.room, seated.identity);
  await provider.deleteRoom(seated.room);
  expect(client.deleteRoom).toHaveBeenCalledExactlyOnceWith(seated.room);
});

test('a pending removal only settles with the service result and timeout becomes a safe failure', async () => {
  const client = management();
  let timeOut!: (reason: Error) => void;
  client.removeParticipant.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
    timeOut = reject;
  }));
  const provider = createLiveKitProvider(config, client);
  const removal = provider.removeParticipant(seated.room, seated.identity);
  const settled = vi.fn();
  const completion = removal.then(settled, settled);
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(settled).not.toHaveBeenCalled();
  timeOut(new Error('SDK timeout with private fixture diagnostic'));
  await completion;
  await expect(removal).rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE', message: 'Media provider unavailable.' });
  await expect(removal).rejects.not.toHaveProperty('cause');
});

test('sanitizes all management and signing failures', async () => {
  const client = management();
  const provider = createLiveKitProvider(config, client);
  const sdkError = new Error('SDK diagnostic with private fixture data');
  for (const call of Object.values(client)) call.mockRejectedValueOnce(sdkError);
  const sign = vi.spyOn(AccessToken.prototype, 'toJwt').mockRejectedValueOnce(sdkError);
  try {
    for (const operation of [
      () => provider.createRoom(seated.room),
      () => provider.issueJoinCredential(seated),
      () => provider.setPermissions(seated, { canSubscribe: true, sources: [] }),
      () => provider.listParticipants(seated.room),
      () => provider.removeParticipant(seated.room, seated.identity),
      () => provider.deleteRoom(seated.room),
    ]) {
      const result = operation();
      await expect(result).rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE', message: 'Media provider unavailable.' });
      await expect(result).rejects.not.toHaveProperty('cause');
    }
  } finally {
    sign.mockRestore();
  }
});
