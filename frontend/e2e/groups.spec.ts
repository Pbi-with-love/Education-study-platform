import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import {
  GROUP_ID,
  installGroupsApi,
  inviteCode,
  lastSession,
  makeGroup,
  maya,
  me,
  member,
  room,
  sam,
  type GroupWorld,
} from './helpers/groups';
import { installMockApi } from './helpers/mock-api';

const SHOTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../artifacts/screenshots/038',
);
const PATH = `/groups/${GROUP_ID}`;
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 900 },
  { width: 375, height: 812 },
] as const;
const LONG_NAME = 'Abcdefghij'.repeat(6);

async function assertClean(page: Page, label: string) {
  await waitForFiniteAnimations(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow, `Horizontal overflow on ${label}`).toBe(false);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(axe.violations, `Axe violations on ${label}`).toEqual([]);
}

/** Every control of the page or the open dialog is at least 44 px high (radios: their tile). */
async function assertTargets(page: Page, label: string) {
  const small = await page.evaluate(() => {
    const scope = document.querySelector('[role="dialog"]:last-of-type') ?? document.querySelector('main') ?? document.body;
    return [...scope.querySelectorAll('button, a[href], input:not(.sr-only), label:has(input.sr-only)')]
      .filter((el) => el.getClientRects().length > 0)
      .filter((el) => el.getBoundingClientRect().height < 43.5)
      .map((el) => `${el.tagName} ${el.textContent ?? ''}`);
  });
  expect(small, `Controls under 44px on ${label}`).toEqual([]);
}

async function snap(page: Page, name: string) {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), fullPage: true });
}

/** Checks and shoots the state at all three widths, then goes back to 1440. */
async function atAllSizes(page: Page, name: string) {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await assertClean(page, `${name}@${size.width}`);
    if (size.width === 375) await assertTargets(page, `${name}@375`);
    await snap(page, `${name}-${size.width}`);
  }
  await page.setViewportSize(SIZES[0]);
}

async function signIn(page: Page, target: string) {
  await page.goto(target);
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
}

async function start(page: Page, initial: Partial<GroupWorld> = {}) {
  await installMockApi(page);
  const socket = await installFakeSocketIo(page);
  const world = await installGroupsApi(page, initial);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return { world, socket };
}

const bigGroup = () =>
  makeGroup('owner', {
    name: LONG_NAME,
    members: [
      member(me, 'owner'),
      member(maya, 'moderator'),
      ...Array.from({ length: 10 }, (_, i) =>
        member({ ...sam, userId: `u${i}`, displayName: i === 0 ? LONG_NAME : `Person ${i}` }, 'member'),
      ),
    ],
  });

test('create, invite, hand over and leave by keyboard', async ({ page }) => {
  const { world } = await start(page);
  await signIn(page, '/groups');
  await expect(page.getByText('You are in no group yet.')).toBeVisible();
  await atAllSizes(page, 'list-empty');

  const create = page.getByRole('button', { name: 'Create a group' });
  await create.focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog', { name: 'Create a group' });
  await expect(form).toBeVisible();
  await atAllSizes(page, 'form');

  await form.getByRole('button', { name: 'Create group' }).click();
  await expect(form.getByText('Give your group a name.')).toBeVisible();
  await assertClean(page, 'form-error');
  await form.getByRole('textbox', { name: 'Name' }).fill('DSA Club');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await expect(form.getByRole('group', { name: 'Icon: Code' })).toBeVisible();
  await expect(form.getByRole('group', { name: 'Colour: Blue' })).toBeVisible();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(new RegExp(`${PATH}$`));
  await expect(page.getByText('No streak yet.')).toBeVisible();
  await atAllSizes(page, 'page-new');

  const invite = page.getByRole('button', { name: 'Invite' });
  await invite.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Invite people' });
  await atAllSizes(page, 'invite');
  await dialog.getByRole('button', { name: 'Create invite link' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Invite link' })).toHaveValue(
    `http://127.0.0.1:3100${PATH}?invite=${inviteCode}`,
  );
  await dialog.getByRole('textbox', { name: 'Username' }).fill('@liwei');
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('Li Wei')).toBeVisible();
  await atAllSizes(page, 'invite-filled');
  await dialog.getByRole('button', { name: 'Withdraw' }).click();
  await assertClean(page, 'withdraw-confirm');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // The size checks above took the button away (below 1024 px the members are on the About tab),
  // so focus falls back to the list; opened and closed again at one size, it returns to the button.
  await expect(page.getByRole('heading', { name: 'Members' })).toBeFocused();
  await invite.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(invite).toBeFocused();

  world.group = makeGroup('owner', { name: 'DSA Club', icon: 'code', color: 'blue' });
  await page.reload();
  const sams = page.getByRole('button', { name: 'Actions for Sam Lee' });
  await sams.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await assertClean(page, 'member-menu');
  await snap(page, 'member-menu-1440');
  await page.keyboard.press('Escape');
  await expect(sams).toBeFocused();

  await page.getByRole('button', { name: 'Group menu' }).click();
  await page.getByRole('menuitem', { name: 'Leave group' }).click();
  await expect(page.getByRole('dialog', { name: 'Choose a new owner first.' })).toBeVisible();
  await assertClean(page, 'choose-owner');
  await page.getByRole('button', { name: 'Go to members' }).click();
  await expect(page.getByRole('heading', { name: 'Members' })).toBeFocused();

  await page.getByRole('button', { name: 'Actions for Maya Chen' }).click();
  await page.getByRole('menuitem', { name: 'Make owner' }).click();
  await atAllSizes(page, 'make-owner');
  await page.getByRole('dialog').getByRole('button', { name: 'Make owner' }).click();
  await expect(page.getByRole('button', { name: 'Invite' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Group menu' }).click();
  await page.getByRole('menuitem', { name: 'Leave group' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave group' }).click();
  await expect(page).toHaveURL(/\/groups$/);
  await expect(page.getByText('You left DSA Club.')).toBeVisible();
  // The page behind a dialog that was taken away must be usable again.
  await create.click();
  await expect(page.getByRole('dialog', { name: 'Create a group' })).toBeVisible();
});

test('a link works logged out: register, join, no code left', async ({ page }) => {
  await start(page, { exists: true, role: null, group: makeGroup('member') });
  await page.goto(`${PATH}?invite=${inviteCode}`);
  await page.getByRole('tab', { name: /Register/i }).click();
  await page.getByPlaceholder('Alex Rivera').fill('Alex Rivera');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Create Account/i }).click();
  await expect(page.getByRole('button', { name: 'Join group' })).toBeVisible();
  await atAllSizes(page, 'join');
  await page.getByRole('button', { name: 'Join group' }).click();
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${PATH}$`));
});

test('list, invitations and a filled group with long names and 12 members', async ({ page }) => {
  const invitations = [
    {
      group: { id: 'g2', name: LONG_NAME, icon: 'brain' as const, color: 'pink' as const, memberCount: 12 },
      invitedBy: maya,
      createdAt: '2026-12-20T10:00:00.000Z',
    },
  ];
  const { world, socket } = await start(page, {
    exists: true,
    group: bigGroup(),
    invitations,
    room,
    lastSession,
    weeks: 3,
  });
  world.held.add('list');
  await signIn(page, '/groups');
  await expect(page.getByText('Loading your groups.')).toBeAttached();
  await atAllSizes(page, 'list-loading');
  world.release();
  await expect(page.getByRole('link', { name: new RegExp(LONG_NAME) })).toBeVisible();
  await atAllSizes(page, 'list-filled');

  for (const part of ['group']) world.held.add(part);
  await page.getByRole('link', { name: new RegExp(LONG_NAME) }).click();
  await expect(page.getByText('Loading the group.')).toBeAttached();
  await atAllSizes(page, 'page-loading');
  world.release();
  await expect(page.getByText('3 weeks in a row')).toBeVisible();
  await expect(page.getByText('3 people online')).toBeVisible();
  await atAllSizes(page, 'page-filled');

  await page.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByText('This group is full (12 people).')).toBeVisible();
  await atAllSizes(page, 'invite-full');
  await page.keyboard.press('Escape');

  for (const part of ['room', 'last-session', 'streak']) world.broken.add(part);
  socket.emit('group:changed', { groupId: GROUP_ID }, 'live');
  await expect(page.getByText('Could not load the streak.')).toBeVisible();
  await expect(page.getByText('Could not load this.')).toHaveCount(2);
  await atAllSizes(page, 'page-failed');

  world.role = null;
  socket.emit('group:changed', { groupId: GROUP_ID }, 'live');
  await expect(page).toHaveURL(/\/groups$/);
  await expect(page.getByText(`You are no longer in ${LONG_NAME}.`)).toBeVisible();
});

test('a refused link and a room that opens through the preview', async ({ page }) => {
  const { world } = await start(page, { exists: false });
  await signIn(page, PATH);
  await expect(page.getByRole('button', { name: 'Join group' })).toBeVisible();
  await page.route(/\/api\/groups\/[^/]+\/preview/, (route) =>
    route.fulfill({
      status: 404,
      headers: {
        'access-control-allow-origin': 'http://127.0.0.1:3100',
        'access-control-allow-credentials': 'true',
      },
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, code: 'GROUP_NOT_FOUND', message: 'no' }),
    }),
  );
  await page.reload();
  await expect(page.getByText('This group does not exist, or you are not in it.')).toBeVisible();
  await atAllSizes(page, 'refused');

  world.exists = true;
  await page.reload();
  await page.getByRole('button', { name: 'Open the study room' }).click();
  await expect(page.getByText('You see the chat only after joining.')).toBeVisible();
});

test('the phone bar holds five entries and every logo has 3:1 on its tile', async ({ page }) => {
  await start(page, { exists: true });
  await signIn(page, '/groups');
  await page.setViewportSize(SIZES[2]);
  const bar = page.getByRole('navigation', { name: 'Mobile navigation' });
  await expect(bar.getByRole('button')).toHaveCount(5);
  for (const button of await bar.getByRole('button').all()) {
    const box = (await button.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await snap(page, 'phone-bar-375');

  await page.setViewportSize(SIZES[0]);
  await page.getByRole('button', { name: 'Create a group' }).click();
  const form = page.getByRole('dialog');
  for (const name of ['Lilac', 'Blue', 'Green', 'Amber', 'Red', 'Pink', 'Teal', 'Gray']) {
    await form.getByText(name, { exact: true }).click();
    const ratio = await form.locator('[data-logo]').first().evaluate((tile) => {
      // Chrome reports oklab(), so paint each colour and read the pixel.
      const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
      const luminance = (color: string) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => {
          const c = value / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(tile);
      const [a, b] = [luminance(style.color), luminance(style.backgroundColor)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    expect(ratio, `${name} icon on its tile`).toBeGreaterThanOrEqual(3);
    await snap(page, `logo-${name.toLowerCase()}`);
  }
});

test('at 375 by keyboard: menu, question, confirm, focus back', async ({ page }) => {
  await start(page, { exists: true, group: makeGroup('owner') });
  await signIn(page, PATH);
  await page.setViewportSize(SIZES[2]);

  const groupMenu = page.getByRole('button', { name: 'Group menu' });
  await groupMenu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await assertClean(page, 'group-menu@375');
  await page.keyboard.press('Escape');
  await expect(groupMenu).toBeFocused();

  // Below 1024 px the members are on the About tab.
  await page.getByRole('tab', { name: 'About' }).focus();
  await page.keyboard.press('Enter');
  const actions = page.getByRole('button', { name: 'Actions for Sam Lee' });
  await actions.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Make owner' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  // Radix moves the focus a tick after the key: Enter at once would take the item before.
  await expect(page.getByRole('menuitem', { name: 'Make moderator' })).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Make Sam Lee a moderator?' });
  const confirm = dialog.getByRole('button', { name: 'Make moderator' });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 3 && !(await confirm.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(actions).toBeFocused();
});

test('F5 keeps the code on the login and on the join page', async ({ page }) => {
  await start(page, { exists: true, role: null, group: makeGroup('member') });
  await page.goto(`${PATH}?invite=${inviteCode}`);
  await expect(page.getByPlaceholder('you@example.com')).toBeVisible();
  await page.reload();
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByRole('button', { name: 'Join group' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`invite=${inviteCode}$`));
  const sent = page.waitForRequest((req) => req.url().endsWith('/join') && req.method() === 'POST');
  await page.getByRole('button', { name: 'Join group' }).click();
  expect((await sent).postDataJSON()).toEqual({ inviteCode });
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();
});
