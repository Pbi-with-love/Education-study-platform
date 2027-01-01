import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { TrackSource } from 'livekit-server-sdk';
import type { Page } from 'playwright';
import { verifiedGrant, withLocalMediaRoom } from './local-media-room.ts';
import type { LocalMediaRoom } from './local-media-room.ts';
import { completeMediaGrant } from './media-lifecycle.ts';
import { attemptEntry, inboundPayload, observeForeignMedia, refreshedCredential } from './replay-client.ts';
import type { ReplayEvidence } from './replay-client.ts';

const denied = { canSubscribe: false, canPublish: false, canPublishData: false };
const subscriber = { ...denied, canSubscribe: true };
const avSources = [TrackSource.MICROPHONE, TrackSource.CAMERA];

export type Revocation = 'kick' | 'ban' | 'preview lock';
type Attempts = Record<string, ReplayEvidence>;

async function publishers(av: LocalMediaRoom, screen: LocalMediaRoom) {
  const [avPage, screenPage] = await Promise.all([
    av.join('publisher', { canPublish: true, canPublishData: true, canPublishSources: avSources }),
    screen.join('publisher', { canPublish: true, canPublishSources: [TrackSource.SCREEN_SHARE] }),
  ]);
  const [, screenTracks] = await Promise.all([
    avPage.evaluate(() => window.publishSyntheticProofMedia(['microphone', 'camera'])),
    screenPage.evaluate(() => window.publishSyntheticProofMedia(['screen'])),
  ]);
  return { avPage, screenTracks };
}

async function receiving(page: Page, above = 0) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const { bytes } = await inboundPayload(page);
    if (bytes > above) return bytes;
    await setTimeout(100);
  }
  throw new Error('Authorized control receives no media');
}

// Joins denied, is granted by the server, and keeps both genuine credentials in memory only.
async function grantedCaller(room: LocalMediaRoom, identity: string) {
  const original = await room.mint(identity);
  const page = await room.enter(original);
  await room.service.updateParticipant(room.name, identity, { permission: subscriber });
  const refreshed = await refreshedCredential(page, original);
  await receiving(page);
  return { page, tokens: { original, refreshed } };
}

async function replayAll(room: LocalMediaRoom, tokens: Record<string, string>, label: string, requestedRoom?: string) {
  const attempts: Attempts = {};
  for (const [kind, jwt] of Object.entries(tokens)) {
    attempts[`${label}, ${kind}`] = await attemptEntry(await room.openClient(), { jwt, requestedRoom });
  }
  return attempts;
}

// Strategy A: the backend only removes the caller. `detectMs` models noticing a returning participant.
export async function runRemovalReplay(detectMs: number | null) {
  return withLocalMediaRoom(`removal-${randomUUID()}`, async (av) => {
    const screen = await av.provision(`screen-${randomUUID()}`);
    await publishers(av, screen);
    const { tokens } = await grantedCaller(av, 'target');
    await av.service.removeParticipant(av.name, 'target');
    const guard = new AbortController();
    const watching = (async () => {
      while (detectMs !== null && !guard.signal.aborted) {
        if ((await av.service.listParticipants(av.name)).some(({ identity }) => identity === 'target')) {
          await setTimeout(detectMs);
          await av.service.removeParticipant(av.name, 'target').catch(() => { /* already gone */ });
        }
        await setTimeout(10);
      }
    })();
    try {
      return await replayAll(av, tokens, 'after removal');
    } finally {
      guard.abort();
      await watching;
    }
  });
}

// Strategy B: retire both rooms first, then provision fresh opaque rooms for the remaining callers.
export async function runRotationReplay(action: Revocation) {
  return withLocalMediaRoom(`av-${randomUUID()}`, async (av) => {
    const { service } = av;
    const screen = await av.provision(`screen-${randomUUID()}`);
    await publishers(av, screen);
    const control = await av.join('control', { canSubscribe: true });
    await receiving(control);
    // Preview lock affects a watcher, who never holds a screen credential.
    const callers = [{ room: av, ...await grantedCaller(av, 'target') }];
    if (action !== 'preview lock') callers.push({ room: screen, ...await grantedCaller(screen, 'target') });

    const racers = await Promise.all(callers.flatMap(({ room, tokens }) =>
      Object.entries(tokens).map(async ([kind, jwt]) => ({ room, kind, jwt, page: await room.openClient() }))));
    const racing = Promise.all(racers.map(async ({ room, kind, jwt, page }) =>
      [`racing ${room === av ? 'av' : 'screen'}, ${kind}`, await attemptEntry(page, { jwt })] as const));
    await Promise.all([av.name, screen.name].map((name) => service.deleteRoom(name)));
    // The baseline is the caller's disconnect, not the server's answer: packets sent before removal are
    // counted late on a slow machine. The test bounds how long after the answer that disconnect may come.
    const deletedAt = Date.now();
    const liveAtRetirement = await Promise.all(callers.map(async ({ page }) => {
      const [atAnswer, disconnectMs] = await Promise.all([
        inboundPayload(page),
        page.waitForFunction(() => window.watchProofRoom.state === 'disconnected').then(() => Date.now() - deletedAt),
      ]);
      await inboundPayload(page); // drains a sample that may have started before the disconnect
      const { bytes } = await inboundPayload(page);
      return { bytes, disconnectMs, bytesInGap: bytes - atAnswer.bytes };
    }));
    const attempts: Attempts = Object.fromEntries(await racing);
    const retired = await Promise.all(callers.map(async ({ page }, index) => ({
      bytesAfterRetirement: (await inboundPayload(page)).bytes - liveAtRetirement[index].bytes,
      state: await page.evaluate(() => window.watchProofRoom.state as string),
      disconnectMs: liveAtRetirement[index].disconnectMs,
      bytesInGap: liveAtRetirement[index].bytesInGap,
    })));
    for (const { room, tokens } of callers) {
      Object.assign(attempts, await replayAll(room, tokens, `between ${room === av ? 'av' : 'screen'}`));
    }

    const freshAv = await av.provision(`av-${randomUUID()}`);
    const freshScreen = await av.provision(`screen-${randomUUID()}`);
    const { avPage } = await publishers(freshAv, freshScreen);
    const [resumedAv, resumedScreen] = await Promise.all([
      freshAv.join('control', { canSubscribe: true }), freshScreen.join('control', { canSubscribe: true }),
    ]);
    await Promise.all([resumedAv, resumedScreen].map(observeForeignMedia));
    await avPage.evaluate(() => window.watchProofRoom.localParticipant.publishData(new Uint8Array([7]), { reliable: true }));
    const before = [await receiving(resumedAv), await receiving(resumedScreen)];
    for (const { room, tokens } of callers) {
      const fresh = room === av ? freshAv : freshScreen;
      const label = room === av ? 'av' : 'screen';
      Object.assign(attempts,
        await replayAll(room, tokens, `after ${label}`),
        await replayAll(room, tokens, `after ${label}, naming the fresh room`, fresh.name));
    }
    const controlProgress = [
      await receiving(resumedAv, before[0]) - before[0], await receiving(resumedScreen, before[1]) - before[1],
    ];
    const grants = await Promise.all(callers.flatMap(({ tokens }) => Object.values(tokens)).map(verifiedGrant));
    const rooms = await service.listRooms();
    const members = await Promise.all([freshAv, freshScreen].map(async ({ name }) =>
      (await service.listParticipants(name)).map(({ identity }) => identity).sort()));
    return {
      attempts, retired, controlProgress, members,
      observed: await Promise.all([resumedAv, resumedScreen].map((page) => page.evaluate(() => window.foreignMedia))),
      // verifiedGrant throws on an expired or invalid credential, so refusal is not an expiry artefact.
      validCredentials: grants.length,
      oldRoomsListed: rooms.filter(({ name }) => name === av.name || name === screen.name).length,
    };
  });
}

export async function runScreenRoomDenial(prepareRefreshedPage?: (page: Page) => Promise<void>) {
  return withLocalMediaRoom(`av-${randomUUID()}`, async (av) => {
    const { service } = av;
    const screen = await av.provision(`screen-${randomUUID()}`);
    const { screenTracks } = await publishers(av, screen);
    const seated = await screen.join('seated', { canSubscribe: true });
    const before = await receiving(seated);
    await observeForeignMedia(seated);
    const { tokens } = await grantedCaller(av, 'watch');
    const publisher = await service.getParticipant(screen.name, 'publisher');
    const explicitTracks = { participantSid: publisher.sid, trackSids: [screenTracks.screen!] };

    const [header, payload, signature] = tokens.refreshed.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { video: { room: string } };
    claims.video.room = screen.name;
    const forged = [header, Buffer.from(JSON.stringify(claims)).toString('base64url'), signature].join('.');

    const screenMembers = new Set<string>();
    const sampling = new AbortController();
    const sampler = (async () => {
      while (!sampling.signal.aborted) {
        for (const { identity } of await service.listParticipants(screen.name)) screenMembers.add(identity);
        await setTimeout(20);
      }
    })();
    const attempts: Attempts = {};
    try {
      for (const [kind, jwt] of Object.entries({ ...tokens, forged })) {
        const namedRoom = await av.openClient();
        const requireScreenEvidence = kind === 'refreshed';
        if (requireScreenEvidence) await prepareRefreshedPage?.(namedRoom);
        const options = { jwt, explicitTracks, requireScreenEvidence };
        attempts[`${kind}, naming the screen room`] = await attemptEntry(namedRoom, { ...options, requestedRoom: screen.name });
        attempts[`${kind}, explicit screen track`] = await attemptEntry(await av.openClient(), options);
      }
    } finally {
      sampling.abort();
      await sampler;
    }
    return {
      attempts, avRoom: av.name, screenMembers: [...screenMembers].sort(),
      seatedProgress: await receiving(seated, before) - before,
      foreign: await seated.evaluate(() => window.foreignMedia),
    };
  });
}

// The grant is cancelled after UpdateParticipant was sent and before the backend rechecks it.
export async function runCancelledGrant(mode: 'compensate' | 'remove on cancel' | 'retire room on cancel', recheckMs: number, trials: number) {
  return withLocalMediaRoom(`cancel-${randomUUID()}`, async (av) => {
    const { service } = av;
    const screen = await av.provision(`screen-${randomUUID()}`);
    if (mode !== 'retire room on cancel') await publishers(av, screen);
    const results: { bytes: number; uncounted: number; canSubscribe: boolean; present: boolean }[] = [];
    let applied = 0;
    let subscribed = 0;
    for (let trial = 0; trial < trials; trial++) {
      const identity = `caller-${trial}`;
      let room = av;
      if (mode === 'retire room on cancel') {
        room = await av.provision(`cancel-${randomUUID()}`);
        await publishers(room, await av.provision(`screen-${randomUUID()}`));
      }
      const { name } = room;
      const page = await room.join(identity);
      let cancelled = false;
      let removal: Promise<void> | undefined;
      await completeMediaGrant(
        () => !cancelled,
        async () => {
          const update = service.updateParticipant(name, identity, { permission: subscriber });
          cancelled = true;
          if (mode === 'remove on cancel') removal = service.removeParticipant(name, identity);
          if (mode === 'retire room on cancel') removal = service.deleteRoom(name);
          // The removal may win, in which case the SFU has no participant left to enable.
          try {
            if ((await update).permission?.canSubscribe) applied += 1;
          } catch (error) {
            if (mode === 'compensate') throw error;
          }
          await setTimeout(recheckMs);
        },
        async () => {
          if (mode === 'compensate') await service.updateParticipant(name, identity, { permission: denied });
        },
      );
      await removal;
      await setTimeout(1000);
      const { bytes, uncounted: unmeasured, subscriptions } = await inboundPayload(page);
      subscribed += subscriptions;
      // After a removal the counters may be gone, so any subscription at all fails the trial.
      const uncounted = mode === 'compensate' ? unmeasured : unmeasured + subscriptions;
      const participant = (await service.listParticipants(name).catch((error: { status?: number }) => {
        if (error.status === 404) return [];
        throw error;
      })).find((entry) => entry.identity === identity);
      results.push({ bytes, uncounted, canSubscribe: participant?.permission?.canSubscribe ?? false, present: !!participant });
    }
    console.info('Cancelled grant controls', { mode, recheckMs, trials, applied, subscribed });
    if (applied === 0) throw new Error('The SFU never applied the grant, so nothing was cancelled in flight');
    if (mode === 'compensate' && recheckMs >= 300 && subscribed === 0) {
      throw new Error('The slow recheck never opened a subscription, so the control is missing');
    }
    return results;
  });
}
