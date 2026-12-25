import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { GroupChallenge } from '@nexus/contracts';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { GROUP_ID, installGroupsApi, makeGroup } from './helpers/groups';
import { installMockApi } from './helpers/mock-api';

const shots = path.resolve('../artifacts/screenshots/053');
const startsAt = '2026-12-21T18:30:00Z';
const endsAt = '2026-12-28T18:30:00Z';
const longName = 'Abcdefghij'.repeat(6);
const partner = { name: 'Zyxwvutsrq'.repeat(6), icon: 'book', color: 'blue' } as const;
const running: GroupChallenge = {
  startsAt, endsAt, asOf: '2026-12-22T18:30:00Z', state: 'running', ourMinutesNow: 245,
  outcome: null, us: { minutes: 210 }, them: { ...partner, minutes: 240 },
};

async function check(page: Page, name: string, width: number) {
  await waitForFiniteAnimations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(axe.violations).toEqual([]);
  const small = await page.evaluate(() => {
    const element = document.querySelector('[role="dialog"]') ?? [...document.querySelectorAll('h3')].find((item) => item.textContent === 'Challenge')?.parentElement;
    return [...(element?.querySelectorAll('button, input') ?? [])]
      .filter((item) => item.getBoundingClientRect().height < 44)
      .map((item) => item.textContent);
  });
  expect(small).toEqual([]);
  if (width !== 768) {
    fs.mkdirSync(shots, { recursive: true });
    // A full-page capture at 1024 briefly crosses the desktop breakpoint, which remounts the cards and closes a dialog.
    const fullPage = width !== 1024 || (await page.getByRole('dialog').or(page.getByRole('alertdialog')).count()) === 0;
    await page.screenshot({ path: path.join(shots, `${name}-${width}.png`), fullPage });
  }
}

async function press(page: Page, label: string) {
  const button = page.getByRole('button', { name: label, exact: true }).last();
  await button.focus();
  await page.keyboard.press('Enter');
}

for (const width of [1440, 1024, 768, 375]) {
  test(`group week and challenge at ${width}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: width < 1024 ? 812 : 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);
    const world = await installGroupsApi(page, { exists: true, group: makeGroup('owner', { name: longName }) });
    await page.route(/\/api\/groups\/[^/]+\/(weekly-goal|challenge\/(link|preview|accept|stop)|messages)(\?.*)?$/, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      const headers = {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-methods': 'GET,PUT,POST,DELETE,OPTIONS',
        'access-control-allow-headers': 'Content-Type,Authorization',
      };
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
      let answer: object = {};
      if (url.pathname.endsWith('/messages')) {
        answer = { messages: [], hasMore: false };
      } else if (url.pathname.endsWith('/weekly-goal')) {
        world.week = { ...world.week, goalMinutes: request.postDataJSON().minutes };
        answer = { week: world.week };
      } else if (url.pathname.endsWith('/link')) {
        world.link = method === 'POST' ? { code: 'ours-053', expiresAt: endsAt } : null;
        answer = { link: world.link };
      } else if (url.pathname.endsWith('/preview')) {
        answer = { from: partner };
      } else {
        world.challenge = url.pathname.endsWith('/stop') && world.challenge
          ? { ...world.challenge, state: 'stopped', ourMinutesNow: null }
          : { ...running, asOf: startsAt };
        answer = { challenge: world.challenge };
      }
      return route.fulfill({ status: 200, headers, json: { ok: true, ...answer } });
    });

    await page.goto(`/groups/${GROUP_ID}?tab=about`);
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('No challenge right now.')).toBeVisible();
    if (width >= 1024) await expect(page.getByText('No messages yet. This chat stays when a session ends.')).toBeVisible();
    await check(page, 'group-empty', width);

    await press(page, 'Set a weekly goal');
    await expect(page.getByLabel('Minutes per week')).toBeFocused();
    await page.keyboard.type('600');
    await check(page, 'goal-dialog', width);
    await press(page, 'Save');
    await expect(page.getByText(/of 10 h/)).toBeVisible();
    await check(page, 'group-goal', width);

    world.week = { ...world.week, minutes: 2400 };
    socket.emit('group:changed', { groupId: GROUP_ID }, 'live');
    await expect(page.getByText('Goal reached.')).toBeVisible();
    await check(page, 'group-goal-reached', width);

    await press(page, 'Invite a group');
    await check(page, 'invite-dialog', width);
    await press(page, 'Make a code');
    await expect(page.getByRole('button', { name: 'Copy code' })).toBeFocused();
    await check(page, 'invite-code', width);
    await page.keyboard.press('Escape');
    await press(page, 'I have a code');
    await expect(page.getByLabel('Challenge code')).toBeFocused();
    await page.keyboard.type('partner-053');
    await check(page, 'code-dialog', width);
    await press(page, 'Continue');
    await expect(page.getByText(/would like a challenge with/)).toBeFocused();
    await check(page, 'code-preview', width);
    await press(page, 'Start challenge');
    await expect(page.getByText(/first totals come/)).toBeVisible();
    await check(page, 'group-challenge-first-day', width);

    world.challenge = running;
    socket.emit('group:changed', { groupId: GROUP_ID }, 'live');
    await expect(page.getByText(/updated once a day/)).toBeVisible();
    await check(page, 'group-challenge-running', width);
    await press(page, 'Stop challenge');
    await check(page, 'stop-dialog', width);
    await press(page, 'Stop challenge');
    await expect(page.getByText(/stopped early/)).toBeVisible();
    await check(page, 'group-challenge-stopped', width);

    world.challenge = { ...running, state: 'ended', outcome: 'won', us: { minutes: 245 }, ourMinutesNow: null };
    socket.emit('group:changed', { groupId: GROUP_ID }, 'live');
    await expect(page.getByText(/Your group had more/)).toBeVisible();
    await check(page, 'group-challenge-ended-more', width);
    world.challenge = { ...running, state: 'ended', outcome: 'lost', ourMinutesNow: null };
    socket.emit('group:changed', { groupId: GROUP_ID }, 'live');
    await expect(page.getByText(/Your group studied together/)).toBeVisible();
    await check(page, 'group-challenge-ended-less', width);
  });
}
