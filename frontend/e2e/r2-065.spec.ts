import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { joinFromLobby } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureOtherUser, fixtureUser } from '../tests/helpers/fixtures';

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow, `${label}: horizontal overflow ${overflow}px`).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('video')
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
    `${label}: axe violations`,
  ).toEqual([]);
}

async function loginAndEnterRoom(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.goto('/rooms');
  await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
  await joinFromLobby(page);
  await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
}

test.describe('Spec 065: Help filters in QuestionsPanel', () => {
  test('desktop 1440x900: keyboard filter switching, resolve updates counts & empty state, cross-link reveals hidden question', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      controllerUserId: fixtureUser.id,
      questions: [
        {
          id: 'q-open-1',
          body: 'How do we detect cycles in a directed graph?',
          isAnonymous: false,
          author: {
            userId: fixtureOtherUser.id,
            displayName: fixtureOtherUser.displayName,
            avatarUrl: fixtureOtherUser.avatarUrl,
          },
          createdAt: '2026-12-20T10:05:00.000Z',
          voteCount: 2,
          answerCount: 1,
          acceptedAnswer: null,
        },
        {
          id: 'q-res-1',
          body: 'Why is BFS optimal for unweighted shortest paths?',
          isAnonymous: false,
          author: {
            userId: fixtureOtherUser.id,
            displayName: fixtureOtherUser.displayName,
            avatarUrl: fixtureOtherUser.avatarUrl,
          },
          createdAt: '2026-12-20T10:02:00.000Z',
          voteCount: 4,
          answerCount: 1,
          acceptedAnswer: {
            messageId: 'msg-res-1',
            body: 'BFS explores vertices in non-decreasing edge distance.',
            createdAt: '2026-12-20T10:03:00.000Z',
            senderUserId: fixtureUser.id,
            senderName: fixtureUser.displayName,
            senderAvatarUrl: fixtureUser.avatarUrl,
          },
        },
      ],
      messages: [
        {
          id: 'msg-open-1',
          questionId: 'q-open-1',
          body: 'Use 3-color DFS to spot back edges.',
          messageType: 'text',
          createdAt: '2026-12-20T10:06:00.000Z',
          senderUserId: fixtureUser.id,
          senderName: fixtureUser.displayName,
          senderAvatarUrl: fixtureUser.avatarUrl,
          reactions: [],
        },
        {
          id: 'msg-res-1',
          questionId: 'q-res-1',
          body: 'BFS explores vertices in non-decreasing edge distance.',
          messageType: 'text',
          createdAt: '2026-12-20T10:03:00.000Z',
          senderUserId: fixtureUser.id,
          senderName: fixtureUser.displayName,
          senderAvatarUrl: fixtureUser.avatarUrl,
          reactions: [],
        },
      ],
    });

    await loginAndEnterRoom(page);

    // Open Questions tab via keyboard
    const qTab = page.getByRole('tab', { name: /Questions/i });
    await qTab.focus();
    await page.keyboard.press('Enter');

    const qSection = page.getByRole('region', { name: 'Questions' });
    const filterGroup = qSection.getByRole('group', { name: /Filter questions/i });

    const allBtn = filterGroup.getByRole('button', { name: /^All\b.*2$/i });
    const openBtn = filterGroup.getByRole('button', { name: /^Open\b.*1$/i });
    const resolvedBtn = filterGroup.getByRole('button', { name: /^Resolved\b.*1$/i });

    await expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(openBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(resolvedBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(qSection.locator('[data-question-id="q-open-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-res-1"]')).toBeVisible();
    await assertClean(page, '1440 questions all');

    // Switch to Open via keyboard
    await openBtn.focus();
    await page.keyboard.press('Enter');
    await expect(openBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(qSection.locator('[data-question-id="q-open-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-res-1"]')).toBeHidden();

    // Switch to Chat and click cross-link to hidden resolved question -> reveals and focuses it
    await page.getByRole('tab', { name: /^Chat$/i }).click();
    await page
      .getByRole('button', { name: /Answer to: Why is BFS optimal for unweighted shortest paths\?/i })
      .click();

    const resCard = qSection.locator('[data-question-id="q-res-1"]');
    await expect(resCard).toBeVisible();
    await expect(resCard.getByRole('button', { name: /1 answer/i, expanded: true })).toBeFocused();
    await expect(allBtn).toHaveAttribute('aria-pressed', 'true');

    // Switch back to Open -> stays on Open, resolve the last open question -> empty state
    await openBtn.focus();
    await page.keyboard.press('Enter');
    await expect(openBtn).toHaveAttribute('aria-pressed', 'true');

    const openCard = qSection.locator('[data-question-id="q-open-1"]');
    await openCard.getByRole('button', { name: /1 answer/i }).click();
    await openCard.getByRole('button', { name: /Accept answer/i }).click();

    await expect(filterGroup.getByRole('button', { name: /^All\b.*2$/i })).toBeVisible();
    await expect(filterGroup.getByRole('button', { name: /^Open\b.*0$/i })).toBeVisible();
    await expect(filterGroup.getByRole('button', { name: /^Resolved\b.*2$/i })).toBeVisible();
    await expect(qSection.getByText(/No open questions/i)).toBeVisible();
    await assertClean(page, '1440 questions empty open');

    // Switch to Resolved via keyboard Space
    await filterGroup.getByRole('button', { name: /^Resolved\b.*2$/i }).focus();
    await page.keyboard.press('Space');
    await expect(qSection.locator('[data-question-id="q-open-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-res-1"]')).toBeVisible();
    await assertClean(page, '1440 questions resolved');
  });

  test('responsive 1024x900 and 375x812: filters fit without overflow or axe issues', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      questions: [
        {
          id: 'q-1024-open',
          body: 'How does topological sort handle disconnected graphs?',
          isAnonymous: false,
          author: {
            userId: fixtureOtherUser.id,
            displayName: fixtureOtherUser.displayName,
            avatarUrl: fixtureOtherUser.avatarUrl,
          },
          createdAt: '2026-12-20T10:05:00.000Z',
          voteCount: 3,
          answerCount: 0,
          acceptedAnswer: null,
        },
        {
          id: 'q-1024-res',
          body: 'When should we use union-find instead of DFS?',
          isAnonymous: false,
          author: {
            userId: fixtureOtherUser.id,
            displayName: fixtureOtherUser.displayName,
            avatarUrl: fixtureOtherUser.avatarUrl,
          },
          createdAt: '2026-12-20T10:02:00.000Z',
          voteCount: 1,
          answerCount: 1,
          acceptedAnswer: {
            messageId: 'msg-uf-1',
            body: 'When edges arrive dynamically and you need fast connectivity checks.',
            createdAt: '2026-12-20T10:03:00.000Z',
            senderUserId: fixtureUser.id,
            senderName: fixtureUser.displayName,
            senderAvatarUrl: fixtureUser.avatarUrl,
          },
        },
      ],
    });

    await loginAndEnterRoom(page);
    await page.getByRole('tab', { name: /Questions/i }).click();
    const qSection = page.getByRole('region', { name: 'Questions' });
    const filterGroup = qSection.getByRole('group', { name: /Filter questions/i });
    await expect(filterGroup.getByRole('button', { name: /^All\b.*2$/i })).toBeVisible();
    await assertClean(page, '1024 questions');

    await page.setViewportSize({ width: 375, height: 812 });
    await page
      .getByRole('navigation', { name: 'Study room views' })
      .getByRole('button', { name: /Questions/i })
      .click();
    await expect(filterGroup.getByRole('button', { name: /^Open\b.*1$/i })).toBeVisible();
    await filterGroup.getByRole('button', { name: /^Open\b.*1$/i }).click();
    await expect(qSection.locator('[data-question-id="q-1024-open"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-1024-res"]')).toBeHidden();
    await assertClean(page, '375 questions');
  });
});
