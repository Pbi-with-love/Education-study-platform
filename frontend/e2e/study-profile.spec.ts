import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { socialMaya } from '../tests/helpers/social';
import { E2E_ORIGIN } from './helpers/origin';
import { installStudyProfile, installVisitorProfile, PROFILE_API, PROFILE_SIZES, profileState, publicCode } from './helpers/profile';

const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function assertLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const violations = (await new AxeBuilder({ page }).withTags(wcag).analyze()).violations;
  expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))).toEqual([]);
}

async function tabTo(page: Page, target: Locator) {
  for (let index = 0; index < 70 && !(await target.evaluate(node => node === document.activeElement)); index++) {
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

for (const size of [PROFILE_SIZES[0], PROFILE_SIZES[2]]) {
  test(`arranges the desk by keyboard and shares with a signed-out visitor at ${size.width}`, async ({ page, browser }) => {
    const state = profileState();
    await installStudyProfile(page, state);
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/profile');
    await expect(page.getByText('Not earned yet')).toBeVisible();
    const tile = page.getByRole('button', { name: /Place 3 of 6/ });
    await expect(tile).toHaveAccessibleName('Place 3 of 6: Globe');
    await tabTo(page, tile);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Mug On place 1' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tile).toHaveAccessibleName('Place 3 of 6: Mug');
    await expect(tile).toBeFocused();
    await expect(page.getByText('Mug and Globe changed places.')).toHaveCount(1);
    const visibility = page.getByRole('switch', { name: 'Show my desk on my page' });
    await tabTo(page, visibility);
    await page.keyboard.press('Space');
    await expect(visibility).toBeChecked();
    await page.reload();
    await expect(tile).toHaveAccessibleName('Place 3 of 6: Mug');
    await page.goto(`/people/${socialMaya.userId}`);
    await expect(page.getByRole('heading', { name: 'Desk' })).toBeVisible();
    await expect(page.getByText('Mug')).toBeVisible();
    await expect(page.getByText(/found on/i)).toHaveCount(0);

    await page.goto('/profile');
    await page.getByRole('button', { name: 'New link' }).click();
    const dialog = page.getByRole('dialog', { name: 'New link' });
    await dialog.getByRole('checkbox', { name: 'My name' }).check();
    await dialog.getByRole('checkbox', { name: 'First Room' }).check();
    await dialog.getByRole('checkbox', { name: 'Study time' }).check();
    await dialog.getByRole('button', { name: 'Make link' }).click();
    await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeFocused();
    const preview = await dialog.getByRole('heading', { name: /on Nexus/ }).locator('..').textContent();
    await dialog.getByRole('button', { name: 'Done' }).click();
    const url = await page.getByRole('link', { name: 'Open' }).getAttribute('href');
    expect(url).toBeTruthy();

    const visitorContext = await browser.newContext({ viewport: size });
    const visitor = await visitorContext.newPage();
    try {
      await installVisitorProfile(visitor, state);
      const requests: string[] = [];
      visitor.on('request', request => requests.push(request.url()));
      const shareRequest = visitor.waitForRequest(request => request.url().startsWith(`${PROFILE_API}/api/shares/`));
      await visitor.goto(url!);
      expect(await (await shareRequest).headerValue('authorization')).toBeNull();
      expect(await (await shareRequest).headerValue('cookie')).toBeNull();
      const heading = visitor.getByRole('heading', { name: /on Nexus/ });
      await expect(heading.locator('..')).toHaveText(preview!);
      expect(requests.filter(request => request.includes('/api/'))).toEqual([`${PROFILE_API}/api/shares/${state.links[0].code}`]);
      expect(requests.every(request => [E2E_ORIGIN, PROFILE_API].includes(new URL(request).origin))).toBe(true);
      await assertLayout(visitor);
      await page.getByRole('button', { name: 'Take back' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Take back' }).click();
      await expect(page.getByRole('button', { name: 'New link' })).toBeFocused();
      await visitor.reload();
      await expect(visitor.getByText('This link does not work.')).toBeVisible();
      const missing = await visitor.getByRole('main').innerHTML();
      await visitor.goto('/share/abc');
      await expect(visitor.getByRole('main')).toHaveJSProperty('innerHTML', missing);
      await assertLayout(visitor);
    } finally {
      await visitorContext.close();
    }
  });
}

for (const size of [...PROFILE_SIZES, { width: 768, height: 1024 }]) {
  test(`wraps long names and large lists and passes axe at ${size.width}`, async ({ page }) => {
    const state = profileState('long');
    await installStudyProfile(page, state);
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/profile');
    await expect(page.getByRole('button', { name: 'Take back' })).toHaveCount(10);
    await expect(page.getByRole('button', { name: 'New link' })).toBeDisabled();
    await assertLayout(page);
    state.links = state.links.slice(0, 9);
    await page.reload();
    await page.getByRole('button', { name: 'New link' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('checkbox')).toHaveCount(14);
    await dialog.getByRole('checkbox', { name: 'My name' }).check();
    for (const badge of state.badges) await dialog.getByRole('checkbox', { name: badge.name }).check();
    expect(await dialog.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(node => node.clientWidth));
    await assertLayout(page);
    await page.goto(`/share/${publicCode}`);
    await expect(page.getByRole('listitem')).toHaveCount(10);
    await assertLayout(page);
  });
}

for (const timezoneId of ['America/Los_Angeles', 'Pacific/Auckland']) {
  test(`keeps the share date in ${timezoneId}`, async ({ browser }) => {
    const visitor = await browser.newPage({ timezoneId });
    try {
      await installVisitorProfile(visitor, profileState());
      await visitor.goto(`${E2E_ORIGIN}/share/${publicCode}`);
      await expect(visitor.getByText('As of 24 Dec 2026. Measured by Nexus in study rooms.')).toBeVisible();
    } finally {
      await visitor.close();
    }
  });
}
