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

type MeasuredScreen = ReceiverEvidence & { screen: { bytes: number; frames: number } };

function requireScreenCounters(receiver: ReceiverEvidence): MeasuredScreen {
  const { bytes, frames } = receiver.screen;
  if (bytes === null || frames === null) throw new Error('Single-room screen telemetry is incomplete');
  return { ...receiver, screen: { ...receiver.screen, bytes, frames } };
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

async function observe(page: Page, ready: (receiver: ReceiverEvidence) => boolean, phase = 'playback') {
  let evidence: ReceiverEvidence | undefined;
  for (let attempt = 0; attempt < 80; attempt++) {
    evidence = await sample(page);
    if (ready(evidence)) return evidence;
    await setTimeout(100);
  }
  throw new Error(`Synthetic media did not progress during ${phase}: ${JSON.stringify(evidence)}`);
}

function hasAudioCamera(receiver: ReceiverEvidence) {
  return (receiver.microphone.bytes ?? 0) > 0 && (receiver.microphone.audioEnergy ?? 0) > 0
    && (receiver.camera.bytes ?? 0) > 0 && (receiver.camera.frames ?? 0) >= 12 && receiver.camera.colors.length > 1;
}

function hasScreen(receiver: ReceiverEvidence) {
  return (receiver.screen.bytes ?? 0) > 0 && (receiver.screen.frames ?? 0) > 0 && receiver.screen.colors.length > 1;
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

function progress(media: ReceiverEvidence): MediaProgress {
  return { audioBytes: media.microphone.bytes, videoBytes: media.camera.bytes, videoFrames: media.camera.frames };
}

async function sample(page: Page) {
  return page.evaluate(() => window.sampleWatchProof());
}

async function freshWatch(page: Page, phase: string) {
  const before = progress(await observe(page, hasAudioCamera));
  const evidence = await observe(page, (media) => hasAudioCamera(media) && hasFreshMedia(before, progress(media)));
  console.info('Watch phase receive counters', { phase, before, after: progress(evidence), screen: evidence.screen });
  return evidence;
}

async function confirmSplitWatch(room: LocalMediaRoom, evidence: ReceiverEvidence) {
  const sources = await configuredSources(room);
  if (sources.join(',') !== 'camera,microphone' || evidence.screen.bytes !== 0 || evidence.screen.frames !== 0
    || evidence.screen.receiverCount !== 0 || evidence.screen.subscriptions !== 0) {
    throw new Error('Watch screen exclusion lacks native and SFU corroboration');
  }
}

async function reconnectWatch(room: LocalMediaRoom, watch: Page) {
  const before = await room.service.getParticipant(room.name, 'watch');
  await watch.evaluate(() => {
    window.fixtureReconnectEvents.length = 0;
    window.interruptFixtureSignal();
  });
  const reconnected = await watch.waitForFunction(() => window.fixtureReconnectEvents.includes('reconnected'),
    undefined, { timeout: 10000 });
  await reconnected.dispose();
  const after = await room.service.getParticipant(room.name, 'watch');
  const browser = await watch.evaluate(() => ({
    sid: window.watchProofRoom.localParticipant.sid, events: window.fixtureReconnectEvents,
  }));
  if (before.identity !== after.identity || browser.sid !== after.sid
    || !isSameSdkReconnect(before.sid, after.sid, browser.events)) {
    throw new Error('SDK did not reconnect the same authorized Watch participant');
  }
  console.info('Same-participant SDK reconnect', { events: browser.events, sameInstance: true });
}

async function exerciseRouting(
  cameraMicRoom: LocalMediaRoom,
  screenRoom: LocalMediaRoom,
  screenPublisher: Page,
  receivers: Receivers,
  first: Pair,
): Promise<SelectedRouting> {
  const { seatedAv, seatedScreen, watch } = receivers;
  const initial = { seated: first.seated, watch: await freshWatch(watch, 'initial') };
  const late = await cameraMicRoom.join('watch-late', { canSubscribe: true });
  const lateWatch = await freshWatch(late, 'late');
  const cameraMicSources = await configuredSources(cameraMicRoom);
  const seatedScreenSources = await configuredSources(screenRoom);
  const split = cameraMicRoom.name !== screenRoom.name;
  if (split) {
    await confirmSplitWatch(cameraMicRoom, initial.watch);
    await confirmSplitWatch(cameraMicRoom, lateWatch);
  }

  await screenPublisher.evaluate(() => window.stopSyntheticScreen());
  const unpublished = await seatedScreen.waitForFunction(() => {
    const { LivekitClient, watchProofRoom } = window;
    return !watchProofRoom.remoteParticipants.get('publisher')
      ?.getTrackPublication(LivekitClient.Track.Source.ScreenShare);
  }, undefined, { timeout: 5000 });
  await unpublished.dispose();
  const screenStopped = !(await screenRoom.service.getParticipant(screenRoom.name, 'publisher'))
    .tracks.some(({ source }) => source === TrackSource.SCREEN_SHARE);
  const stoppedWatch = await freshWatch(watch, 'screen stopped');
  if (split) await confirmSplitWatch(cameraMicRoom, stoppedWatch);

  await screenPublisher.evaluate(() => window.publishSyntheticProofMedia(['screen'], true));
  const restartedSeated = await seatedEvidence(seatedAv, seatedScreen,
    ({ screen }) => screen.subscriptions > initial.seated.screen.subscriptions
      && screen.colors.length >= initial.seated.screen.colors.length + 2
      && increased(initial.seated.screen.bytes, screen.bytes)
      && increased(initial.seated.screen.frames, screen.frames));
  const [restartedWatch, restartedLateWatch] = await Promise.all([
    freshWatch(watch, 'screen restarted'), freshWatch(late, 'screen restarted, late Watch'),
  ]);
  if (split) {
    await confirmSplitWatch(cameraMicRoom, restartedWatch);
    await confirmSplitWatch(cameraMicRoom, restartedLateWatch);
  }

  await reconnectWatch(cameraMicRoom, watch);
  const screenAfterReconnect = (await observe(seatedScreen, hasScreen, 'seated screen after SDK reconnect')).screen;
  const [reconnectedWatch] = await Promise.all([
    freshWatch(watch, 'SDK reconnected'),
    observe(seatedScreen, ({ screen }) => increased(screenAfterReconnect.bytes, screen.bytes)
      && increased(screenAfterReconnect.frames, screen.frames), 'seated screen progression after SDK reconnect'),
  ]);
  if (split) await confirmSplitWatch(cameraMicRoom, reconnectedWatch);

  return {
    topology: split ? 'split' : 'single',
    cameraMicSources, seatedScreenSources, initial, lateWatch, screenStopped, stoppedWatch,
    restarted: { seated: restartedSeated, watch: restartedWatch },
    restartedLateWatch, reconnectedWatch,
  };
}

export async function runServerRoutingProof(): Promise<{ singleRoom: Pair & { watch: MeasuredScreen }; selected: SelectedRouting }> {
  const single = await withLocalMediaRoom('routing-one-room', async (room) => {
    const publisher = await publish(room, [...avSources, ...screenSources], ['microphone', 'camera', 'screen']);
    const [seated, watch] = await Promise.all([
      room.join('seated', { canSubscribe: true }), room.join('watch', { canSubscribe: true }),
    ]);
    const [seatedMedia, watchMedia] = await Promise.all([
      observe(seated, (media) => hasAudioCamera(media) && hasScreen(media)),
      observe(watch, (media) => hasAudioCamera(media) && media.screen.bytes !== null && media.screen.frames !== null),
    ]);
    const initial = { seated: seatedMedia, watch: requireScreenCounters(watchMedia) };
    console.info('Single room with server settings and default subscriptions', { ...room.versions, ...initial });
    if ((watchMedia.screen.bytes ?? 0) > 0 || (watchMedia.screen.frames ?? 0) > 0) return { initial };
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

function increased(before: number | null, after: number | null) {
  return before !== null && after !== null && after > before;
}

export function hasFreshMedia(before: MediaProgress, after: MediaProgress): boolean {
  return increased(before.audioBytes, after.audioBytes) && increased(before.videoBytes, after.videoBytes)
    && increased(before.videoFrames, after.videoFrames);
}

export function isSameSdkReconnect(before: string, after: string, events: string[]): boolean {
  const started = events.findIndex((event) => event === 'signalReconnecting' || event === 'reconnecting');
  return before.length > 0 && before === after && started >= 0 && events.indexOf('reconnected') > started;
}
