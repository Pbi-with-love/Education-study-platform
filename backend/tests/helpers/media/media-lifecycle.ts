import { setTimeout } from 'node:timers/promises';
import { TrackSource } from 'livekit-server-sdk';
import type { ParticipantInfo } from 'livekit-server-sdk';
import type { Page } from 'playwright';
import { withLocalMediaRoom } from './local-media-room.ts';
import { publishWatchProofMedia } from './watch-browser.ts';
import type { ReceiverEvidence } from './watch-browser.ts';

declare global {
  interface Window {
    mediaRemovalReason?: string;
  }
}

export interface MediaGrant {
  identity: string;
  grantId: string;
  tab: string;
  instance: string;
  session: string;
  role: 'seated' | 'watch' | 'inspection';
  accessRevision: number;
  epoch: number;
  cancelled?: boolean;
}

interface Permission {
  canSubscribe: boolean;
  canPublish: boolean;
  canPublishData: boolean;
}

interface Removal {
  action: 'kick' | 'ban' | 'preview lock';
  permissionBefore: Permission;
  receivedBytes: number;
  disconnect: string;
  presentAfter: boolean;
  registryAuthorizedAfter: boolean;
  controlBytesBefore: number;
  controlBytesAfter: number;
}

interface LifecycleEvidence {
  initial: Record<string, Permission>;
  afterGrant: Permission;
  control: ReceiverEvidence;
  rejected: Record<string, Permission>;
  subscriptionUpdates: string[];
  removals: Removal[];
}

export function canEnableMedia(current: MediaGrant | undefined, observed: MediaGrant): boolean {
  return current !== undefined
    && !current.cancelled
    && (current.role === 'seated' || current.role === 'watch')
    && current.identity === observed.identity
    && current.grantId === observed.grantId
    && current.tab === observed.tab
    && current.instance === observed.instance
    && current.session === observed.session
    && current.role === observed.role
    && current.accessRevision === observed.accessRevision
    && current.epoch === observed.epoch;
}

const roomName = 'trusted-media-lifecycle';
const denied = { canSubscribe: false, canPublish: false, canPublishData: false };
const subscriber = { ...denied, canSubscribe: true };

function permissionOf(participant: ParticipantInfo): Permission {
  const { permission } = participant;
  if (!permission) throw new Error('SFU did not report participant permissions');
  const { canSubscribe, canPublish, canPublishData } = permission;
  return { canSubscribe, canPublish, canPublishData };
}

async function observePlayback(page: Page, received: (media: ReceiverEvidence) => boolean) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const media = await page.evaluate(() => window.sampleWatchProof());
    if (received(media)) return media;
    await setTimeout(100);
  }
  throw new Error('Authorized participant did not receive expected synthetic media');
}

function hasMicAndCamera(media: ReceiverEvidence) {
  return media.microphone.bytes > 0 && media.camera.colors.length > 1;
}

function hasAllMedia(media: ReceiverEvidence) {
  return hasMicAndCamera(media) && media.screen.colors.length > 1;
}

export async function runMediaLifecycle(): Promise<LifecycleEvidence> {
  return withLocalMediaRoom(roomName, async ({ service, join, versions }) => {
    const currentGrants = new Map<string, MediaGrant>();
    const subscriptionUpdates: string[] = [];
    const initial: Record<string, Permission> = {};
    let previewEnabled = true;

    async function joinCaller(identity: string, role: MediaGrant['role'] = 'seated') {
      const page = await join(identity);
      const participant = await service.getParticipant(roomName, identity);
      initial[identity] = permissionOf(participant);
      const observed: MediaGrant = {
        identity, role, grantId: `${identity}-grant`, tab: `${identity}-tab`,
        instance: participant.sid, session: 'local-session', accessRevision: 1, epoch: 1,
      };
      currentGrants.set(identity, { ...observed });
      return { page, observed };
    }

    function registryAllows(observed: MediaGrant) {
      return (observed.role !== 'watch' || previewEnabled)
        && canEnableMedia(currentGrants.get(observed.identity), observed);
    }

    async function enableAfterJoin(observed: MediaGrant) {
      if (!registryAllows(observed)) return;
      await service.updateParticipant(roomName, observed.identity, { permission: subscriber });
      subscriptionUpdates.push(observed.identity);
    }

    const publisher = await joinCaller('publisher');
    await enableAfterJoin(publisher.observed);
    // This trusted fixture has a separate source grant for its synthetic tracks.
    if (!registryAllows(publisher.observed)) throw new Error('Synthetic publisher grant is inactive');
    await service.updateParticipant(roomName, 'publisher', {
      permission: {
        ...subscriber, canPublish: true,
        canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE],
      },
    });
    await publisher.page.evaluate(publishWatchProofMedia, {
      seated: ['seated', 'kick-seat', 'ban-seat'], watch: ['watch'],
    });

    const seated = await joinCaller('seated');
    await enableAfterJoin(seated.observed);
    const afterGrant = permissionOf(await service.getParticipant(roomName, 'seated'));
    const control = await observePlayback(seated.page, hasAllMedia);

    const cancelled = await joinCaller('cancelled');
    currentGrants.set('cancelled', { ...cancelled.observed, cancelled: true });
    await enableAfterJoin(cancelled.observed);

    const stale = await joinCaller('stale');
    currentGrants.set('stale', { ...stale.observed, accessRevision: stale.observed.accessRevision + 1 });
    await enableAfterJoin(stale.observed);
    const rejected = {
      cancelled: permissionOf(await service.getParticipant(roomName, 'cancelled')),
      stale: permissionOf(await service.getParticipant(roomName, 'stale')),
    };

    const removals: Removal[] = [];
    const scenarios = [
      { action: 'kick', identity: 'kick-seat', role: 'seated' },
      { action: 'ban', identity: 'ban-seat', role: 'seated' },
      { action: 'preview lock', identity: 'watch', role: 'watch' },
    ] as const;
    for (const { action, identity, role } of scenarios) {
      const { page, observed } = await joinCaller(identity, role);
      await enableAfterJoin(observed);
      const before = await observePlayback(page, role === 'seated' ? hasAllMedia : hasMicAndCamera);
      const permissionBefore = permissionOf(await service.getParticipant(roomName, identity));
      const controlBytesBefore = await seated.page.evaluate(async () => (await window.sampleWatchProof()).camera.bytes);

      await page.evaluate(() => {
        const { DisconnectReason, RoomEvent } = window.LivekitClient;
        window.watchProofRoom.once(RoomEvent.Disconnected, (reason) => {
          window.mediaRemovalReason = reason === undefined ? 'UNREPORTED' : DisconnectReason[reason];
        });
      });
      if (action === 'kick') currentGrants.delete(identity);
      if (action === 'ban') currentGrants.set(identity, { ...observed, cancelled: true });
      if (action === 'preview lock') previewEnabled = false;
      await service.removeParticipant(roomName, identity);

      const disconnect = await page.waitForFunction(() => window.mediaRemovalReason, undefined, { timeout: 5000 });
      const presentAfter = (await service.listParticipants(roomName))
        .some((participant) => participant.sid === observed.instance);
      const afterRemoval = await seated.page.evaluate(() => window.sampleWatchProof());
      const after = await observePlayback(seated.page, ({ camera }) => camera.bytes > afterRemoval.camera.bytes);
      removals.push({
        action, permissionBefore, receivedBytes: before.microphone.bytes,
        disconnect: String(await disconnect.jsonValue()),
        presentAfter,
        registryAuthorizedAfter: registryAllows(observed),
        controlBytesBefore, controlBytesAfter: after.camera.bytes,
      });
      await disconnect.dispose();
    }

    const result = { initial, afterGrant, control, rejected, subscriptionUpdates, removals };
    console.info('Trusted media lifecycle evidence', { ...versions, ...result });
    return result;
  });
}

export function bindMediaGrant(_current: MediaGrant | undefined, _expected: MediaGrant,
  _participant: { identity: string; sid: string }): MediaGrant | undefined {
  throw new Error('Pre-issued fixture binding is missing');
}

export async function completeMediaGrant(_current: () => boolean, _enable: () => Promise<void>,
  _compensate: () => Promise<void>): Promise<boolean> {
  throw new Error('Post-update grant recheck is missing');
}
