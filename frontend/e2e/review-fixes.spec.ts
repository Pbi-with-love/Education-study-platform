import { expect, test, type Page } from '@playwright/test';
import { fixtureJoinResponse } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DESKTOP = { width: 1440, height: 900 };

async function loginToExplore(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  await page.getByRole('button', { name: /^Login$/i }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

test.describe('Spec 021 review fixes: stacked toasts and same look', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('two achievement unlocks in a row are both fully visible without overlapping boxes', async ({
    page,
  }) => {
    let joinCount = 0;
    await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', (route) => {
      joinCount += 1;
      const unlockedAchievement =
        joinCount === 1
          ? {
              code: 'FIRST_ROOM',
              name: 'First Room',
              description: 'Joined your first study room.',
              rarity: 'common',
            }
          : {
              code: 'FOCUS_MASTER',
              name: 'Focus Master',
              description: 'Completed a second focus entry.',
              rarity: 'rare',
            };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify({
          ...fixtureJoinResponse,
          unlockedAchievement,
        }),
      });
    });

    await loginToExplore(page);
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();

    // First unlock
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('First Room')).toBeVisible();

    // Leave via Skip and rejoin for second unlock
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /^Skip$/i }).click();
    await expect(page.getByText('Create a new room')).toBeVisible();

    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Focus Master')).toBeVisible();
    await expect(page.getByText('First Room')).toBeVisible();

    const toasts = page.locator('[data-sonner-toast]');
    await expect(toasts).toHaveCount(2);
    // Allow layout transform to settle
    await page.waitForTimeout(300);

    const box0 = await toasts.nth(0).boundingBox();
    const box1 = await toasts.nth(1).boundingBox();
    expect(box0).not.toBeNull();
    expect(box1).not.toBeNull();
    expect(box0!.height).toBeGreaterThan(20);
    expect(box1!.height).toBeGreaterThan(20);

    const nonOverlapping =
      box0!.y + box0!.height <= box1!.y + 1 || box1!.y + box1!.height <= box0!.y + 1;
    expect(
      nonOverlapping,
      `Toast boxes overlap: box0=${JSON.stringify(box0)}, box1=${JSON.stringify(box1)}`,
    ).toBe(true);
  });

  test('EditProfileModal enters with a fade animation', async ({ page }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Profile' }).first().click();
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();

    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    const dialog = page.getByRole('dialog', { name: /Edit Neural Profile/i });
    await expect(dialog).toBeVisible();

    const fadeInfo = await dialog.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        animationName: style.animationName,
        enterOpacity: style.getPropertyValue('--tw-enter-opacity').trim(),
      };
    });
    expect(fadeInfo.animationName).not.toBe('none');
    expect(fadeInfo.enterOpacity).toBe('0');
  });

  test('Topbar search and chat input placeholders meet 4.5:1 contrast against the field, and Start Pomodoro button is 37x37', async ({
    page,
  }) => {
    await loginToExplore(page);

    const contrastOfPlaceholder = async (selector: string) =>
      page.locator(selector).evaluate((el) => {
        function parseRgba(str: string): [number, number, number, number] {
          const m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/);
          if (!m) return [0, 0, 0, 1];
          return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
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
        function effectiveBg(node: Element): [number, number, number] {
          const chain: Array<[number, number, number, number]> = [];
          let cur: Element | null = node;
          while (cur) {
            const c = parseRgba(window.getComputedStyle(cur).backgroundColor);
            if (c[3] > 0) chain.push(c);
            if (c[3] >= 1) break;
            cur = cur.parentElement;
          }
          let base: [number, number, number] = [0, 0, 0];
          for (let i = chain.length - 1; i >= 0; i--) {
            base = composite(chain[i], base);
          }
          return base;
        }
        function lum([r, g, b]: [number, number, number]) {
          const toLin = (v: number) => {
            const s = v / 255;
            return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
        }

        const bg = effectiveBg(el);
        const phRaw = parseRgba(window.getComputedStyle(el, '::placeholder').color);
        const ph = composite(phRaw, bg);
        const l1 = lum(ph);
        const l2 = lum(bg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      });

    const topbarRatio = await contrastOfPlaceholder('#topbar-search');
    expect(topbarRatio).toBeGreaterThanOrEqual(4.5);

    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();

    const chatRatio = await contrastOfPlaceholder('#room-chat-input');
    expect(chatRatio).toBeGreaterThanOrEqual(4.5);

    const pomoBox = await page.getByTitle('Start Pomodoro').boundingBox();
    expect(pomoBox).not.toBeNull();
    expect(Math.round(pomoBox!.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(pomoBox!.height)).toBeGreaterThanOrEqual(44);
  });
});
