import { setTimeout } from 'node:timers/promises';
import { TrackSource } from 'livekit-server-sdk';
import type { Page } from 'playwright';
import { withLocalMediaRoom } from './local-media-room.ts';
import { publishWatchProofMedia } from './watch-browser.ts';
import type { ReceiverEvidence } from './watch-browser.ts';

async function observe(seated: Page, watch: Page) {
  const usable = (receiver: ReceiverEvidence) => (receiver.microphone.audioEnergy ?? 0) > 0
    && (receiver.microphone.bytes ?? 0) > 0 && (receiver.camera.bytes ?? 0) > 0 && receiver.camera.colors.length > 1;
  let latest: { seated: ReceiverEvidence; watch: ReceiverEvidence } | undefined;
  for (let attempt = 0; attempt < 50; attempt++) {
    const [seatedResult, watchResult] = await Promise.all([
      seated.evaluate(() => window.sampleWatchProof()),
      watch.evaluate(() => window.sampleWatchProof()),
    ]);
    latest = { seated: seatedResult, watch: watchResult };
    if (usable(seatedResult) && usable(watchResult) && seatedResult.screen.colors.length > 1
      && (seatedResult.screen.frames ?? 0) >= 12 && watchResult.screen.permission === 'not_allowed'
      && watchResult.screen.bytes === 0 && watchResult.screen.frames === 0) return latest;
    await setTimeout(200);
  }
  if (!latest) throw new Error('No receiver observations');
  return latest;
}

export async function runWatchProof(): Promise<{ seated: ReceiverEvidence; watch: ReceiverEvidence }> {
  return withLocalMediaRoom('watch-media-proof', async ({ name, join, service, versions }) => {
    const publisher = await join('publisher', {
      canPublish: true,
      canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE],
    });
    await publisher.evaluate(publishWatchProofMedia, { seated: ['seated'], watch: ['watch'] });
    const [seated, watch] = await Promise.all([
      join('seated', { canSubscribe: true }),
      join('watch', { canSubscribe: true }),
    ]);
    const evidence = await observe(seated, watch);
    const publisherInfo = await service.getParticipant(name, 'publisher');
    const watcherInfo = await service.getParticipant(name, 'watch');
    if (!publisherInfo.tracks.some(({ source }) => source === TrackSource.SCREEN_SHARE)
      || !watcherInfo.permission?.canSubscribe || evidence.seated.screen.receiverCount === 0
      || evidence.watch.screen.receiverCount !== 0 || evidence.watch.screen.bytes !== 0
      || evidence.watch.screen.frames !== 0) {
      throw new Error('Configured Watch exclusion lacks native and SFU corroboration');
    }
    console.info('Configured Watch evidence', { ...versions, ...evidence });
    return evidence;
  });
}
