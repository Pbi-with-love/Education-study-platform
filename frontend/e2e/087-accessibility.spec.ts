import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import {
  fixtureOtherLiveParticipant,
  fixtureSelfLiveParticipant,
} from '../tests/helpers/fixtures';

const SHOTS_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '087');

async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

async function measureEffectiveContrast(locator: import('@playwright/test').Locator): Promise<number> {
  return locator.evaluate((el) => {
    function parseRgb(str: string): [number, number, number, number] {
      const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
      if (!m) return [0, 0, 0, 0];
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    }

    function composite(
      fg: [number, number, number, number],
      bg: [number, number, number],
    ): [number, number, number] {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
      ];
    }

    function luminance([r, g, b]: [number, number, number]): number {
      const toLinear = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    }

    let opacity = 1;
    let cur: Element | null = el;
    let bg: [number, number, number] = [19, 18, 17];
    let foundBg = false;
    while (cur) {
      const style = window.getComputedStyle(cur);
      opacity *= Number(style.opacity || '1');
      if (!foundBg) {
        const parsedBg = parseRgb(style.backgroundColor);
        if (parsedBg[3] > 0.01) {
          bg = [parsedBg[0], parsedBg[1], parsedBg[2]];
          foundBg = true;
        }
      }
      cur = cur.parentElement;
    }

    const fgStyle = window.getComputedStyle(el);
    const parsedFg = parseRgb(fgStyle.color);
    const effectiveFg = composite([parsedFg[0], parsedFg[1], parsedFg[2], parsedFg[3] * opacity], bg);
    const l1 = luminance(effectiveFg);
    const l2 = luminance(bg);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  });
}

test.describe('Spec 087 — RoomCallView & RoomPreview accessibility regressions', () => {
  test('verifies keyboard focus transfer on fold/unfold, More people focus return on Escape/Close, disabled label contrast >= 4.5:1, and layout bounds', async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      participants: [
        fixtureSelfLiveParticipant,
        fixtureOtherLiveParticipant,
        {
          ...fixtureOtherLiveParticipant,
          userId: 'user-3',
          username: 'sampatel',
          displayName: 'Sam Patel',
        },
      ],
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await page.goto('/rooms/dsa-graph-sprint');
    await expect(page.getByRole('button', { name: /^Join room$/i })).toBeVisible();
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();

    // 1440px: Desktop fold/unfold replacement button focus transfer
    const foldBtn = page.getByRole('button', { name: 'Fold call panel' });
    await foldBtn.focus();
    await expect(foldBtn).toBeFocused();
    await page.keyboard.press('Enter');
    const expandBtn = page.getByRole('button', { name: 'Expand call panel' });
    await expect(expandBtn).toBeVisible();
    await expect(expandBtn).toBeFocused();
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'a11y-desktop-folded-1440.png'),
      animations: 'disabled',
    });

    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Fold call panel' })).toBeFocused();
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'a11y-desktop-unfolded-1440.png'),
      animations: 'disabled',
    });

    // Desktop disabled Mic off / Cam off contrast check (>= 4.5:1)
    const desktopMic = page.getByRole('button', { name: 'Mic off' });
    const desktopCam = page.getByRole('button', { name: 'Cam off' });
    await expect(desktopMic).toBeDisabled();
    await expect(desktopCam).toBeDisabled();
    expect(await measureEffectiveContrast(desktopMic)).toBeGreaterThanOrEqual(4.5);
    expect(await measureEffectiveContrast(desktopCam)).toBeGreaterThanOrEqual(4.5);

    // 1024px: preserve usable study width and zero overflow
    await page.setViewportSize({ width: 1024, height: 768 });
    const overflow1024 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow1024).toBeLessThanOrEqual(0);
    const study1024 = await page.locator('section[aria-label="Room video and insights"]').boundingBox();
    expect(study1024).not.toBeNull();
    expect(study1024!.width).toBeGreaterThanOrEqual(220);

    // 375px: Phone disabled label contrast (>= 4.5:1) + More people focus return on Escape & Close
    await page.setViewportSize({ width: 375, height: 812 });
    const overflow375 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow375).toBeLessThanOrEqual(0);

    const phoneMic = page.getByRole('button', { name: 'Mic off' });
    const phoneCam = page.getByRole('button', { name: 'Cam off' });
    await expect(phoneMic).toBeDisabled();
    await expect(phoneCam).toBeDisabled();
    const micContrast = await measureEffectiveContrast(phoneMic);
    const camContrast = await measureEffectiveContrast(phoneCam);
    expect(micContrast, `phone Mic off contrast ${micContrast.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    expect(camContrast, `phone Cam off contrast ${camContrast.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'a11y-phone-controls-375.png'),
      animations: 'disabled',
    });

    const morePeopleBtn = page.getByRole('button', { name: 'More people' });
    await morePeopleBtn.focus();
    await expect(morePeopleBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'People in call' })).toBeVisible();
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'a11y-phone-sheet-open-375.png'),
      animations: 'disabled',
    });

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'People in call' })).toBeHidden();
    await expect(morePeopleBtn).toBeFocused();

    await morePeopleBtn.click();
    await expect(page.getByRole('dialog', { name: 'People in call' })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog', { name: 'People in call' })).toBeHidden();
    await expect(morePeopleBtn).toBeFocused();

    // 320px: compact phone keeps usable study height and zero overflow
    await page.setViewportSize({ width: 320, height: 568 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow320).toBeLessThanOrEqual(0);
    const study320 = await page.locator('section[aria-label="Room video and insights"]').boundingBox();
    expect(study320).not.toBeNull();
    expect(study320!.height).toBeGreaterThanOrEqual(120);
  });

  test('stops RoomPreview loading spinner animation under prefers-reduced-motion: reduce', async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMockApi(page);
    await installFakeSocketIo(page);

    await signIn(page);

    // Hold the preview request open so RoomPreview stays in its loading state
    const releasePreview: { current: (() => void) | null } = { current: null };
    await page.route('http://127.0.0.1:4999/api/rooms/*/preview', async (route) => {
      await new Promise<void>((resolve) => {
        releasePreview.current = resolve;
      });
      await route.abort();
    });

    await page.goto('/rooms/dsa-graph-sprint');
    await expect(page.getByText('Loading room...')).toBeVisible();

    const animationName = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('span'));
      const label = spans.find((el) => el.textContent?.trim() === 'Loading room...');
      const svg = label?.parentElement?.querySelector('svg');
      if (!svg) return 'missing';
      return window.getComputedStyle(svg).animationName;
    });

    expect(animationName).toBe('none');
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'a11y-preview-reduced-motion-1440.png'),
    });

    releasePreview.current?.();
  });
});
