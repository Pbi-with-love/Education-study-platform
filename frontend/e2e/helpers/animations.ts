import type { Page } from '@playwright/test';

export async function waitForFiniteAnimations(page: Page) {
  await page.evaluate(async () => {
    // An animation is created a frame after its element mounts (motion): let it appear first.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const running = document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
  });
}
