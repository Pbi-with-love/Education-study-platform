import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Ranking } from '@nexus/contracts';
import { fixtureUser } from '../tests/helpers/fixtures';
import { socialMaya, socialMe, socialSam } from '../tests/helpers/social';
import { waitForFiniteAnimations } from './helpers/animations';
import { installMockApi } from './helpers/mock-api';
import { E2E_ORIGIN } from './helpers/origin';
import { emptySocialState, installSocialMock } from './helpers/social';

const shots = path.resolve('../artifacts/screenshots/053');
const rankingUrl = '/people?tab=ranking';

async function capture(page: Page, name: string, width: number, section?: Locator) {
  await waitForFiniteAnimations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(axe.violations).toEqual([]);
  if (width === 768) return;
  fs.mkdirSync(shots, { recursive: true });
  const image = path.join(shots, `ranking-${name}-${width}.png`);
  if (section) await section.screenshot({ path: image });
  else await page.screenshot({ path: image, fullPage: true });
}

for (const width of [1440, 1024, 768, 375]) {
  test(`ranking and sharing at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMockApi(page);
    await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
      route.fulfill({
        status: 200,
        headers: {
          'access-control-allow-origin': E2E_ORIGIN,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': 'Content-Type,Authorization',
        },
        json: { ok: true, accessToken: 'e2e-access-token', user: fixtureUser },
      }),
    );
    const state = await installSocialMock(page, emptySocialState());
    await page.goto(rankingUrl);
    const rankingTab = page.getByRole('tab', { name: 'Ranking' });
    await expect(rankingTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/Compare focus time with friends/)).toBeVisible();
    await expect.poll(() => rankingTab.evaluate((tab) => {
      const row = tab.parentElement!.getBoundingClientRect();
      const bounds = tab.getBoundingClientRect();
      return bounds.left >= row.left && bounds.right <= row.right + 1;
    })).toBe(true);
    await rankingTab.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/tab=followers/);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/tab=ranking/);
    await expect(page.getByText(/Compare focus time with friends/)).toBeVisible();
    await capture(page, 'off', width);

    const settings = page.getByRole('link', { name: 'What I share' });
    await settings.focus();
    await page.keyboard.press('Enter');
    const toggle = page.getByRole('switch', { name: 'Ranking among friends' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await capture(page, 'switch', width, page.locator('#sharing'));

    await page.goto(rankingUrl);
    await expect(page.getByText(/No places this week yet/)).toBeVisible();
    await capture(page, 'empty', width);

    state.ranking = {
      ...state.ranking,
      on: true,
      me: { minutes: 185, place: 2 },
      top: [
        { person: socialMaya, isMe: false, minutes: 200, place: 1 },
        { person: socialMe, isMe: true, minutes: 185, place: 2 },
        { person: socialSam, isMe: false, minutes: 185, place: 2 },
      ],
    };
    await page.reload();
    await expect(page.getByText('You are in place 2.')).toBeVisible();
    await capture(page, 'on', width);

    const top: Ranking['top'] = Array.from({ length: 6 }, (_, index) => ({
      person: {
        userId: `person-${index}`, username: `person${index}`,
        displayName: String.fromCharCode(65 + index).repeat(100), avatarUrl: null,
      },
      isMe: false, minutes: 2400, place: 1,
    }));
    state.ranking = { ...state.ranking, me: { minutes: 0, place: null }, top };
    await page.reload();
    await expect(page.getByTitle(top[0].person.displayName)).toBeVisible();
    const list = page.getByRole('list').filter({ has: page.getByTitle(top[0].person.displayName) });
    await expect(list.getByRole('listitem')).toHaveCount(6);
    await capture(page, 'long', width);
  });
}
