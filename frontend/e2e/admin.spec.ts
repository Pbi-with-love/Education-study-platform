import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { API, installAdminApi, LONG, reply } from './helpers/admin';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
];

async function check(page: Page) {
  await waitForFiniteAnimations(page);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'horizontal overflow').toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[role="main"] button, [role="main"] a, [role="dialog"] button, main button')]
      .filter((el) => el.offsetParent !== null)
      .filter((el) => el.getBoundingClientRect().height < 43.5)
      .map((el) => el.outerHTML.slice(0, 120)),
  );
  expect(small, 'controls under 44 px').toEqual([]);
}

/** Opens with Enter, fills the one field, and leaves by the keyboard. */
async function command(page: Page, opener: Locator, confirm: string) {
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await check(page);
  await dialog.getByRole('textbox').focus();
  await page.keyboard.insertText(LONG);
  await dialog.getByRole('button', { name: confirm, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installMockApi(page);
  await installFakeSocketIo(page);
});

for (const size of SIZES) {
  test.describe(`at ${size.width} px`, () => {
    test.use({ viewport: size });

    test('reports: hide, resolve, suspend and close, by keyboard', async ({ page }) => {
      const { sent } = await installAdminApi(page);
      await page.goto('/admin');
      await expect(page.getByRole('heading', { level: 2, name: 'Reports' })).toBeVisible();
      await expect(page.getByRole('listitem').first()).toBeVisible();
      await check(page);

      await command(page, page.getByRole('button', { name: /^Hide text: Buy/ }), 'Hide text');
      await expect(page.getByText('The text is hidden.')).toBeVisible();
      await command(page, page.getByRole('button', { name: 'Suspend person: Person 2' }), 'Suspend');
      await expect(page.getByText('Person 2 is suspended.')).toBeVisible();
      await command(page, page.getByRole('button', { name: 'Close room DSA - Graph Sprint' }).first(), 'Close room');
      await expect(page.getByText('The room is closed.')).toBeVisible();
      await command(page, page.getByRole('button', { name: /^Resolve report: Buy/ }), 'Resolve');
      await expect(page.getByText('Report resolved.')).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'Reports' })).toBeFocused();
      expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
        'PUT /reports/report-1/content',
        'PUT /users/user-2/suspension',
        'POST /rooms/room-1/close',
        'PATCH /reports/report-1',
      ]);
    });

    test('look into a private room, then read the log', async ({ page }) => {
      await installAdminApi(page);
      await page.goto('/admin/rooms');
      await page.getByRole('link', { name: 'Look into the room: DSA - Graph Sprint' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Look into this room as an admin' })).toBeVisible();
      await check(page);
      await command(page, page.getByRole('button', { name: 'Look into this room as an admin' }), 'Enter and log');
      await expect(page.getByText('Admin visit. This entry is logged with your reason.')).toBeVisible();

      await page.goto('/admin/log');
      await expect(page.getByRole('listitem').first()).toBeVisible();
      await check(page);
    });

    test('people and rooms', async ({ page }) => {
      await installAdminApi(page);
      await page.goto('/admin/people?q=person');
      await expect(page.getByRole('listitem').first()).toBeVisible();
      await check(page);
      await command(page, page.getByRole('button', { name: 'Make admin: Person 2' }), 'Make admin');
      await page.goto('/admin/rooms');
      await expect(page.getByRole('listitem').first()).toBeVisible();
      await check(page);
    });

    for (const [name, options] of [['empty', { empty: true }], ['failed', { failed: true }]] as const) {
      test(`${name} pages`, async ({ page }) => {
        await installAdminApi(page, options);
        for (const path of ['/admin', '/admin/people?view=suspended', '/admin/rooms', '/admin/log']) {
          await page.goto(path);
          await expect(page.getByText(name === 'empty' ? /^(No|Nobody) / : 'Could not load this.')).toBeVisible();
          await check(page);
        }
      });
    }

    test('the suspended screen', async ({ page }) => {
      await page.goto('/login');
      // The first refresh must be answered before the account is suspended.
      await expect(page.getByPlaceholder('you@example.com')).toBeVisible();
      await page.route(`${API}/api/auth/login`, (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fallback()
          : reply(route, 403, { ok: false, code: 'SUSPENDED', message: 'This account is suspended.', until: '2027-01-02T12:00:00.000Z' }),
      );
      await page.route(`${API}/api/auth/refresh`, (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fallback()
          : reply(route, 403, { ok: false, code: 'SUSPENDED', message: 'This account is suspended.', until: '2027-01-02T12:00:00.000Z' }),
      );
      await page.getByPlaceholder('you@example.com').fill('alex@example.com');
      await page.getByLabel('Password').fill('password123');
      await page.getByRole('button', { name: /Sign in/i }).click();
      await expect(page.getByRole('heading', { name: 'This account is suspended' })).toBeFocused();
      await check(page);
      await page.getByRole('button', { name: 'Try again' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status')).toHaveText('Still suspended.');
      await check(page);
    });
  });
}

test('a user at /admin sees "Page not found" and loads no admin code', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/explore/);
  await page.goto('/admin/people');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  expect(asked.filter((url) => /AdminPages|adminService|features\/admin|pages\/admin|\/api\/admin/.test(url))).toEqual([]);
});

test('Spec 058 (056): admin navigation Tab order and axe check', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installAdminApi(page);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 2, name: 'Reports' })).toBeVisible();
  await check(page);

  const nav = page.getByRole('navigation', { name: 'Admin' });
  const reportsLink = nav.getByRole('link', { name: 'Reports' });
  await reportsLink.focus();
  await expect(reportsLink).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(nav.getByRole('link', { name: 'People' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(nav.getByRole('link', { name: 'Rooms' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(nav.getByRole('link', { name: 'Log' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tab', { name: 'Open' })).toBeFocused();
});
