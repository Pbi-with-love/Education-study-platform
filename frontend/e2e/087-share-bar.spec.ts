import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SHOTS_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '087');
const GRANT_1 = '55555555-5555-4555-8555-555555555555';

const FAKE_LIVEKIT_ADAPTER_MODULE = `
export function createBoundedReconnectPolicy() {
  return { nextRetryDelayInMs: () => null };
}
export function createLiveKitRoomAdapter(kind) {
  const listeners = new Map();
  const emit = (event, ...args) => {
    for (const cb of [...(listeners.get(event) ?? [])]) cb(...args);
  };
  return {
    kind,
    canPlaybackAudio: true,
    permissions: { canSubscribe: true, canPublish: true },
    async connect() { emit('connected'); },
    async disconnect() {},
    async publishTrack() {},
    async unpublishTrack() {},
    async unpublishAllLocalTracks() {},
    setSubscribed() {},
    getRemotePublications() { return []; },
    async startAudio() {},
    stopRetries() {},
    on(event, cb) {
      let set = listeners.get(event);
      if (!set) { set = new Set(); listeners.set(event, set); }
      set.add(cb);
      return () => set.delete(cb);
    },
    dispose() { listeners.clear(); },
  };
}
`;

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

async function assertBarLayoutAndHitTests(page: Page, expectedStatusPattern: RegExp) {
  const bar = page.getByRole('region', { name: /Active study room bar/i });
  await expect(bar).toBeVisible();
  await expect(bar).toContainText(expectedStatusPattern);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow, 'no horizontal document overflow').toBe(false);

  const barRect = await bar.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      contentLeft: r.left + parseFloat(cs.paddingLeft),
      contentRight: r.right - parseFloat(cs.paddingRight),
      top: r.top,
      bottom: r.bottom,
    };
  });

  const mobileNavTop = await page.evaluate(() => {
    const navs = [...document.querySelectorAll('nav')];
    const bottomNav = navs.find((n) => getComputedStyle(n).position === 'fixed');
    return bottomNav ? bottomNav.getBoundingClientRect().top : window.innerHeight;
  });

  expect(barRect.bottom, 'bar bottom edge must be at or above mobile nav top').toBeLessThanOrEqual(
    mobileNavTop + 1,
  );

  for (const label of ['Stop sharing', 'Leave call', 'Return']) {
    const btn = bar.getByRole('button', { name: label, exact: true });
    await expect(btn).toBeVisible();
    const box = await btn.boundingBox();
    expect(box, `${label} bounding box`).not.toBeNull();
    expect(box!.x, `${label} left inside bar content box`).toBeGreaterThanOrEqual(
      barRect.contentLeft - 1,
    );
    expect(box!.x + box!.width, `${label} right inside bar content box`).toBeLessThanOrEqual(
      barRect.contentRight + 1,
    );

    const hitText = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el?.closest('button')?.textContent?.trim() ?? '';
      },
      { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
    );
    expect(hitText, `elementFromPoint at ${label} centre`).toBe(label);
  }
}

test.describe('Spec 087 — Mobile Dashboard sharing bar geometry and pending/confirmed labels', () => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
  ]) {
    test(`Dashboard sharing bar fits within content box and passes hit tests at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await installMockApi(page);
      const socket = await installFakeSocketIo(page, { enableMediaAcks: true });

      await page.route('**/src/features/room/media/livekitAdapter.ts*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/javascript',
          body: FAKE_LIVEKIT_ADAPTER_MODULE,
        });
      });

      await page.addInitScript(() => {
        const makeCanvasStream = (withAudio: boolean) => {
          const canvas = document.createElement('canvas');
          canvas.width = 64;
          canvas.height = 64;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#334155';
            ctx.fillRect(0, 0, 64, 64);
          }
          const stream = canvas.captureStream(1);
          if (withAudio) {
            const ac = new AudioContext();
            const dest = ac.createMediaStreamDestination();
            for (const t of dest.stream.getAudioTracks()) stream.addTrack(t);
          }
          return stream;
        };
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: {
            getUserMedia: async (constraints: MediaStreamConstraints) =>
              makeCanvasStream(Boolean(constraints.audio)),
            getDisplayMedia: async () => makeCanvasStream(false),
          },
        });
      });

      await signIn(page);
      await page.goto('/rooms/dsa-graph-sprint');
      await page.getByRole('button', { name: /^Join room$/i }).click();
      await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();

      // Join video, turn on mic + camera, then start screen share (acks as pending)
      await page.getByRole('button', { name: /^Join video$/i }).click();
      await expect(page.getByRole('button', { name: /Leave call/i })).toBeVisible();

      await page.getByRole('button', { name: 'Mic off', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Mic on', exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'Cam off', exact: true }).click();
      await page.getByRole('button', { name: 'Share camera', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Cam on', exact: true })).toBeVisible();

      // Open phone overflow menu to click Share screen
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: /Share screen/i }).click();
      await expect(page.getByText('Starting screen share…')).toBeVisible();

      // Navigate to Dashboard via mobile nav
      await page.getByRole('button', { name: /Dashboard/i }).last().click();

      fs.mkdirSync(SHOTS_DIR, { recursive: true });

      // 1. Measure while pending (longest status text: In call · Mic on · Cam on · Starting screen share)
      await assertBarLayoutAndHitTests(page, /In call · Mic on · Cam on · Starting screen share/);
      await page.screenshot({
        path: path.join(SHOTS_DIR, `share-bar-pending-${viewport.width}.png`),
        animations: 'disabled',
      });

      // 2. Confirm screen share -> verify active label & geometry
      socket.emit('media:source-status', {
        roomId: 'room-1',
        grantId: GRANT_1,
        mediaEpoch: 1,
        source: 'screen_share',
        status: 'active',
        revision: 2,
      });

      await assertBarLayoutAndHitTests(page, /In call · Mic on · Cam on · Sharing screen/);
      await page.screenshot({
        path: path.join(SHOTS_DIR, `share-bar-active-${viewport.width}.png`),
        animations: 'disabled',
      });

      // Real click on Return must navigate back to active room
      const bar = page.getByRole('region', { name: /Active study room bar/i });
      await bar.getByRole('button', { name: 'Return', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();
    });
  }
});
