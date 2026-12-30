import { expect, test } from 'vitest';
import { runWatchProof } from '../../helpers/media/watch-proof.ts';

test('seated receives all synthetic media and Watch receives mic and camera under the screen ACL', async () => {
  const { seated, watch } = await runWatchProof();

  for (const receiver of [seated, watch]) {
    expect(receiver.microphone.bytes).toBeGreaterThan(0);
    expect(receiver.microphone.audioEnergy).toBeGreaterThan(0);
    expect(receiver.camera.bytes).toBeGreaterThan(0);
    expect(receiver.camera.colors.length).toBeGreaterThan(1);
  }
  expect(seated.screen.bytes).toBeGreaterThan(0);
  expect(seated.screen.colors.length).toBeGreaterThan(1);
  expect(seated.camera.colors).not.toEqual(seated.screen.colors);

  expect(watch.screen).toMatchObject({
    permission: 'not_allowed',
    subscriptions: 0,
    bytes: 0,
    frames: 0,
    colors: [],
  });
}, 60000);
