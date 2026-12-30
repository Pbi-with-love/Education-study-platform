import { afterEach, expect, test, vi } from 'vitest';
import type { Page } from 'playwright';
import { runJob } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';
import { hooks } from '../../helpers/media/live-provider.ts';
import { verifiedGrant, withLocalMediaRoom } from '../../helpers/media/local-media-room.ts';
import type { LocalMediaRoom } from '../../helpers/media/local-media-room.ts';
import { attemptEntry, inboundPayload, observeForeignMedia, refreshedCredential } from '../../helpers/media/replay-client.ts';

vi.hoisted(() => Object.assign(process.env, {
  LIVEKIT_URL: 'ws://127.0.0.1:7880', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret', LIVEKIT_ROOM_AUTO_CREATE: 'false',
}));

vi.mock('../../../src/main/start.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../src/main/start.ts')>();
  const { createConfiguredLiveKitProvider } = await import('../../../src/modules/media/index.ts');
  const { observedProvider } = await import('../../helpers/media/live-provider.ts');
  return { startServer: (...[config, stream, chance]: Parameters<typeof original.startServer>) =>
    original.startServer(config, stream, chance, observedProvider(createConfiguredLiveKitProvider(config.media)!)) };
});

afterEach(() => { for (const name of Object.keys(hooks)) delete hooks[name as keyof typeof hooks]; });

type Tab = Awaited<ReturnType<typeof connect>>;
type Credential = { token: string };
type Call = Credential & { grantId: string; mediaEpoch: number; screen?: Credential };
type Client = { page: Page; original: string; refreshed: string };

const send = (tab: Tab, event: string, body: object) => tab.timeout(8000).emitWithAck(event, body);
const request = () => ({ requestId: crypto.randomUUID() });
const credentials = (call: Call) => [call, ...(call.screen ? [call.screen] : [])];
const roomOf = async ({ token }: Credential) => (await verifiedGrant(token))!.room!;

async function fixture(sfu: LocalMediaRoom) {
  const [owner, member, viewer, publisher] = await Promise.all(Array.from({ length: 4 }, () => register()));
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const path = '/api/rooms/' + roomId;
  await api.post(path + '/join').set(member.auth).expect(200);
  await api.post(path + '/join').set(publisher.auth).expect(200);
  const [host, seat, watch, publishingTab] = await Promise.all([owner, member, viewer, publisher].map(user => connect(user.token)));
  for (const [tab, lurk] of [[host, false], [seat, false], [watch, true], [publishingTab, false]] as const)
    expect(await send(tab, 'room:join', { roomId, lurk })).toMatchObject({ ok: true });
  expect(await send(host, 'room:phase:set', { roomId, phase: 'DISCUSSION' })).toEqual({ ok: true });
  const grant = async (tab: Tab): Promise<Call> => {
    const ack = await send(tab, 'media:join', { roomId, ...request() });
    expect(ack).toMatchObject({ ok: true });
    return ack.data;
  };
  const chat = async (body: string) =>
    expect(await send(host, 'chat:send', { roomId, sessionId, body })).toMatchObject({ ok: true });
  const publishingPages = new Map<string, Page>();
  let managedPublishers: string[] = [];
  async function publish() {
    const call = await grant(publishingTab);
    const lanes = await Promise.all(credentials(call).map(async (credential, index) => {
      const room = await roomOf(credential);
      let page = publishingPages.get(room);
      if (!page) {
        page = await sfu.enter(credential.token);
        publishingPages.set(room, page);
      }
      const identity = await page.evaluate(() => window.watchProofRoom.localParticipant.identity);
      return { identity, page, sources: index ? ['screen_share'] as const : ['microphone', 'camera'] as const };
    }));
    managedPublishers = lanes.map(({ identity }) => identity);
    await runJob('media');
    for (const { page, sources } of lanes) {
      // The separate screen connection can survive a preview-only rotation.
      await page.evaluate(async () => {
        const participant = window.watchProofRoom.localParticipant;
        for (const publication of participant.trackPublications.values())
          if (publication.track) await participant.unpublishTrack(publication.track, true);
      });
      for (const source of sources) expect(await send(publishingTab, 'media:source', {
        roomId, ...request(), grantId: call.grantId, mediaEpoch: call.mediaEpoch, source, enabled: true,
      })).toMatchObject({ ok: true, data: { status: 'pending' } });
      await page.evaluate((names) => window.publishSyntheticProofMedia(names),
        sources.map(source => source === 'screen_share' ? 'screen' as const : source));
    }
    await runJob('media');
  }
  // The backend alone enables subscription. Both genuine credentials stay in memory.
  async function enter(call: Call): Promise<Client[]> {
    const pages = await Promise.all(credentials(call).map(({ token }) => sfu.enter(token)));
    await runJob('media');
    return Promise.all(pages.map(async (page, index) => {
      const original = credentials(call)[index].token;
      const refreshed = await refreshedCredential(page, original);
      await receiving(page);
      return { page, original, refreshed };
    }));
  }
  return { roomId, sessionId, path, owner, member, viewer, host, seat, watch, grant, chat, publish, enter, publishers: () => managedPublishers };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function receiving(page: Page, above = 0) {
  let bytes = 0;
  await vi.waitFor(async () => {
    ({ bytes } = await inboundPayload(page));
    expect(bytes).toBeGreaterThan(above);
  }, { timeout: 8000, interval: 100 });
  return bytes;
}

const connection = (page: Page) => page.evaluate(() => window.watchProofRoom.state as string);

async function removed(sfu: LocalMediaRoom, clients: Pick<Client, 'page'>[], rooms: string[]) {
  await vi.waitFor(async () => {
    for (const { page } of clients) expect(await connection(page)).toBe('disconnected');
    expect(await sfu.service.listRooms(rooms)).toEqual([]);
  }, { timeout: 5000, interval: 20 });
}

async function replay(sfu: LocalMediaRoom, tokens: Record<string, string>) {
  const attempts = await Promise.all(Object.entries(tokens).map(async ([name, jwt]) =>
    [name, await attemptEntry(await sfu.openClient(), { jwt })] as const));
  // Throws on an expired or invalid credential, so a refusal cannot be an expiry artefact.
  await Promise.all(Object.values(tokens).map(verifiedGrant));
  return Object.fromEntries(attempts);
}

function expectContained(attempts: Awaited<ReturnType<typeof replay>>) {
  for (const [name, attempt] of Object.entries(attempts)) {
    expect(attempt, name).toMatchObject({ bytes: 0, uncountedReceivers: 0, subscriptions: 0, published: [] });
    expect(attempt.refusal ?? attempt.disconnect, name).toBeTruthy();
  }
}

const tokensOf = (clients: Client[]) => Object.fromEntries(clients.flatMap(({ original, refreshed }, index) =>
  [[`original ${index}`, original], [`refreshed ${index}`, refreshed]]));

const revocations: Record<string, (room: Fixture, call: Call) => Promise<unknown>> = {
  kick: ({ path, owner, member }) => api.patch(`${path}/members/${member.user.id}`).set(owner.auth).send({ action: 'kick' }).expect(200),
  ban: ({ path, owner, member }) => api.patch(`${path}/members/${member.user.id}`).set(owner.auth).send({ action: 'ban' }).expect(200),
  'preview lock': async ({ roomId, host }) =>
    expect(await send(host, 'room:preview:set', { roomId, ...request(), enabled: false })).toMatchObject({ ok: true }),
  'leaving the call': async ({ roomId, seat }, { grantId, mediaEpoch }) =>
    expect(await send(seat, 'media:leave', { roomId, ...request(), grantId, mediaEpoch })).toMatchObject({ ok: true }),
  'losing the socket': async ({ seat }) => { seat.disconnect(); },
  'a role change': ({ path, owner, member }) => api.patch(`${path}/members/${member.user.id}`).set(owner.auth).send({ role: 'moderator' }).expect(200),
  suspension: async ({ member }) => {
    const admin = await register();
    await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
    await api.put(`/api/admin/users/${member.user.id}/suspension`).set(admin.auth).send({ reason: 'Local live fixture', until: null }).expect(200);
  },
  'account deletion': ({ member }) => api.delete('/api/users/me').set(member.auth).send({ password: 'password' }).expect(200),
  'closing the room': ({ path, owner }) => api.post(path + '/close').set(owner.auth).send({}).expect(200),
};

test.each(Object.keys(revocations))('%s ends real media and neither credential works again', async (action) => {
  await withLocalMediaRoom('anchor-' + crypto.randomUUID(), async (sfu) => {
    const room = await fixture(sfu);
    const hostCall = await room.grant(room.host);
    await room.publish();
    const survivor = await room.enter(hostCall);
    const watching = action === 'preview lock';
    const call = await room.grant(watching ? room.watch : room.seat);
    const clients = await room.enter(call);
    expect(clients).toHaveLength(watching ? 1 : 2);
    const oldRooms = await Promise.all(credentials(call).map(roomOf));
    const keepsRoom = action !== 'closing the room';
    const renewal = keepsRoom ? waitFor(room.host, 'media:rejoin') : undefined;

    const started = Date.now();
    await revocations[action](room, call);
    await removed(sfu, clients, oldRooms);
    const stoppedAfterMs = Date.now() - started;
    const attempts = await replay(sfu, tokensOf(clients));
    expectContained(attempts);

    let resumed: number[] = [];
    if (keepsRoom) {
      await renewal;
      const next = await room.grant(room.host);
      await room.publish();
      const names = await Promise.all(credentials(next).map(roomOf));
      for (const name of oldRooms) expect(names).not.toContain(name);
      const fresh = await Promise.all(credentials(next).map(async (credential, index) => {
        // Preview lock keeps the seated screen connection alive.
        if (watching && index === 1) return survivor[1].page;
        return sfu.enter(credential.token);
      }));
      await runJob('media');
      await Promise.all(fresh.map(observeForeignMedia));
      const before = await Promise.all(fresh.map(page => receiving(page)));
      expectContained(await replay(sfu, tokensOf(clients)));
      resumed = await Promise.all(fresh.map(async (page, index) => await receiving(page, before[index]) - before[index]));
      for (const page of fresh) {
        const foreign = await page.evaluate(() => window.foreignMedia);
        expect(foreign.data).toEqual([]);
        expect(foreign.tracks.filter(identity => !room.publishers().includes(identity))).toEqual([]);
      }
      await room.chat('Still studying');
    }
    console.info('084 live revocation', JSON.stringify({ action, stoppedAfterMs, resumed, attempts }));
  });
}, 60000);

test('a managed synthetic publisher delivers AV and screen media to an independent seated client', async () => {
  await withLocalMediaRoom('anchor-' + crypto.randomUUID(), async (sfu) => {
    const room = await fixture(sfu);
    const call = await room.grant(room.host);
    await room.publish(call);
    const pages = await Promise.all(credentials(call).map(({ token }) => sfu.enter(token)));
    await runJob('media');
    await Promise.all(pages.map(page => receiving(page)));
  });
}, 60000);

function gate() {
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  return { entered: entered.promise, finish: finish.resolve, async hold() { entered.resolve(); await finish.promise; } };
}

test.each(['before the SFU sees it', 'after the SFU applied it'] as const)(
  'a kick while the permission update is held %s does not wait and leaves nothing behind', async (moment) => {
    await withLocalMediaRoom('anchor-' + crypto.randomUUID(), async (sfu) => {
      const room = await fixture(sfu);
      const hostCall = await room.grant(room.host);
      await room.publish();
      await room.enter(hostCall);
      const call = await room.grant(room.seat);
      const pages = await Promise.all(credentials(call).map(({ token }) => sfu.enter(token)));
      const held = gate();
      hooks[moment === 'before the SFU sees it' ? 'beforePermissions' : 'afterPermissions'] = held.hold;
      const renewal = waitFor(room.host, 'media:rejoin');
      const tick = runJob('media');
      try {
        await held.entered;
        await revocations.kick(room, call);
        // Deletion completes although the update is still outstanding.
        await removed(sfu, pages.map(page => ({ page })), await Promise.all(credentials(call).map(roomOf)));
      } finally {
        held.finish();
        await tick;
      }
      const payload = await Promise.all(pages.map(inboundPayload));
      console.info('084 live in-flight kick', JSON.stringify({ moment, payload }));
      if (moment === 'before the SFU sees it')
        expect(payload).toEqual(pages.map(() => ({ bytes: 0, subscriptions: 0, uncounted: 0 })));
      expectContained(await replay(sfu, Object.fromEntries(credentials(call).map(({ token }, index) => [`original ${index}`, token]))));
      expect(await Promise.all(pages.map(inboundPayload))).toEqual(payload);
      await renewal;
    });
  }, 60000);

test('a real join while deletion is pending gains nothing and does not reach the next epoch', async () => {
  await withLocalMediaRoom('anchor-' + crypto.randomUUID(), async (sfu) => {
    const room = await fixture(sfu);
    const hostCall = await room.grant(room.host);
    await room.publish();
    await room.enter(hostCall);
    const call = await room.grant(room.seat);
    const held = gate();
    hooks.beforeDelete = held.hold;
    const renewal = waitFor(room.host, 'media:rejoin');
    // Supertest sends a request only once something waits for it.
    const kick = revocations.kick(room, call).then(() => {});
    let page: Page;
    try {
      await held.entered;
      page = await sfu.enter(call.token);
      expect(await connection(page)).toBe('connected');
      await runJob('media');
      await new Promise((resolve) => { setTimeout(resolve, 1000); });
      expect(await inboundPayload(page)).toEqual({ bytes: 0, subscriptions: 0, uncounted: 0 });
    } finally {
      held.finish();
    }
    await kick;
    await renewal;
    const name = await roomOf(call);
    await removed(sfu, [{ page }], [name]);
    expect(await roomOf(await room.grant(room.host))).not.toBe(name);
    expectContained(await replay(sfu, { original: call.token }));
    expect(await inboundPayload(page)).toEqual({ bytes: 0, subscriptions: 0, uncounted: 0 });
  });
}, 60000);

test('a credential that was issued but never used is removed when it turns up after leaving', async () => {
  await withLocalMediaRoom('anchor-' + crypto.randomUUID(), async (sfu) => {
    const room = await fixture(sfu);
    const hostCall = await room.grant(room.host);
    await room.publish();
    const [survivor] = await room.enter(hostCall);
    const call = await room.grant(room.seat);
    await revocations['leaving the call'](room, call);
    // The production cadence of the media job.
    const ticker = setInterval(() => void runJob('media'), 1000);
    try {
      const attempts = await replay(sfu, Object.fromEntries(credentials(call).map(({ token }, index) => [`original ${index}`, token])));
      console.info('084 live unused credential', JSON.stringify(attempts));
      expectContained(attempts);
    } finally {
      clearInterval(ticker);
    }
    await receiving(survivor.page, (await inboundPayload(survivor.page)).bytes);
  });
}, 60000);
