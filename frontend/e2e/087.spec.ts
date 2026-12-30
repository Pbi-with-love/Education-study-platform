import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SHOTS_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '087');

async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

test.describe('Spec 087 — fe-room-video layouts and lifecycle', () => {
  test('renders desktop (1440, 1024) and phone (375, 320) layouts with click-only Join video, no auto-capture, Deep focus, and Dashboard Return', async ({
    page,
  }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);

    // Pre-seed remembered camera & mic preferences to prove they never auto-start
    await page.addInitScript(() => {
      window.localStorage.setItem('nexus:pref:camera', 'true');
      window.localStorage.setItem('nexus:pref:microphone', 'true');
      (window as unknown as { __gumCalls: number }).__gumCalls = 0;
      const orig = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async (constraints: MediaStreamConstraints) => {
            (window as unknown as { __gumCalls: number }).__gumCalls += 1;
            if (orig) return orig(constraints);
            throw new DOMException('Denied', 'NotAllowedError');
          },
          getDisplayMedia: async () => {
            throw new DOMException('Denied', 'NotAllowedError');
          },
        },
      });
    });

    await signIn(page);
    await page.goto('/rooms/dsa-graph-sprint');

    // Preview must not have legacy camera/mic toggles and must not trigger getUserMedia
    await expect(page.getByRole('button', { name: /^Join room$/i })).toBeVisible();
    await expect(page.getByRole('switch', { name: /^Camera$/i })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: /^Microphone$/i })).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __gumCalls: number }).__gumCalls)).toBe(0);

    // Enter room -> no auto-capture, Join video visible in dark right column
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Join video$/i })).toBeVisible();
    await expect(page.getByText('Study together')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __gumCalls: number }).__gumCalls)).toBe(0);

    // Capture screenshots at 1440, 1024, 375, and 320 and check zero horizontal overflow
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    for (const [label, size] of [
      ['1440', { width: 1440, height: 900 }],
      ['1024', { width: 1024, height: 768 }],
      ['375', { width: 375, height: 812 }],
      ['320', { width: 320, height: 568 }],
    ] as const) {
      await page.setViewportSize(size);
      await expect(page.getByRole('button', { name: /^Join video$/i })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow at ${label}px`).toBe(false);
      await page.screenshot({
        path: path.join(SHOTS_DIR, `e2e-room-${label}.png`),
        animations: 'disabled',
      });
    }

    await page.setViewportSize({ width: 1440, height: 900 });

    // Deep focus toggle while idle enters Deep focus and exits cleanly
    await page.getByRole('button', { name: /Deep focus/i }).click();
    await expect(page.getByRole('button', { name: /Exit focus/i })).toBeVisible();
    await page.getByRole('button', { name: /Exit focus/i }).click();
    await expect(page.getByRole('button', { name: /^Join video$/i })).toBeVisible();

    // Navigate to Dashboard -> persistent bar with Return
    await page.getByRole('button', { name: /Dashboard/i }).first().click();
    await expect(page.getByRole('button', { name: /^Return$/i })).toBeVisible();
    await page.getByRole('button', { name: /^Return$/i }).click();
    await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();
  });
});
