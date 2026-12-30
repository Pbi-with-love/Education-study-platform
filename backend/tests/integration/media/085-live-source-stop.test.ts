import { expect, test, vi } from 'vitest';
import type { MediaJoin, MediaSource, ServerToClientEvents } from '@nexus/contracts';
import type { Page } from 'playwright';
import { runJob } from '../../helpers/boot.ts';
import { api, createRoom, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';
import { verifiedGrant, withLocalMediaRoom, type LocalMediaRoom } from '../../helpers/media/local-media-room.ts';
import type { SyntheticSource } from '../../helpers/media/watch-browser.ts';

vi.hoisted(() => Object.assign(process.env, {
  LIVEKIT_URL: 'ws://127.0.0.1:7880', LIVEKIT_API_KEY: 'devkey',
  LIVEKIT_API_SECRET: 'secret', LIVEKIT_ROOM_AUTO_CREATE: 'false',
}));

type Tab = Awaited<ReturnType<typeof connect>>;
type Renewal = Parameters<ServerToClientEvents['media:rejoin']>[0];
const sources = ['microphone', 'camera', 'screen_share'] as const;
const sdkSource = (source: MediaSource): SyntheticSource => source === 'screen_share' ? 'screen' : source;
const send = (tab: Tab, event: string, data: object) => tab.timeout(8000).emitWithAck(event, data);
const credential = (call: MediaJoin, source: MediaSource) => source === 'screen_share' ? call.screen! : call;
const roomOf = async ({ token }: { token: string }) => (await verifiedGrant(token))!.room!;
const state = (page: Page) => page.evaluate(() => window.watchProofRoom.state);
const identityOf = (page: Page) => page.evaluate(() => window.watchProofRoom.localParticipant.identity);
const observe = { timeout: 8000, interval: 100 };

async function fixture(sfu: LocalMediaRoom, source: MediaSource) {
  const [owner, member, publisher] = await Promise.all([register(), register(), register()]);
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const path = '/api/rooms/' + roomId;
  for (const user of [member, publisher]) await api.post(path + '/join').set(user.auth).expect(200);
  const [host, peer, publishingTab] = await Promise.all([owner, member, publisher].map(user => connect(user.token)));
  for (const tab of [host, peer, publishingTab])
    expect(await send(tab, 'room:join', { roomId })).toMatchObject({ ok: true, data: { sessionId } });
  expect(await send(host, 'room:phase:set', { roomId, phase: 'DISCUSSION' })).toEqual({ ok: true });

  async function enter(tab: Tab) {
    const ack = await send(tab, 'media:join', { roomId, requestId: crypto.randomUUID() });
    expect(ack).toMatchObject({ ok: true });
    const call: MediaJoin = ack.data;
    const page = await sfu.enter(credential(call, source).token);
    return { tab, call, page };
  }

  type Caller = Awaited<ReturnType<typeof enter>>;
  function setSource({ tab, call }: Caller, enabled: boolean) {
    return send(tab, 'media:source', {
      roomId, grantId: call.grantId, mediaEpoch: call.mediaEpoch, requestId: crypto.randomUUID(), source, enabled,
    });
  }

  async function publish(caller: Caller) {
    const statuses = vi.fn();
    caller.tab.on('media:source-status', statuses);
    try {
      expect(await setSource(caller, true)).toMatchObject({ ok: true, data: { status: 'pending' } });
      const trackSid = await caller.page.evaluate(async name => (await window.publishSyntheticProofMedia([name]))[name],
        sdkSource(source));
      expect(trackSid).toEqual(expect.any(String));
      await vi.waitFor(async () => {
        await runJob('media');
        expect(statuses).toHaveBeenCalledWith(expect.objectContaining({
          grantId: caller.call.grantId, mediaEpoch: caller.call.mediaEpoch, source, status: 'active',
        }));
      }, observe);
      return { identity: await identityOf(caller.page), trackSid: trackSid! };
    } finally {
      caller.tab.off('media:source-status', statuses);
    }
  }

  async function studyContinues(afterKick: boolean) {
    for (const tab of [host, peer]) {
      const ack = await send(tab, 'room:join', { roomId });
      expect(ack).toMatchObject({ ok: true, data: { sessionId, phase: 'DISCUSSION', isLurker: false } });
      const seated = ack.data.participants.map((participant: { userId: string }) => participant.userId);
      expect(seated).toEqual(expect.arrayContaining([owner.user.id, member.user.id]));
      if (afterKick) expect(seated).not.toContain(publisher.user.id);
      else expect(seated).toContain(publisher.user.id);
      expect(await send(tab, 'chat:send', { roomId, sessionId, body: 'Still studying' })).toMatchObject({ ok: true });
    }
  }

  const [target, ...receivers] = await Promise.all([publishingTab, host, peer].map(enter));
  await runJob('media');
  return {
    target, receivers, enter, setSource, publish, studyContinues,
    kick: () => api.patch(path + '/members/' + publisher.user.id).set(owner.auth).send({ action: 'kick' }).expect(200),
  };
}

type Stream = { identity: string; trackSid: string };

function sample(page: Page, source: MediaSource, stream: Stream) {
  return page.evaluate(async ({ key, stream }) => {
    const publication = window.watchProofRoom.remoteParticipants.get(stream.identity)?.trackPublications.get(stream.trackSid);
    const evidence = (await window.sampleWatchProof())[key];
    return { subscribed: !!publication?.track, bytes: evidence.bytes, subscriptions: evidence.subscriptions };
  }, { key: sdkSource(source), stream });
}

async function receiving(pages: Page[], source: MediaSource, stream: Stream) {
  await vi.waitFor(async () => {
    for (const page of pages) {
      const evidence = await sample(page, source, stream);
      expect(evidence.subscribed).toBe(true);
      expect(evidence.bytes).toBeGreaterThan(0);
    }
  }, observe);
  return Promise.all(pages.map(page => sample(page, source, stream)));
}

async function stopped(pages: Page[], source: MediaSource, stream: Stream, before: Awaited<ReturnType<typeof receiving>>) {
  await vi.waitFor(async () => {
    for (const [index, page] of pages.entries()) {
      const evidence = await sample(page, source, stream);
      expect(evidence.subscribed).toBe(false);
      expect(evidence.bytes).toBeGreaterThanOrEqual(before[index].bytes!);
    }
  }, observe);
  const settled = await Promise.all(pages.map(page => sample(page, source, stream)));
  await new Promise(resolve => setTimeout(resolve, 300));
  const later = await Promise.all(pages.map(page => sample(page, source, stream)));
  expect(later).toEqual(settled);
  return later;
}

test.each(sources)('host kick forcibly stops live %s and remaining seated callers recover', async source => {
  await withLocalMediaRoom('anchor-' + crypto.randomUUID(), async sfu => {
    const f = await fixture(sfu, source);
    const stream = await f.publish(f.target);
    const pages = f.receivers.map(({ page }) => page);
    const before = await receiving(pages, source, stream);
    const oldRooms = await Promise.all([f.target.call, f.target.call.screen!].map(roomOf));
    const renewals = f.receivers.map(({ tab }) => waitFor<Renewal>(tab, 'media:rejoin'));
    for (const renewal of renewals) void renewal.catch(() => {});

    const started = Date.now();
    await f.kick();
    await vi.waitFor(async () => {
      for (const page of [f.target.page, ...pages]) expect(await state(page)).toBe('disconnected');
      expect(await sfu.service.listRooms(oldRooms)).toEqual([]);
    }, observe);
    const after = await stopped(pages, source, stream, before);
    const stoppedAfterMs = Date.now() - started;
    const notices = await Promise.all(renewals);
    for (const [index, notice] of notices.entries()) {
      const { call } = f.receivers[index];
      expect(notice).toMatchObject({ grantId: call.grantId, mediaEpoch: call.mediaEpoch,
        nextMediaEpoch: call.mediaEpoch + 1 });
    }

    const [host, peer] = await Promise.all(f.receivers.map(({ tab }) => f.enter(tab)));
    for (const [index, caller] of [host, peer].entries()) {
      expect(caller.call.grantId).not.toBe(f.receivers[index].call.grantId);
      expect(caller.call.mediaEpoch).toBe(notices[index].nextMediaEpoch);
      expect(oldRooms).not.toContain(await roomOf(credential(caller.call, source)));
      expect(await state(caller.page)).toBe('connected');
    }
    await runJob('media');
    const recovered = await receiving([peer.page], source, await f.publish(host));
    await f.studyContinues(true);
    console.info('085 forced source stop', { source, stoppedAfterMs, beforeBytes: before.map(x => x.bytes),
      settledBytes: after.map(x => x.bytes), recoveredBytes: recovered[0].bytes, ...sfu.versions });
  });
}, 60000);

test.each(sources)('voluntary %s disable stops the track without rotating the call', async source => {
  await withLocalMediaRoom('anchor-' + crypto.randomUUID(), async sfu => {
    const f = await fixture(sfu, source);
    const stream = await f.publish(f.target);
    const pages = f.receivers.map(({ page }) => page);
    const before = await receiving(pages, source, stream);
    const started = Date.now();
    expect(await f.setSource(f.target, false)).toMatchObject({ ok: true, data: { status: 'stopped' } });
    const after = await stopped(pages, source, stream, before);
    const stoppedAfterMs = Date.now() - started;
    for (const page of [f.target.page, ...pages]) expect(await state(page)).toBe('connected');
    const room = await roomOf(credential(f.target.call, source));
    const publisher = await sfu.service.getParticipant(room, stream.identity);
    expect(publisher.tracks.every(track => track.sid !== stream.trackSid)).toBe(true);
    expect(publisher.permission?.canPublish).toBe(false);
    await f.studyContinues(false);
    console.info('085 voluntary source stop', { source, stoppedAfterMs, beforeBytes: before.map(x => x.bytes),
      settledBytes: after.map(x => x.bytes), ...sfu.versions });
  });
}, 60000);
