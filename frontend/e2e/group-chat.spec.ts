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
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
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
  test('desktop 1440 & 1024: write, mention by keyboard, live message, load older, report, delete, axe & screenshots', async ({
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

    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-chat-1440.png'),
      animations: 'disabled',
    });

    // Mention by keyboard
    const input = page.getByRole('combobox', { name: 'Group chat message' });
    await input.click();
    await input.type('Hi @ma');
    await expect(page.getByRole('listbox')).toBeVisible();
    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'mention-list-1440.png'),
      animations: 'disabled',
    });
    await page.keyboard.press('Enter');
    await expect(input).toHaveValue('Hi @mayachen ');
    await input.type('ready?');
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

    // Load older messages
    await page.getByRole('button', { name: 'Load older messages' }).click();
    await expect(page.getByText('Earlier session notes on BFS.')).toBeVisible();

    // Report a message
    await page.getByRole('button', { name: 'Actions for message from Sam Lee' }).first().click();
    await page.getByRole('menuitem', { name: 'Report' }).click();
    await expect(
      page.getByText(
        'The owner and moderators of this group and the admins of Nexus can read your report.',
      ),
    ).toBeVisible();
    await page.getByLabel('Spam').click();
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText('Thanks. Your report was sent.')).toBeVisible();

    // Delete own message
    await page.getByRole('button', { name: 'Actions for message from Alex Rivera' }).first().click();
    await page
      .getByRole('menu', { name: 'Actions for message from Alex Rivera' })
      .getByRole('menuitem', { name: 'Delete' })
      .click();
    await expect(page.getByText('Delete this message for everyone?')).toBeVisible();
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Hi @mayachen ready?')).toHaveCount(0);

    // 1024px screenshot and overflow check
    await page.setViewportSize({ width: 1024, height: 768 });
    await assertNoOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-chat-1024.png'),
      animations: 'disabled',
    });
  });

  test('mobile 375px: tabs in URL, folded pinned session, touch mention, axe & overflow with list open', async ({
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

    await assertNoOverflow(page);
    await assertAxeClean(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-chat-375.png'),
      animations: 'disabled',
    });

    // Open mention list at 375px -> no overflow, axe clean, tap option
    const input = page.getByRole('combobox', { name: 'Group chat message' });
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

    // Switch to About tab
    await page.getByRole('tab', { name: 'About' }).click();
    await expect(page).toHaveURL(new RegExp(`/groups/${GROUP_ID}\\?tab=about$`));
    await assertNoOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'group-about-375.png'),
      animations: 'disabled',
    });
  });
});
