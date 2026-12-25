import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SHOTS_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '037');

test.describe('Spec 037: Live connection for the whole login', () => {
  test('shows an achievement on Dashboard without a room, and shows a second one after drop and restore', async ({
    page,
  }) => {
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    await expect.poll(() => socket.getOpenCount('live')).toBe(1);
    expect(socket.getOpenCount('room')).toBe(0);
    expect(socket.getJoinCount()).toBe(0);

    // Open Dashboard without entering any room
    await page.getByRole('button', { name: /Dashboard/i }).first().click();
    await expect(page.getByText('Weekly Wrap')).toBeVisible();

    // Server sends an achievement on the live connection -> toast shows on Dashboard
    socket.sendAchievement({
      code: 'FIRST_ROOM',
      name: 'First Room',
      description: 'Joined your first study room.',
      rarity: 'common',
    });
    await expect(page.getByText('First Room')).toBeVisible();

    // Capture visual evidence at 1440, 1024, and 375
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    for (const [label, size] of [
      ['1440', { width: 1440, height: 900 }],
      ['1024', { width: 1024, height: 768 }],
      ['375', { width: 375, height: 812 }],
    ] as const) {
      await page.setViewportSize(size);
      await page.screenshot({
        path: path.join(SHOTS_DIR, `dashboard-achievement-${label}.png`),
        animations: 'disabled',
      });
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Drop the live connection -> nothing shown about it
    socket.drop('live');
    await expect.poll(() => socket.getOpenCount('live')).toBe(0);
    await expect(page.getByText(/Connection lost|Reconnecting/i)).toHaveCount(0);

    // Restore -> live socket reconnects by itself and delivers a second achievement
    socket.restore('live');
    await expect.poll(() => socket.getOpenCount('live'), { timeout: 10_000 }).toBe(1);

    socket.sendAchievement({
      code: 'STREAK_7',
      name: 'Seven Day Streak',
      description: 'Studied 7 days in a row.',
      rarity: 'epic',
    });
    await expect(page.getByText('Seven Day Streak')).toBeVisible();
  });
});
