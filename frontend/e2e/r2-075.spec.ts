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

async function loginAndEnterRoom(page: Page, options?: { silent?: boolean }) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.goto('/rooms');
  await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
  await joinFromLobby(page, options);
  await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
}

test.describe('Spec 075: Private session question bookmarks', () => {
  test('desktop 1440x900: mark two questions, filter, search, remove marks, follow chat link, recover drafts, and reset on room leave/rejoin', async ({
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
          voteCount: 3,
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
            body: 'BFS explores vertices in non-decreasing edge distance using a FIFO queue.',
            createdAt: '2026-12-20T10:03:00.000Z',
            senderUserId: fixtureUser.id,
            senderName: fixtureUser.displayName,
            senderAvatarUrl: fixtureUser.avatarUrl,
          },
        },
        {
          id: 'q-anon-1',
          body: 'When should we use union-find over DFS?',
          isAnonymous: true,
          author: null,
          createdAt: '2026-12-20T10:01:00.000Z',
          voteCount: 1,
          answerCount: 0,
          acceptedAnswer: null,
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
          body: 'BFS explores vertices in non-decreasing edge distance using a FIFO queue.',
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
    await page.getByRole('tab', { name: /Questions/i }).click();
    const qSection = page.getByRole('region', { name: 'Questions' });

    await expect(qSection.getByText(/room session/i)).toBeVisible();
    await assertClean(page, '1440 bookmarks initial');

    // Save ask draft and per-question answer draft on unmarked q-res-1
    await qSection.getByLabel(/Ask a question/i).fill('Draft ask preserved');
    const resCard = qSection.locator('[data-question-id="q-res-1"]');
    await resCard.getByRole('button', { name: /1 answer/i }).click();
    await resCard.getByLabel(/Write an answer/i).fill('Draft answer preserved');

    // Mark two questions: q-open-1 and q-anon-1
    await qSection
      .locator('[data-question-id="q-open-1"]')
      .getByRole('button', { name: /^Bookmark question$/i })
      .click();
    await qSection
      .locator('[data-question-id="q-anon-1"]')
      .getByRole('button', { name: /^Bookmark question$/i })
      .click();

    const bookmarkedToggle = qSection.getByRole('button', { name: /^Bookmarked\b.*2$/i });
    await expect(bookmarkedToggle).toBeVisible();

    // Filter to bookmarked only
    await bookmarkedToggle.click();
    await expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(qSection.locator('[data-question-id="q-open-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-anon-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-res-1"]')).toBeHidden();
    await assertClean(page, '1440 bookmarked filtered');

    // Combine with search
    const searchInput = qSection.getByLabel(/Search loaded questions/i);
    await searchInput.fill('union-find');
    await expect(qSection.locator('[data-question-id="q-anon-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-open-1"]')).toBeHidden();

    // Unmark the final visible item -> empty state and sensible focus on Show all questions
    await qSection
      .locator('[data-question-id="q-anon-1"]')
      .getByRole('button', { name: /^Remove bookmark for question$/i })
      .click();
    const showAllBtn = qSection.getByRole('button', { name: /Show all questions/i });
    await expect(showAllBtn).toBeVisible();
    await expect(showAllBtn).toBeFocused();
    await assertClean(page, '1440 bookmarked empty after unmark');

    // Clear way back recovers drafts
    await showAllBtn.click();
    await expect(qSection.getByLabel(/Ask a question/i)).toHaveValue('Draft ask preserved');
    await expect(resCard.getByLabel(/Write an answer/i)).toHaveValue('Draft answer preserved');

    // Enable Bookmarked (still 1: q-open-1), switch to Chat, follow link to unmarked q-res-1
    await qSection.getByRole('button', { name: /^Bookmarked\b.*1$/i }).click();
    await page.getByRole('tab', { name: /^Chat$/i }).click();
    await page
      .getByRole('button', { name: /Answer to: Why is BFS optimal for unweighted shortest paths\?/i })
      .click();
    await expect(resCard).toBeVisible();
    await expect(resCard.getByRole('button', { name: /1 answer/i, expanded: true })).toBeFocused();

    // Leave room and rejoin -> bookmarks reset to 0
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await page.getByRole('button', { name: /Back to rooms/i }).click();
    await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
    await joinFromLobby(page);
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    await page.getByRole('tab', { name: /Questions/i }).click();
    await expect(qSection.getByRole('button', { name: /^Bookmarked\b.*0$/i })).toBeVisible();
  });

  test('responsive 1024x900 and 375x812 + read-only viewer: bookmarks work without overflow or axe violations', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      isLurker: true,
      questions: [
        {
          id: 'q-view-1',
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
          id: 'q-view-2',
          body: 'Anonymous heap complexity question',
          isAnonymous: true,
          author: null,
          createdAt: '2026-12-20T10:02:00.000Z',
          voteCount: 1,
          answerCount: 0,
          acceptedAnswer: null,
        },
      ],
    });

    await loginAndEnterRoom(page, { silent: true });
    await page.getByRole('tab', { name: /Questions/i }).click();
    const qSection = page.getByRole('region', { name: 'Questions' });

    // Read-only viewer cannot ask or vote, but can bookmark and filter locally
    await expect(qSection.getByLabel(/Ask a question/i)).toHaveCount(0);
    await expect(qSection.getByRole('button', { name: /Vote for/i })).toHaveCount(0);

    await qSection
      .locator('[data-question-id="q-view-1"]')
      .getByRole('button', { name: /^Bookmark question$/i })
      .click();
    await qSection.getByRole('button', { name: /^Bookmarked\b.*1$/i }).click();
    await expect(qSection.locator('[data-question-id="q-view-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-view-2"]')).toBeHidden();
    await assertClean(page, '1024 viewer bookmarked');

    // Mobile 375x812
    await page.setViewportSize({ width: 375, height: 812 });
    await page
      .getByRole('navigation', { name: 'Study room views' })
      .getByRole('button', { name: /Questions/i })
      .click();
    await expect(qSection.locator('[data-question-id="q-view-1"]')).toBeVisible();
    await assertClean(page, '375 viewer bookmarked');

    // Unmark on mobile -> empty state + show all
    await qSection
      .locator('[data-question-id="q-view-1"]')
      .getByRole('button', { name: /^Remove bookmark for question$/i })
      .click();
    await expect(qSection.getByRole('button', { name: /Show all questions/i })).toBeVisible();
    await assertClean(page, '375 viewer empty bookmarked');
  });
});
