import { E2E_ORIGIN } from './helpers/origin';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { GROUP_ID, maya } from '../tests/helpers/groups';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installGroupChatMock } from './helpers/group-chat';
import { installMockApi } from './helpers/mock-api';

const SHOTS_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '039');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function loginToGroup(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
  await page.getByRole('button', { name: /^Groups$/i }).first().click();
  await page.getByRole('link', { name: /DSA Club/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'DSA Club' })).toBeVisible();
}

async function assertNoOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `overflow: ${scrollWidth} > ${innerWidth}`).toBeLessThanOrEqual(innerWidth);
}

async function assertAxeClean(page: Page) {
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations,
    results.violations.map((v) => `${v.id}: ${v.help}`).join('\n'),
  ).toEqual([]);
}

test.describe('Spec 039: Group chat and mentions', () => {
  test('desktop 1440 & 1024: keyboard flow (mention, send, live, load older, report, delete), axe & screenshots', async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installGroupChatMock(page, {
      olderMessages: [
        {
          id: 'gmsg-older-1',
          groupId: GROUP_ID,
          body: 'Earlier session notes on BFS.',
          createdAt: '2026-12-22T14:00:00.000Z',
          senderUserId: maya.userId,
          senderName: maya.displayName,
          senderAvatarUrl: maya.avatarUrl,
          mentions: [],
        },
      ],
    });
    const socket = await installFakeSocketIo(page);

    await loginToGroup(page);
    await expect(page.getByText('Welcome to DSA Club! Ready for tonight?')).toBeVisible();
    await expect(page.getByText('Mentions you')).toBeVisible();
    // Desktop shows Chat and Notes tabs beside About (no About tab)
    await expect(page.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: 'Notes' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'About' })).toHaveCount(0);
    // Pinned session starts folded on desktop too
    await expect(
      page.getByRole('button', { name: /Last session: 24 Dec, 52 min, 3 people/ }),
    ).toHaveAttribute('aria-expanded', 'false');

    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-chat-1440.png'),
      animations: 'disabled',
    });

    // Mention and send strictly by keyboard
    const input = page.getByRole('combobox', { name: 'Group chat message' });
    await input.focus();
    await page.keyboard.type('Hi @');
    await expect(page.getByRole('listbox')).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'mention-list-1440.png'),
      animations: 'disabled',
    });
    // ArrowDown -> Sam, ArrowUp -> Maya, Enter picks Maya
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(input).toHaveValue('Hi @mayachen ');
    await page.keyboard.type('ready?');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Hi @mayachen ready?')).toBeVisible();

    // Second person writes live
    socket.emit(
      'group:message',
      {
        groupId: GROUP_ID,
        clientMessageId: 'live-maya-1',
        message: {
          id: 'gmsg-live-1',
          groupId: GROUP_ID,
          body: 'Joining in two minutes!',
          createdAt: '2026-12-24T10:05:00.000Z',
          senderUserId: maya.userId,
          senderName: maya.displayName,
          senderAvatarUrl: maya.avatarUrl,
          mentions: [],
        },
      },
      'live',
    );
    await expect(page.getByText('Joining in two minutes!')).toBeVisible();

    // Load older messages by keyboard
    const loadOlder = page.getByRole('button', { name: 'Load older messages' });
    await loadOlder.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Earlier session notes on BFS.')).toBeVisible();

    // Report a message by keyboard
    const samMenuBtn = page.getByRole('button', { name: 'Actions for message from Sam Lee' }).first();
    await samMenuBtn.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Report' }).focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByText(
        'The owner and moderators of this group and the admins of Nexus can read your report.',
      ),
    ).toBeVisible();
    await page.getByLabel('Spam').focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Send report' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Thanks. Your report was sent.')).toBeVisible();

    // Delete own message by keyboard
    const ownMenuBtn = page.getByRole('button', { name: 'Actions for message from Alex Rivera' }).first();
    await ownMenuBtn.focus();
    await page.keyboard.press('Enter');
    await page
      .getByRole('menu', { name: 'Actions for message from Alex Rivera' })
      .getByRole('menuitem', { name: 'Delete' })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Delete this message for everyone?')).toBeVisible();
    await page.getByRole('button', { name: 'Delete' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Hi @mayachen ready?')).toHaveCount(0);

    // 1024px screenshot, overflow and axe check
    await page.setViewportSize({ width: 1024, height: 768 });
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-chat-1024.png'),
      animations: 'disabled',
    });
  });

  test('mobile 375x812 & 375x667: composer visible without scroll, send/delete/report, About axe & screenshots', async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installGroupChatMock(page);
    await installFakeSocketIo(page);

    await loginToGroup(page);
    await expect(page.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
    const pinBtn = page.getByRole('button', { name: /Last session: 24 Dec, 52 min, 3 people/ });
    await expect(pinBtn).toHaveAttribute('aria-expanded', 'false');

    // Composer is visible above the 64px mobile bottom nav without scrolling at 375x812
    const input = page.getByRole('combobox', { name: 'Group chat message' });
    const box812 = await input.boundingBox();
    expect(box812).not.toBeNull();
    expect(box812!.y + box812!.height).toBeLessThanOrEqual(812 - 64);

    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-chat-375.png'),
      animations: 'disabled',
    });

    // 375x667: composer still visible without scrolling, even when pinned session is folded
    await page.setViewportSize({ width: 375, height: 667 });
    const box667 = await input.boundingBox();
    expect(box667).not.toBeNull();
    expect(box667!.y + box667!.height).toBeLessThanOrEqual(667 - 64);
    await assertNoOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-chat-375x667.png'),
      animations: 'disabled',
    });

    await page.setViewportSize({ width: 375, height: 812 });

    // Mention by tap, send, report, and delete at 375px
    await input.click();
    await input.type('@');
    await expect(page.getByRole('listbox')).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'mention-list-375.png'),
      animations: 'disabled',
    });
    await page.getByRole('option', { name: /Maya Chen/ }).click();
    await expect(input).toHaveValue('@mayachen ');
    await input.type('hi from phone');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('@mayachen hi from phone')).toBeVisible();

    // Report a message at 375px
    await page.getByRole('button', { name: 'Actions for message from Sam Lee' }).first().click();
    await page.getByRole('menuitem', { name: 'Report' }).click();
    await page.getByLabel('Spam').click();
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText('Thanks. Your report was sent.')).toBeVisible();

    // Delete own message at 375px
    await page.getByRole('button', { name: 'Actions for message from Alex Rivera' }).first().click();
    await page
      .getByRole('menu', { name: 'Actions for message from Alex Rivera' })
      .getByRole('menuitem', { name: 'Delete' })
      .click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('@mayachen hi from phone')).toHaveCount(0);

    // Switch to About tab -> axe clean + overflow clean
    await page.getByRole('tab', { name: 'About' }).click();
    await expect(page).toHaveURL(new RegExp(`/groups/${GROUP_ID}\\?tab=about$`));
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-about-375.png'),
      animations: 'disabled',
    });
  });

  test('empty and failed group chat states are axe clean', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installGroupChatMock(page, { messages: [], lastSession: null });
    await installFakeSocketIo(page);

    await loginToGroup(page);
    await expect(
      page.getByText('No messages yet. This chat stays when a session ends.'),
    ).toBeVisible();
    await assertAxeClean(page);

    // Failed send state -> axe clean
    await page.route(`http://127.0.0.1:4999/api/groups/${GROUP_ID}/messages`, (route) => {
      if (route.request().method() === 'POST') {
        return route.fulfill({
          status: 429,
          contentType: 'application/json',
          headers: {
            'access-control-allow-origin': E2E_ORIGIN,
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({ ok: false, code: 'RATE_LIMITED', message: 'Slow down' }),
        });
      }
      return route.fallback();
    });
    const input = page.getByRole('combobox', { name: 'Group chat message' });
    await input.fill('Will fail');
    await page.keyboard.press('Enter');
    await expect(
      page.getByText('You are writing very fast. Wait a few seconds.', { exact: true }),
    ).toBeVisible();
    await assertAxeClean(page);
  });

  test('Spec 058 AC2: composer visible at 1440x900, no 64px gap at 768-1023, independent history scroll', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    const manyMessages = Array.from({ length: 25 }, (_, i) => ({
      id: `gmsg-fill-${i + 1}`,
      groupId: GROUP_ID,
      body: `Fill message ${i + 1} for independent history scrolling check.`,
      createdAt: new Date(Date.parse('2026-12-24T09:00:00.000Z') + i * 60_000).toISOString(),
      senderUserId: maya.userId,
      senderName: maya.displayName,
      senderAvatarUrl: maya.avatarUrl,
      mentions: [],
    }));
    await installGroupChatMock(page, { messages: manyMessages });
    await installFakeSocketIo(page);

    await loginToGroup(page);
    await expect(page.getByText('Fill message 25 for independent history scrolling check.')).toBeVisible();

    // At 1440x900: composer visible on entry without scrolling the page
    const input = page.getByRole('combobox', { name: 'Group chat message' });
    const box1440 = await input.boundingBox();
    expect(box1440).not.toBeNull();
    expect(box1440!.y + box1440!.height).toBeLessThanOrEqual(900);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // History scrolls independently
    const scrollInfo1440 = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('section[aria-label="Group chat"] .overflow-y-auto');
      if (!el) return null;
      const before = el.scrollTop;
      el.scrollTop = 0;
      return {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        before,
        after: el.scrollTop,
        windowY: window.scrollY,
      };
    });
    expect(scrollInfo1440).not.toBeNull();
    expect(scrollInfo1440!.scrollHeight).toBeGreaterThan(scrollInfo1440!.clientHeight);
    expect(scrollInfo1440!.windowY).toBe(0);

    // At 768x1024 and 1023x900: fills available height without the extra 64px bottom gap
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 1023, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await expect(page.getByRole('tab', { name: 'About', exact: true })).toBeVisible();
      const section = page.locator('section[aria-label="Group chat"]');
      await expect(section).toBeVisible();
      await expect(input).toBeVisible();
      const sectionBox = await section.boundingBox();
      const inputBox = await input.boundingBox();
      expect(sectionBox).not.toBeNull();
      expect(inputBox).not.toBeNull();
      expect(inputBox!.y + inputBox!.height).toBeLessThanOrEqual(vp.height);
      // Bottom gap should be just page pb-3 (12px), well under 40px (not 64px+12px = 76px)
      expect(vp.height - (sectionBox!.y + sectionBox!.height)).toBeLessThanOrEqual(32);

      const canScroll = await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('section[aria-label="Group chat"] .overflow-y-auto');
        return el ? el.scrollHeight > el.clientHeight : false;
      });
      expect(canScroll).toBe(true);
    }
  });
});
