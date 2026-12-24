import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureOtherUser } from '../tests/helpers/fixtures';

const SHOT_DIR = path.resolve(process.cwd(), '../artifacts/screenshots/027');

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
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.goto('/rooms');
  await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
  await page.getByRole('button', { name: 'Join room', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
}

test.describe('Spec 027: Goals, Questions, and Session Summary', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SHOT_DIR, { recursive: true });
  });

  test('desktop 1440x900 keyboard-only flow: goals, anonymous question, vote, answer, accept, leave, summary', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      questions: [
        {
          id: 'q-peer-1',
          body: 'How do we detect cycles in a directed graph?',
          isAnonymous: false,
          author: {
            userId: fixtureOtherUser.id,
            displayName: fixtureOtherUser.displayName,
            avatarUrl: fixtureOtherUser.avatarUrl,
          },
          createdAt: '2026-12-20T10:05:00.000Z',
          voteCount: 1,
          answerCount: 0,
          acceptedAnswer: null,
        },
      ],
    });

    await loginAndEnterRoom(page);
    await assertClean(page, '1440 room initial');

    // 1. Set goals via keyboard from the strip
    const setGoalsBtn = page.getByRole('button', { name: 'Set goals' });
    await setGoalsBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(/Goal 1/i)).toBeFocused();
    await page.keyboard.type('Finish Dijkstra notes');
    await page.getByRole('button', { name: /Save goals/i }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('0 of 1 done')).toBeVisible();

    // Tick goal via keyboard
    const goalCheck = page.getByRole('checkbox', { name: /Finish Dijkstra notes/i });
    await goalCheck.focus();
    await page.keyboard.press('Space');
    await expect(page.getByText('1 of 1 done')).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, '1440-goals.png'), animations: 'disabled' });
    await assertClean(page, '1440 goals');

    // 2. Switch to Questions tab via keyboard
    const qTab = page.getByRole('tab', { name: /Questions/i });
    await qTab.focus();
    await page.keyboard.press('Enter');

    // Ask anonymously
    const anonRadio = page.getByRole('radio', { name: /Anonymously/i });
    await anonRadio.focus();
    await page.keyboard.press('Space');
    await expect(page.getByText(/Nobody in the room can see your name/i)).toBeVisible();

    const askInput = page.getByLabel(/Ask a question/i);
    await askInput.focus();
    await page.keyboard.type('When is Bellman-Ford preferred?');
    await page.getByRole('button', { name: 'Ask anonymously' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('When is Bellman-Ford preferred?')).toBeVisible();
    await expect(page.getByText('Asked by you')).toBeVisible();

    // 3. Vote on peer question via keyboard
    const voteBtn = page.getByRole('button', { name: /How do we detect cycles/i });
    await voteBtn.focus();
    await page.keyboard.press('Enter');
    await expect(voteBtn).toHaveAttribute('aria-pressed', 'true');

    // 4. Open peer question, answer it, and accept the answer (as host/controller)
    const peerCard = page.locator('[data-question-id="q-peer-1"]');
    const toggleAnswers = peerCard.getByRole('button', { name: /0 answers/i });
    await toggleAnswers.focus();
    await page.keyboard.press('Enter');

    const answerInput = peerCard.getByLabel(/Write an answer/i);
    await answerInput.focus();
    await page.keyboard.type('Use 3-color DFS to spot back edges.');
    await peerCard.getByRole('button', { name: /Send answer/i }).focus();
    await page.keyboard.press('Enter');
    await expect(peerCard.getByText('Use 3-color DFS to spot back edges.')).toBeVisible();

    const acceptBtn = peerCard.getByRole('button', { name: /Accept answer/i });
    await acceptBtn.focus();
    await page.keyboard.press('Enter');
    await expect(peerCard.getByText('Accepted answer')).toBeVisible();

    await page.screenshot({ path: path.join(SHOT_DIR, '1440-questions.png'), animations: 'disabled' });
    await assertClean(page, '1440 questions');

    // 5. Leave -> Summary under reduced motion
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: /^Leave$/i }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/sessions\/session-1\/summary$/);
    await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
    await expect(page.getByText('Finish Dijkstra notes')).toBeVisible();

    await page.screenshot({ path: path.join(SHOT_DIR, '1440-summary.png'), animations: 'disabled' });
    await assertClean(page, '1440 summary');
  });

  test('mobile 375x812 touch flow: goals, questions, and summary with no overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installFakeSocketIo(page);

    await loginAndEnterRoom(page);
    await assertClean(page, '375 room initial');

    // Tap Set goals -> switches to People view and focuses Goal 1
    await page.getByRole('button', { name: 'Set goals' }).click();
    await expect(page.getByLabel(/Goal 1/i)).toBeVisible();
    await page.getByLabel(/Goal 1/i).fill('Mobile study goal');
    await page.getByRole('button', { name: /Save goals/i }).click();
    await expect(page.getByText('0 of 1 done')).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, '375-goals.png'), animations: 'disabled' });
    await assertClean(page, '375 goals');

    // Tap Questions in MobileNav
    await page.getByRole('navigation', { name: 'Study room views' }).getByRole('button', { name: /Questions/i }).click();
    await expect(page.getByLabel(/Ask a question/i)).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, '375-questions.png'), animations: 'disabled' });
    await assertClean(page, '375 questions');

    // Leave -> Summary
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page).toHaveURL(/\/sessions\/session-1\/summary$/);
    await expect(page.getByText('Finish Dijkstra notes')).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, '375-summary.png'), animations: 'disabled' });
    await assertClean(page, '375 summary');
  });
});
