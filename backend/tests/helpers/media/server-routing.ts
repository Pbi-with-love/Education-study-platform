import { setTimeout } from 'node:timers/promises';
import { TrackSource } from 'livekit-server-sdk';
import type { Page } from 'playwright';
import { withLocalMediaRoom } from './local-media-room.ts';
import type { LocalMediaRoom } from './local-media-room.ts';
import type { ReceiverEvidence, SyntheticSource } from './watch-browser.ts';

interface Pair {
  seated: ReceiverEvidence;
  watch: ReceiverEvidence;
}

interface SelectedRouting {
  topology: 'single' | 'split';
  cameraMicSources: string[];
  seatedScreenSources: string[];
  initial: Pair;
  lateWatch: ReceiverEvidence;
  screenStopped: boolean;
  stoppedWatch: ReceiverEvidence;
  restarted: Pair;
  restartedLateWatch: ReceiverEvidence;
  reconnectedWatch: ReceiverEvidence;
}

async function observe(page: Page, ready: (receiver: ReceiverEvidence) => boolean) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const evidence = await page.evaluate(() => window.sampleWatchProof());
    if (ready(evidence)) return evidence;
    await setTimeout(100);
  }
  throw new Error('Synthetic media did not reach the authorized fixture');
}

function hasAudioCamera(receiver: ReceiverEvidence) {
  return receiver.microphone.audioEnergy > 0 && receiver.camera.frames >= 12 && receiver.camera.colors.length > 1;
}

function hasScreen(receiver: ReceiverEvidence) {
  return receiver.screen.frames > 0 && receiver.screen.colors.length > 1;
}

const avSources = [TrackSource.MICROPHONE, TrackSource.CAMERA];
const screenSources = [TrackSource.SCREEN_SHARE];

async function publish(room: LocalMediaRoom, permitted: TrackSource[], sources: SyntheticSource[]) {
  const page = await room.join('publisher', { canPublish: true, canPublishSources: permitted });
  await page.evaluate((sources) => window.publishSyntheticProofMedia(sources), sources);
  return page;
}

async function seatedEvidence(av: Page, screen: Page, screenReady = hasScreen): Promise<ReceiverEvidence> {
  const [avMedia, screenMedia] = await Promise.all([observe(av, hasAudioCamera), observe(screen, screenReady)]);
  return { ...avMedia, screen: screenMedia.screen };
}

async function configuredSources(room: LocalMediaRoom) {
  const participant = await room.service.getParticipant(room.name, 'publisher');
  const name = (source: TrackSource) => TrackSource[source].toLowerCase();
  const published = participant.tracks.map(({ source }) => name(source)).sort();
  const granted = participant.permission?.canPublishSources.map(name).sort();
  if (JSON.stringify(granted) !== JSON.stringify(published)) {
    throw new Error('Published synthetic sources differ from the server publishing grant');
  }
  return published;
}

interface Receivers {
  seatedAv: Page;
  seatedScreen: Page;
  watch: Page;
}

async function exerciseRouting(
  cameraMicRoom: LocalMediaRoom,
  screenRoom: LocalMediaRoom,
  screenPublisher: Page,
  receivers: Receivers,
  initial: Pair,
): Promise<SelectedRouting> {
  const { seatedAv, seatedScreen, watch } = receivers;
  const late = await cameraMicRoom.join('watch-late', { canSubscribe: true });
  const lateWatch = await observe(late, hasAudioCamera);
  const cameraMicSources = await configuredSources(cameraMicRoom);
  const seatedScreenSources = await configuredSources(screenRoom);

  await screenPublisher.evaluate(() => window.stopSyntheticScreen());
  const unpublished = await seatedScreen.waitForFunction(() => {
    const { LivekitClient, watchProofRoom } = window;
    return !watchProofRoom.remoteParticipants.get('publisher')
      ?.getTrackPublication(LivekitClient.Track.Source.ScreenShare);
  }, undefined, { timeout: 5000 });
  await unpublished.dispose();
  const screenStopped = !(await screenRoom.service.getParticipant(screenRoom.name, 'publisher'))
    .tracks.some(({ source }) => source === TrackSource.SCREEN_SHARE);
  const stoppedWatch = await observe(watch, (media) => hasAudioCamera(media)
    && media.camera.frames > initial.watch.camera.frames);

  await screenPublisher.evaluate(() => window.publishSyntheticProofMedia(['screen'], true));
  const restartedSeated = await seatedEvidence(seatedAv, seatedScreen,
    ({ screen }) => screen.subscriptions > initial.seated.screen.subscriptions
      && screen.colors.length >= initial.seated.screen.colors.length + 2);
  const [restartedWatch, restartedLateWatch] = await Promise.all([
    observe(watch, hasAudioCamera), observe(late, hasAudioCamera),
  ]);

  await watch.evaluate(() => window.watchProofRoom.disconnect());
  await watch.context().close();
  const reconnected = await cameraMicRoom.join('watch-new-instance', { canSubscribe: true });
  const [reconnectedWatch] = await Promise.all([
    observe(reconnected, hasAudioCamera),
    observe(seatedScreen, ({ screen }) => screen.frames > restartedSeated.screen.frames),
  ]);

  return {
    topology: cameraMicRoom.name === screenRoom.name ? 'single' : 'split',
    cameraMicSources, seatedScreenSources, initial, lateWatch, screenStopped, stoppedWatch,
    restarted: { seated: restartedSeated, watch: restartedWatch },
    restartedLateWatch, reconnectedWatch,
  };
}

export async function runServerRoutingProof(): Promise<{ singleRoom: Pair; selected: SelectedRouting }> {
  const single = await withLocalMediaRoom('routing-one-room', async (room) => {
    const publisher = await publish(room, [...avSources, ...screenSources], ['microphone', 'camera', 'screen']);
    const [seated, watch] = await Promise.all([
      room.join('seated', { canSubscribe: true }), room.join('watch', { canSubscribe: true }),
    ]);
    const [seatedMedia, watchMedia] = await Promise.all([
      observe(seated, (media) => hasAudioCamera(media) && hasScreen(media)), observe(watch, hasAudioCamera),
    ]);
    const initial = { seated: seatedMedia, watch: watchMedia };
    console.info('Single room with server settings and default subscriptions', { ...room.versions, ...initial });
    if (watchMedia.screen.bytes > 0 || watchMedia.screen.frames > 0) return { initial };
    const selected = await exerciseRouting(
      room, room, publisher, { seatedAv: seated, seatedScreen: seated, watch }, initial,
    );
    return { initial, selected };
  });

  if (single.selected) return { singleRoom: single.initial, selected: single.selected };
  const selected = await withLocalMediaRoom('routing-camera-mic', async (cameraMicRoom) => {
    const screenRoom = await cameraMicRoom.provision('routing-seated-screen');
    const [, screenPublisher] = await Promise.all([
      publish(cameraMicRoom, avSources, ['microphone', 'camera']),
      publish(screenRoom, screenSources, ['screen']),
    ]);
    const [seatedAv, seatedScreen, watch] = await Promise.all([
      cameraMicRoom.join('seated', { canSubscribe: true }),
      screenRoom.join('seated', { canSubscribe: true }),
      cameraMicRoom.join('watch', { canSubscribe: true }),
    ]);
    const [seated, watchMedia] = await Promise.all([
      seatedEvidence(seatedAv, seatedScreen), observe(watch, hasAudioCamera),
    ]);
    const result = await exerciseRouting(
      cameraMicRoom, screenRoom, screenPublisher, { seatedAv, seatedScreen, watch }, { seated, watch: watchMedia },
    );
    const screenRoomParticipants = (await screenRoom.service.listParticipants(screenRoom.name))
      .map(({ identity }) => identity).sort();
    if (screenRoomParticipants.join(',') !== 'publisher,seated') {
      throw new Error('Screen room membership differed from the seated fixture');
    }
    console.info('Split room routing evidence', JSON.stringify({ ...result, screenRoomParticipants }));
    return result;
  });
  return { singleRoom: single.initial, selected };
}

interface MediaProgress {
  audioBytes: number | null;
  videoBytes: number | null;
  videoFrames: number | null;
}

export function hasFreshMedia(_before: MediaProgress, _after: MediaProgress): boolean {
  throw new Error('Per-phase media progression is missing');
}

export function isSameSdkReconnect(_before: string, _after: string, _events: string[]): boolean {
  throw new Error('SDK reconnect verification is missing');
}
