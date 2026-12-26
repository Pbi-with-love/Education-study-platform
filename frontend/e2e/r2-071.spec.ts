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

test.describe('Spec 071: Loaded question search in QuestionsPanel', () => {
  test('desktop 1440x900: search body & accepted answer, compose with filters, clear empty result, recover draft, follow hidden chat target, and handle live update', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    const socket = await installFakeSocketIo(page, {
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
          id: 'q-unicode-1',
          body: 'Résumé de café: memoization vs tabulation',
          isAnonymous: false,
          author: {
            userId: fixtureOtherUser.id,
            displayName: fixtureOtherUser.displayName,
            avatarUrl: fixtureOtherUser.avatarUrl,
          },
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
    const filterGroup = qSection.getByRole('group', { name: /Filter questions/i });
    const searchInput = qSection.getByLabel(/Search loaded questions/i);

    await expect(searchInput).toBeVisible();
    await assertClean(page, '1440 questions initial');

    // Save an ask draft and per-question answer draft before filtering
    await qSection.getByLabel(/Ask a question/i).fill('Draft ask preserved');
    const openCard = qSection.locator('[data-question-id="q-open-1"]');
    await openCard.getByRole('button', { name: /1 answer/i }).click();
    await openCard.getByLabel(/Write an answer/i).fill('Draft answer preserved');

    // Search by accepted answer text
    await searchInput.fill('FIFO queue');
    await expect(filterGroup.getByRole('button', { name: /^All\b.*1$/i })).toBeVisible();
    await expect(filterGroup.getByRole('button', { name: /^Open\b.*0$/i })).toBeVisible();
    await expect(filterGroup.getByRole('button', { name: /^Resolved\b.*1$/i })).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-res-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-open-1"]')).toBeHidden();

    // Compose with Open filter -> empty matching state distinct from "No questions yet."
    await filterGroup.getByRole('button', { name: /^Open\b.*0$/i }).click();
    await expect(qSection.getByText(/No matching/i)).toBeVisible();
    await expect(qSection.getByText('No questions yet.')).toBeHidden();
    await assertClean(page, '1440 questions no match');

    // Clear search -> restores All/Open counts and recovers drafts
    await qSection.getByRole('button', { name: /Clear search/i }).click();
    await expect(searchInput).toHaveValue('');
    await expect(filterGroup.getByRole('button', { name: /^All\b.*3$/i })).toBeVisible();
    await expect(filterGroup.getByRole('button', { name: /^Open\b.*2$/i })).toBeVisible();
    await expect(qSection.getByLabel(/Ask a question/i)).toHaveValue('Draft ask preserved');
    await expect(
      qSection.locator('[data-question-id="q-open-1"]').getByLabel(/Write an answer/i),
    ).toHaveValue('Draft answer preserved');

    // Search hides resolved question + filter is Open -> follow chat cross-link to reveal & focus it once
    await searchInput.fill('café');
    await expect(qSection.locator('[data-question-id="q-unicode-1"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-res-1"]')).toBeHidden();

    await page.getByRole('tab', { name: /^Chat$/i }).click();
    await page
      .getByRole('button', { name: /Answer to: Why is BFS optimal for unweighted shortest paths\?/i })
      .click();

    const resCard = qSection.locator('[data-question-id="q-res-1"]');
    await expect(resCard).toBeVisible();
    await expect(searchInput).toHaveValue('');
    await expect(resCard.getByRole('button', { name: /1 answer/i, expanded: true })).toBeFocused();

    // Subsequent typing works and live incoming update refreshes matching results
    await searchInput.fill('dijkstra');
    await expect(qSection.getByText(/No matching/i)).toBeVisible();

    socket.emit('question:updated', {
      roomId: 'room-1',
      question: {
        id: 'q-live-dijkstra',
        body: 'Live Dijkstra priority queue question',
        isAnonymous: false,
        author: {
          userId: fixtureOtherUser.id,
          displayName: fixtureOtherUser.displayName,
          avatarUrl: fixtureOtherUser.avatarUrl,
        },
        createdAt: '2026-12-20T10:09:00.000Z',
        voteCount: 2,
        answerCount: 0,
        acceptedAnswer: null,
      },
    });

    await expect(qSection.locator('[data-question-id="q-live-dijkstra"]')).toBeVisible();
    await expect(filterGroup.getByRole('button', { name: /^All\b.*1$/i })).toBeVisible();
    await expect(filterGroup.getByRole('button', { name: /^Open\b.*1$/i })).toBeVisible();
    await assertClean(page, '1440 questions live search match');
  });

  test('responsive 1024x900 and 375x812: search and clear controls fit without overflow or axe violations', async ({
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
    const searchInput = qSection.getByLabel(/Search loaded questions/i);

    await searchInput.fill('topological');
    await expect(qSection.locator('[data-question-id="q-1024-open"]')).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-1024-res"]')).toBeHidden();
    await assertClean(page, '1024 questions search');

    await page.setViewportSize({ width: 375, height: 812 });
    await page
      .getByRole('navigation', { name: 'Study room views' })
      .getByRole('button', { name: /Questions/i })
      .click();
    await expect(searchInput).toHaveValue('topological');
    await expect(qSection.getByRole('button', { name: /Clear search/i })).toBeVisible();
    await assertClean(page, '375 questions search');

    await qSection.getByRole('button', { name: /Clear search/i }).click();
    await expect(qSection.locator('[data-question-id="q-1024-res"]')).toBeVisible();
  });
});
