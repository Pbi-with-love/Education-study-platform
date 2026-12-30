import { expect, test } from 'vitest';
import { runServerRoutingProof } from '../../helpers/media/server-routing.ts';
import type { ReceiverEvidence } from '../../helpers/media/watch-browser.ts';

function hasAudioAndCamera(receiver: ReceiverEvidence) {
  expect(receiver.microphone.bytes).toBeGreaterThan(0);
  expect(receiver.microphone.audioEnergy).toBeGreaterThan(0);
  expect(receiver.camera.bytes).toBeGreaterThan(0);
  expect(receiver.camera.colors.length).toBeGreaterThan(1);
}

function hasScreen(receiver: ReceiverEvidence) {
  expect(receiver.screen.bytes).toBeGreaterThan(0);
  expect(receiver.screen.frames).toBeGreaterThan(0);
  expect(receiver.screen.colors.length).toBeGreaterThan(1);
}

test('default subscriptions preserve the normal Watch mix with the observed server topology', async () => {
  const { singleRoom, selected } = await runServerRoutingProof();
  hasAudioAndCamera(singleRoom.seated);
  hasAudioAndCamera(singleRoom.watch);
  hasScreen(singleRoom.seated);

  const exposed = singleRoom.watch.screen.bytes > 0 || singleRoom.watch.screen.frames > 0;
  if (exposed) {
    hasScreen(singleRoom.watch);
    expect(selected.topology).toBe('split');
    expect(selected.cameraMicSources).toEqual(['camera', 'microphone']);
    expect(selected.seatedScreenSources).toEqual(['screen_share']);
  } else {
    expect(selected.topology).toBe('single');
  }

  hasAudioAndCamera(selected.initial.seated);
  hasScreen(selected.initial.seated);
  hasAudioAndCamera(selected.restarted.seated);
  hasScreen(selected.restarted.seated);
  expect(selected.restarted.seated.screen.subscriptions).toBeGreaterThan(selected.initial.seated.screen.subscriptions);
  expect(selected.restarted.seated.screen.colors.length).toBeGreaterThan(selected.initial.seated.screen.colors.length);
  expect(selected.screenStopped).toBe(true);
  for (const watcher of [
    selected.initial.watch, selected.lateWatch, selected.stoppedWatch,
    selected.restarted.watch, selected.restartedLateWatch, selected.reconnectedWatch,
  ]) {
    hasAudioAndCamera(watcher);
    expect(watcher.screen).toMatchObject({ bytes: 0, frames: 0, subscriptions: 0, colors: [] });
  }
}, 90000);
