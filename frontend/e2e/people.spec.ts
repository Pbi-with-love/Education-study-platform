import { E2E_ORIGIN } from './helpers/origin';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fixtureUser } from '../tests/helpers/fixtures';
import { socialMaya, socialNora, socialSam } from '../tests/helpers/social';
import { waitForFiniteAnimations } from './helpers/animations';
import { installMockApi } from './helpers/mock-api';
import {
  emptySocialState,
  filledSocialState,
  installSocialMock,
  LONG_NAME,
  longSocialState,
} from './helpers/social';

const SHOTS_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '046');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const DESKTOP = { width: 1440, height: 900 };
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

/** Every control of the page's content is at least 44 px high. */
async function assertTargets(page: Page) {
  const small = await page.getByRole('main').evaluate((main) =>
    Array.from(main.querySelectorAll('a[href], button, input'))
      .map((el) => ({ box: el.getBoundingClientRect(), name: el.textContent || el.getAttribute('aria-label') }))
      .filter(({ box }) => box.width > 0 && box.height < 43.5)
      .map(({ box, name }) => `${name}: ${box.height}`),
  );
  expect(small).toEqual([]);
}

async function shoot(page: Page, name: string) {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  await waitForFiniteAnimations(page);
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), fullPage: true, animations: 'disabled' });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page);
});

for (const size of [DESKTOP, PHONE]) {
  test(`switch on, follow, feed, remove, allow, dismiss by keyboard at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    const state = await installSocialMock(
      page,
      filledSocialState(),
    );
    state.following = [];
    state.removed = [];
    state.sharing.sessions = false;

    await page.goto('/settings#sharing');
    const sessions = page.getByRole('switch', { name: 'Study sessions' });
    await tabTo(page, sessions);
    await page.keyboard.press('Space');
    await expect(sessions).toHaveAttribute('aria-checked', 'true');

    await page.goto(`/people/${socialMaya.userId}`);
    await tabTo(page, page.getByRole('button', { name: 'Follow', exact: true }));
    await page.keyboard.press('Enter');
    await expect(page.getByText(`You follow ${socialMaya.displayName}.`)).toBeVisible();

    await tabTo(page, page.getByRole('link', { name: 'Open feed' }));
    await page.keyboard.press('Enter');
    await expect(page.getByText('reached 3 goals in a session.')).toBeVisible();

    await page.goto('/people?tab=followers');
    await tabTo(page, page.getByRole('button', { name: `Remove ${socialSam.displayName}` }));
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await assertSound(page);
    await shoot(page, `dialog-remove-${size.width}`);
    await tabTo(page, dialog.getByRole('button', { name: 'Remove' }));
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(
      page.getByText(`You don't let ${socialSam.displayName} follow you.`),
    ).toBeVisible();

    await tabTo(page, page.getByRole('button', { name: `Allow again ${socialSam.displayName}` }));
    await page.keyboard.press('Enter');
    await expect(page.getByText("They may follow you again, but don't yet.")).toBeVisible();

    await page.goto('/people?tab=suggested');
    await tabTo(page, page.getByRole('button', { name: `Not for me ${socialNora.displayName}` }));
    await page.keyboard.press('Enter');
    await assertSound(page);
    await shoot(page, `dialog-dismiss-${size.width}`);
    await tabTo(page, page.getByRole('dialog').getByRole('button', { name: "Don't suggest" }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: socialNora.displayName })).toBeHidden();
  });
}

const SCREENS = [
  ['feed', '/people?tab=feed'],
  ['suggested', '/people?tab=suggested'],
  ['following', '/people?tab=following'],
  ['followers', '/people?tab=followers'],
  ['person', `/people/${socialSam.userId}`],
  ['sharing', '/settings#sharing'],
] as const;

const STATES = [
  ['', filledSocialState],
  ['-empty', emptySocialState],
  ['-long', longSocialState],
] as const;

for (const [suffix, makeState] of STATES) {
  test(`no overflow, 44 px targets and axe clean on every screen${suffix}`, async ({ page }) => {
    test.setTimeout(120_000);
    const state = makeState();
    await installSocialMock(page, state);
    for (const [screen, url] of SCREENS) {
      const target = suffix === '-long' && screen === 'person' ? `/people/${state.people[0].userId}` : url;
      await page.setViewportSize(DESKTOP);
      await page.goto(target);
      await expect(page.getByRole('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
      for (const width of [1440, 1024, 768, 375]) {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
        await assertSound(page);
        // The settings page has older sections; this piece answers for its own.
        if (screen !== 'sharing') await assertTargets(page);
        if (width !== 768) await shoot(page, `${screen}${suffix}-${width}`);
      }
    }
  });
}

test('axe is clean with the menu open and with the dialog of the person page', async ({ page }) => {
  await installSocialMock(page, filledSocialState());
  for (const size of [DESKTOP, PHONE]) {
    await page.setViewportSize(size);
    await page.goto(`/people/${socialSam.userId}`);
    await page.getByRole('button', { name: `Actions for ${socialSam.displayName}` }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await assertSound(page);
    await page.getByRole('menuitem').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertSound(page);
  }
});

test('a long name is cut with the full one in title', async ({ page }) => {
  await installSocialMock(page, longSocialState());
  await page.setViewportSize(PHONE);
  await page.goto('/people/user-long');
  await expect(page.getByRole('heading', { name: LONG_NAME })).toHaveAttribute('title', LONG_NAME);
});

test('each of the nine rail entries is reachable at 1440x600 by mouse and keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto('/explore');
  const rail = page.getByRole('navigation', { name: 'Primary navigation' });
  const names = ['Explore', 'Dashboard', 'Profile', 'Study Room', 'Groups', 'Notes', 'Community', 'Settings', 'Log out'];
  for (const name of names) {
    const entry = rail.getByRole('button', { name, exact: true });
    await entry.scrollIntoViewIfNeeded();
    await expect(entry).toBeInViewport({ ratio: 1 });
    await entry.click({ trial: true });
  }
  await rail.evaluate((el) => el.scrollTo(0, 0));
  await rail.getByRole('button', { name: 'Go to Landing' }).focus();
  for (const name of names) {
    await page.keyboard.press('Tab');
    const entry = rail.getByRole('button', { name, exact: true });
    await expect(entry).toBeFocused();
    await expect(entry).toBeInViewport({ ratio: 1 });
  }
  await shoot(page, 'rail-1440x600');
});
