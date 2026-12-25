import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fixtureUser } from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { installMockApi } from './helpers/mock-api';
import { E2E_ORIGIN } from './helpers/origin';
import { installPostsMock, myPostId, newPostId, postsState, readerPostId } from './helpers/posts';

const sizes = [
  { width: 1440, height: 900 },
  { width: 1024, height: 850 },
  { width: 375, height: 812 },
];

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installMockApi(page);
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) => route.fulfill({
    json: { ok: true, accessToken: 'posts-test-token', user: fixtureUser },
    headers: {
      'access-control-allow-origin': E2E_ORIGIN,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'Content-Type,Authorization',
    },
  }));
});

async function tabTo(page: Page, locator: Locator) {
  await expect(locator).toBeVisible();
  for (let index = 0; index < 70; index += 1) {
    if (await locator.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(locator).toBeFocused();
}

async function press(page: Page, locator: Locator, key = 'Enter') {
  await tabTo(page, locator);
  await page.keyboard.press(key);
}

async function checkAndCapture(page: Page, width: number, label: string) {
  await waitForFiniteAnimations(page);
  const overflow = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth > window.innerWidth,
    dialog: [...document.querySelectorAll('[role="dialog"]')].some((el) => el.scrollWidth > el.clientWidth),
  }));
  expect(overflow).toEqual({ page: false, dialog: false });
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(axe.violations, axe.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target}`).join('\n')).toEqual([]);
  await page.screenshot({ path: `../artifacts/screenshots/048/${width}-${label}.png`, animations: 'disabled' });
}

for (const size of [sizes[0], sizes[2]]) {
  test(`agree, write, refresh, publish, mark, edit and delete by keyboard at ${size.width}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(size);
    const state = postsState();
    await installPostsMock(page, state);

    await page.goto('/notes?tab=about-me');
    await press(page, page.getByRole('button', { name: 'Read the post' }));
    const consent = page.getByRole('dialog', { name: 'Make your words public?' });
    await expect(consent.getByText('We checked each edge once.')).toBeVisible();
    await press(page, consent.getByRole('button', { name: 'Agree' }));
    await expect(consent).toBeHidden();
    await expect(page.getByRole('button', { name: 'Take back' })).toBeVisible();

    await page.goto('/posts');
    await press(page, page.getByRole('link', { name: 'Write a post' }));
    await tabTo(page, page.getByRole('textbox', { name: 'Title' }));
    await page.keyboard.type('How I checked the proof');
    await tabTo(page, page.getByRole('textbox', { name: 'Text' }));
    await page.keyboard.type('I drew the smallest graph that could fail.');
    await press(page, page.getByRole('checkbox', { name: /Draw the smallest graph/ }), 'Space');
    await page.reload();
    await expect(page.getByText('We kept your unsaved text.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('How I checked the proof');
    await expect(page.getByRole('checkbox', { name: /Draw the smallest graph/ })).toBeChecked();
    await press(page, page.getByRole('button', { name: 'Publish' }));
    await expect(page).toHaveURL(new RegExp(`/posts/${newPostId}$`));
    await expect(page.getByRole('article', { name: 'Post', exact: true })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'How I checked the proof' })).toBeVisible();

    await page.goto(`/posts/${readerPostId}`);
    const helpful = page.getByRole('button', { name: 'Helpful' });
    await press(page, helpful);
    await expect(helpful).toHaveAttribute('aria-pressed', 'true');

    await page.goto(`/posts/${newPostId}`);
    await press(page, page.getByRole('button', { name: 'Options for this post' }));
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
    await page.keyboard.press('Enter');
    const title = page.getByRole('textbox', { name: 'Title' });
    await tabTo(page, title);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    await page.keyboard.type('How I fixed the proof');
    await press(page, page.getByRole('button', { name: 'Save', exact: true }));
    await expect(page.getByRole('heading', { name: 'How I fixed the proof' })).toBeVisible();
    await press(page, page.getByRole('button', { name: 'Options for this post' }));
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Delete post' })).toBeFocused();
    await page.keyboard.press('Enter');
    await press(page, page.getByRole('dialog').getByRole('button', { name: 'Delete post' }));
    await expect(page).toHaveURL(/\/posts\?mine=true$/);
    await expect(page.getByRole('region', { name: 'Posts' })).toBeFocused();
  });
}

for (const size of sizes) {
  test(`axe, overflow and screenshots with long content at ${size.width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    const state = postsState(true);
    await installPostsMock(page, state);
    const reader = state.posts.get(readerPostId)!;

    await page.goto('/posts');
    await expect(page.getByRole('heading', { name: 'Newest' })).toBeVisible();
    await expect(page.getByRole('link', { name: reader.title })).toHaveCount(2);
    await checkAndCapture(page, size.width, 'posts');
    const more = page.getByRole('button', { name: 'Load more' });
    await more.click();
    await expect(page.getByRole('link', { name: 'Graph study reflection 38' })).toBeVisible();
    await more.click();
    await expect(page.getByRole('link', { name: 'Graph study reflection 43' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow).toBe(false);

    await page.goto('/posts/new');
    await expect(page.getByRole('checkbox')).toHaveCount(10);
    await page.getByRole('textbox', { name: 'Title' }).fill(reader.title);
    await page.getByRole('textbox', { name: 'Text' }).fill(reader.body);
    await checkAndCapture(page, size.width, 'new');

    await page.goto(`/posts/${readerPostId}`);
    await expect(page.getByRole('heading', { name: 'Quotes' })).toBeVisible();
    await checkAndCapture(page, size.width, 'post');
    await page.getByRole('button', { name: 'Options for this post' }).click();
    await expect(page.getByRole('menuitem', { name: 'Report' })).toBeVisible();
    await checkAndCapture(page, size.width, 'menu');
    await page.getByRole('menuitem', { name: 'Report' }).click();
    await expect(page.getByRole('dialog', { name: 'Report this post' })).toBeVisible();
    await checkAndCapture(page, size.width, 'report');

    await page.goto(`/posts/${myPostId}/edit`);
    await expect(page.getByRole('checkbox')).toHaveCount(10);
    await checkAndCapture(page, size.width, 'edit');

    await page.goto(`/posts/${myPostId}`);
    await expect(page.getByRole('heading', { name: 'Notes in this post' })).toBeVisible();
    await checkAndCapture(page, size.width, 'author-post');
    await page.getByRole('button', { name: 'Options for this post' }).click();
    await page.getByRole('menuitem', { name: 'Delete post' }).click();
    await expect(page.getByRole('dialog', { name: 'Delete post?' })).toBeVisible();
    await checkAndCapture(page, size.width, 'delete');

    await page.goto('/notes?tab=about-me');
    const read = page.getByRole('button', { name: 'Read the post' });
    await expect(read).toBeVisible();
    await checkAndCapture(page, size.width, 'about-me');
    await read.click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: reader.title })).toBeVisible();
    await checkAndCapture(page, size.width, 'consent');
  });
}
