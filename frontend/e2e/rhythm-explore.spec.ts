import { E2E_ORIGIN } from './helpers/origin';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { PomodoroState, RoomPreviewResponse } from '@nexus/contracts';
import { waitForFiniteAnimations } from './helpers/animations';
import { enterThroughPreview, expectDevicesOff, PREVIEW_MARKER, leaveRoomButton, roomViews } from './helpers/entry';
import { installFakeSocketIo, type FakeSocketIoOptions } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixturePreview } from '../tests/helpers/fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 375, height: 812 };

const timer = (cycleType: PomodoroState['cycleType']): PomodoroState => ({
  roomId: 'room-1',
  status: 'running',
  cycleType,
  endsAt: Date.now() + 25 * 60_000,
  remainingMs: 25 * 60_000,
});

async function logIn(page: Page, options: FakeSocketIoOptions = {}) {
  await installMockApi(page);
  const socket = await installFakeSocketIo(page, options);
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
  return socket;
}

async function check(page: Page, label: string, disabledRules: string[] = []) {
  const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).disableRules(disabledRules).analyze();
  expect(axe.violations, `${label}: axe`).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label}: sideways overflow`).toBeLessThanOrEqual(0);
}

async function expectTargets(controls: Locator[]) {
  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  }
}

async function pressByKeyboard(page: Page, control: Locator, key = 'Enter') {
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press(key);
}

async function previewAnswers(page: Page, preview: RoomPreviewResponse) {
  await page.route('http://127.0.0.1:4999/api/rooms/*/preview', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': E2E_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify(preview),
    }),
  );
}

test.describe('Spec 028: Explore, preview, focus and break', () => {
  test('1440: filter, preview, join, focus, break and leave by keyboard', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const socket = await logIn(page, { phase: 'PROBLEM' });

    await pressByKeyboard(page, page.getByRole('combobox', { name: 'Level' }));
    await pressByKeyboard(page, page.getByRole('option', { name: 'Intermediate' }));
    await expect(page).toHaveURL(/\/explore\?level=intermediate$/);
    await check(page, 'explore with a filter');

    await pressByKeyboard(page, page.getByRole('button', { name: /^View room/ }).first());
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint$/);
    await expect(page.getByText(PREVIEW_MARKER)).toBeVisible();
    await check(page, 'open preview');

    await pressByKeyboard(page, page.getByRole('button', { name: 'Join room', exact: true }));
    await expect(leaveRoomButton(page)).toBeVisible();
    const chat = page.getByPlaceholder('Send a message...');
    await expect(chat).toBeHidden();

    socket.emit('pomodoro:sync', timer('focus'));
    const rail = page.getByRole('group', { name: 'Chat and questions' });
    await expect(rail).toBeVisible();
    await expectTargets([
      rail.getByRole('button', { name: 'Chat' }),
      rail.getByRole('button', { name: 'Questions' }),
      page.getByRole('switch', { name: 'Focus Mode' }),
    ]);
    await check(page, 'room folded');

    socket.emit('pomodoro:sync', timer('short_break'));
    await expect(rail).toBeHidden();
    await expect(page.getByText('Break. Chat is open.')).toBeVisible();
    await chat.focus();
    await page.keyboard.type('See you after the break');
    await page.keyboard.press('Enter');
    await expect(page.getByText('See you after the break')).toBeVisible();

    await pressByKeyboard(page, leaveRoomButton(page));
    await expect(page).toHaveURL(/\/sessions\/session-1\/summary$/);
  });

  test('375: filter, preview, join, focus, break and leave by touch-sized controls', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    const socket = await logIn(page);

    await page.getByRole('button', { name: /^Filters/i }).click();
    const level = page.getByRole('combobox', { name: 'Level' });
    await expectTargets([
      level,
      page.getByRole('combobox', { name: 'Topic' }),
      page.getByRole('combobox', { name: 'State' }),
    ]);
    await level.click();
    // An open Radix Select aria-hides the page behind its focus trap: that one rule is off here.
    await waitForFiniteAnimations(page);
    await check(page, 'explore with a filter open', ['aria-hidden-focus']);
    await page.getByRole('option', { name: 'Intermediate' }).click();
    await expect(page).toHaveURL(/level=intermediate/);
    await check(page, 'explore filtered');

    await page.getByRole('button', { name: /^View room/ }).first().click();
    await expect(page.getByText(PREVIEW_MARKER)).toBeVisible();
    await expectTargets([
      page.getByRole('button', { name: 'Join room', exact: true }),
      page.getByRole('button', { name: 'Watch silently' }),
    ]);
    await check(page, 'open preview');
    await enterThroughPreview(page);
    await expect(leaveRoomButton(page)).toBeVisible();

    await expectDevicesOff(page);
    await expectTargets([
      page.getByRole('button', { name: 'Cam off', exact: true }),
      page.getByRole('button', { name: 'Mic off', exact: true }),
    ]);

    const chatTab = roomViews(page).getByRole('button', { name: 'Chat', exact: true });
    await chatTab.click();
    await expect(chatTab).toHaveAttribute('aria-pressed', 'true');
    socket.emit('pomodoro:sync', timer('focus'));
    await expect(roomViews(page).getByRole('button', { name: 'Video', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await check(page, 'room folded');

    socket.emit('pomodoro:sync', timer('short_break'));
    await chatTab.click();
    await expect(page.getByPlaceholder('Send a message...')).toBeVisible();
    await check(page, 'room in a break');

    await leaveRoomButton(page).click();
    await expect(page).toHaveURL(/\/sessions\/session-1\/summary$/);
  });

  for (const viewport of [DESKTOP, PHONE]) {
    for (const [label, preview] of [
      ['full', fixturePreview({ join: { allowed: false, code: 'ROOM_FULL' } })],
      [
        'private',
        fixturePreview({
          join: { allowed: false, code: 'INVITE_REQUIRED' },
          silent: { allowed: false, code: 'INVITE_REQUIRED' },
          preview: null,
        }),
      ],
    ] as const) {
      test(`${viewport.width}: ${label} preview is clean`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await logIn(page);
        await previewAnswers(page, preview);
        await page.getByRole('button', { name: /^View room/ }).first().click();
        await expect(
          page.getByText(
            label === 'full'
              ? 'This room is full. You can still watch silently.'
              : 'This room is private. You need an invite link.',
          ),
        ).toBeVisible();
        await check(page, `${label} preview`);
      });
    }

    test(`${viewport.width}: chill room is clean`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await logIn(page, { phase: null });
      await page.getByRole('button', { name: /^View room/ }).first().click();
      await enterThroughPreview(page);
      await expect(page.getByText('Chill room').first()).toBeVisible();
      await check(page, 'chill room');
    });
  }

  test('reduced motion: folding starts no animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const socket = await logIn(page);
    await page.getByRole('button', { name: /^View room/ }).first().click();
    await enterThroughPreview(page);
    await expect(leaveRoomButton(page)).toBeVisible();

    socket.emit('pomodoro:sync', timer('focus'));
    await expect(page.getByRole('group', { name: 'Chat and questions' })).toBeVisible();

    const running = await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === 'running').length,
    );
    expect(running).toBe(0);
  });
});
