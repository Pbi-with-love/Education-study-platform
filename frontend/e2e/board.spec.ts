import { E2E_ORIGIN } from './helpers/origin';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  BOARD_A2_ID,
  BOARD_Q1_ID,
  contributorSam,
  makeBoardAnswer,
} from '../tests/helpers/board';
import { fixtureUser } from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { filledBoardState, installBoardMock, longBoardState } from './helpers/board';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const DESKTOP = { width: 1440, height: 900 };
const TABLET = { width: 768, height: 1024 };
const PHONE = { width: 375, height: 812 };

async function signIn(page: Page) {
  await installMockApi(page);
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': E2E_ORIGIN,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'Content-Type,Authorization',
      },
      body: JSON.stringify({ ok: true, accessToken: 'e2e-access-token', user: fixtureUser }),
    }),
  );
}

async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 80; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

async function assertSound(page: Page) {
  await waitForFiniteAnimations(page);
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `overflow: ${scrollWidth} > ${innerWidth}`).toBeLessThanOrEqual(innerWidth);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations,
    results.violations.map((v) => `${v.id}: ${v.help} ${v.nodes[0]?.target}`).join('\n'),
  ).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page);
});

for (const size of [DESKTOP, PHONE]) {
  test(`publish, answer, accept, remove, withdraw by keyboard at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    const state = filledBoardState();
    const pubId = state.publishable[0].questionId;
    // Seed an answer from Sam on the question once it is published
    const samAnswer = makeBoardAnswer({
      id: BOARD_A2_ID,
      body: 'Use Kahn algorithm when you want cycle detection via queue length.',
      author: contributorSam,
      isAccepted: false,
      isMine: false,
    });
    state.answersByQuestion[pubId] = [samAnswer];
    await installBoardMock(page, state);

    // 1. Publish from /board/mine by keyboard
    await page.goto('/board/mine');
    const publishTrigger = page.getByRole('button', { name: 'Put on the board' }).first();
    await tabTo(page, publishTrigger);
    await page.keyboard.press('Enter');
    const publishDialog = page.getByRole('dialog');
    await expect(publishDialog).toBeVisible();
    await assertSound(page);

    const publishSubmit = publishDialog.getByRole('button', { name: 'Publish anonymously' });
    await tabTo(page, publishSubmit);
    await page.keyboard.press('Enter');
    await expect(publishDialog).toBeHidden();
    await expect(page.getByText('It is on the board.')).toBeVisible();

    // 2. Open the published question
    await page.goto(`/board/${pubId}`);
    await expect(page.getByText(samAnswer.body)).toBeVisible();

    // 3. Answer my own question by keyboard
    const answerBox = page.getByRole('textbox', { name: 'Your answer' });
    await tabTo(page, answerBox);
    await page.keyboard.type('Adding my own follow-up answer.');
    const postBtn = page.getByRole('button', { name: 'Post answer' });
    await tabTo(page, postBtn);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Adding my own follow-up answer.')).toBeVisible();

    // 4. Accept Sam's answer via keyboard menu
    const samMenu = page.getByRole('button', {
      name: `Options for the answer by ${contributorSam.displayName}`,
    });
    await tabTo(page, samMenu);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Accept answer' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Accepted answer', { exact: true })).toBeVisible();

    // 5. Remove Sam's answer via keyboard menu + confirm dialog
    await tabTo(page, samMenu);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Remove answer' })).toBeVisible();
    await page.keyboard.press('Enter');
    const removeDialog = page.getByRole('dialog');
    await expect(removeDialog).toBeVisible();
    await assertSound(page);
    await tabTo(page, removeDialog.getByRole('button', { name: 'Remove answer' }));
    await page.keyboard.press('Enter');
    await expect(removeDialog).toBeHidden();
    await expect(page.getByText(samAnswer.body)).toBeHidden();

    // 6. Withdraw question via keyboard menu + confirm dialog
    const qMenu = page.getByRole('button', { name: 'Options for this question' });
    await tabTo(page, qMenu);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Withdraw question' })).toBeVisible();
    await page.keyboard.press('Enter');
    const withdrawDialog = page.getByRole('dialog');
    await expect(withdrawDialog).toBeVisible();
    await tabTo(page, withdrawDialog.getByRole('button', { name: 'Withdraw question' }));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/board$/);
  });
}

for (const size of [PHONE, TABLET, DESKTOP]) {
  test(`axe and no overflow at ${size.width} with long data (1000/4000 chars, 60-char name, 45 answers)`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    await installBoardMock(page, longBoardState());

    for (const url of ['/board', '/board/mine', `/board/${BOARD_Q1_ID}`]) {
      await page.goto(url);
      await expect(page.getByRole('main')).toBeVisible();
      await assertSound(page);
    }

    // Open menu on long question page and verify axe + overflow
    await page.getByRole('button', { name: 'Options for this question' }).click();
    await expect(page.getByRole('menuitem', { name: 'Withdraw question' })).toBeVisible();
    await assertSound(page);
  });
}

for (const size of [PHONE, DESKTOP]) {
  test(`axe and no overflow at ${size.width} on answer menu, publish, confirm, and report dialogs`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    await installBoardMock(page, filledBoardState());

    // Publish dialog
    await page.goto('/board/mine');
    await page.getByRole('button', { name: 'Put on the board' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertSound(page);

    // Answer menu + Report dialog on a non-mine question
    await page.goto(`/board/${BOARD_Q1_ID}`);
    await page.getByRole('button', { name: `Options for the answer by ${contributorSam.displayName}` }).click();
    await expect(page.getByRole('menuitem', { name: 'Report' })).toBeVisible();
    await assertSound(page);
    await page.getByRole('menuitem', { name: 'Report' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertSound(page);
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Confirm dialog (withdraw on own question)
    const ownQId = filledBoardState().questions[1].id;
    await page.goto(`/board/${ownQId}`);
    await page.getByRole('button', { name: 'Options for this question' }).click();
    await page.getByRole('menuitem', { name: 'Withdraw question' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertSound(page);
  });
}

test('Spec 058 AC6: lone accepted answer hides "Other answers" heading; multiple answers keep it', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  const state = filledBoardState();
  const acceptedOnlyQ = state.questions[0];
  const accepted = makeBoardAnswer({
    id: BOARD_A2_ID,
    body: 'Sole accepted answer.',
    author: contributorSam,
    isAccepted: true,
    isMine: false,
  });
  acceptedOnlyQ.acceptedAnswer = accepted;
  acceptedOnlyQ.answerCount = 1;
  state.answersByQuestion[acceptedOnlyQ.id] = [accepted];
  await installBoardMock(page, state);

  await page.goto(`/board/${acceptedOnlyQ.id}`);
  await expect(page.getByText('Sole accepted answer.')).toBeVisible();
  await expect(page.getByText('Accepted answer', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Other answers' })).toHaveCount(0);
  await expect(page.getByText('No answers yet.')).toHaveCount(0);
  await assertSound(page);

  // Add a second answer -> "Other answers" heading appears
  const second = makeBoardAnswer({
    id: '22222222-2222-4222-8222-222222222299',
    body: 'Additional perspective.',
    author: contributorSam,
    isAccepted: false,
    isMine: false,
  });
  acceptedOnlyQ.answerCount = 2;
  state.answersByQuestion[acceptedOnlyQ.id] = [accepted, second];
  await page.reload();
  await expect(page.getByText('Additional perspective.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Other answers' })).toBeVisible();
  await assertSound(page);
});
