import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { avatarAppearanceSchema, type Room } from '@nexus/contracts';
import { fixtureLobby, fixturePreview, fixturePublicRoom, fixtureUser } from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';

const seatLook = {
  catalogVersion: 1 as const,
  revision: 0,
  appearance: avatarAppearanceSchema.parse({
    skin: 1, face: 'A', hair: 'Tousled', top: 'Sweater', topColor: 'rust',
    bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'],
  }),
};

const API = 'http://127.0.0.1:4999/api';
const CORS = { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' };
const SHOTS = '../artifacts/screenshots/088D1';
const SIZES = [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [375, 812],
  [320, 568],
] as const;

const ROOMS = ['Graph Sprint', 'Quiet Reading', 'Linear Algebra Club'].map(
  (title, i) =>
    ({
      ...fixturePublicRoom,
      id: `${i + 1}1111111-1111-4111-8111-111111111111`,
      slug: title.toLowerCase().replace(/ /g, '-'),
      title,
    }) as Room,
);

async function setup(page: Page) {
  await installMockApi(page);
  await installFakeSocketIo(page);
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  await page.route(`${API}/auth/refresh`, (route) => route.fulfill(json({ ok: true, accessToken: 'e2e-088d1', user: fixtureUser })));
  await page.route(`${API}/auth/me`, (route) => route.fulfill(json({ ok: true, user: fixtureUser })));
  await page.route(/\/api\/rooms(\?.*)?$/, (route) =>
    route.request().method() === 'GET' ? route.fulfill(json({ ...fixtureLobby, publicRooms: ROOMS })) : route.fallback(),
  );
  await page.route(/\/api\/rooms\/[^/]+\/preview/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/')[3];
    const room = ROOMS.find((r) => r.id === id) ?? ROOMS[0];
    return route.fulfill(json(fixturePreview({ roomId: id, preview: { title: room.title, slug: room.slug ?? '' } })));
  });
  await installMockHallApi(page, {
    hallRooms: ROOMS,
    tables: ROOMS.map((room, i) => ({
      roomId: room.id,
      anchorId: (['L1', 'L2', 'L3'] as const)[i],
      seats: i === 0 ? [{ seatId: 's01', displayName: 'Lan', look: seatLook }] : [],
    })),
  });
}

const hall = (page: Page) => page.getByLabel('Reading hall', { exact: true });
const stage = (page: Page) => page.getByRole('application', { name: /3D reading hall/ });

async function ready(page: Page) {
  await expect(stage(page)).toHaveAttribute('tabindex', '0', { timeout: 20_000 });
  await expect(page.getByText('Opening the reading hall…')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await waitForFiniteAnimations(page);
}

async function check(page: Page, label: string) {
  await waitForFiniteAnimations(page);
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(width[0], `${label}: horizontal scroll`).toBeLessThanOrEqual(width[1]);
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=radio]):not([type=checkbox])'))
      .filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (s.visibility === 'hidden' || s.opacity === '0' || !r.width || el.closest('[aria-hidden="true"], .sr-only, [inert]')) return false;
        // Behind a modal sheet nothing can be pressed.
        if (getComputedStyle(document.body).pointerEvents === 'none' && !el.closest('[role="dialog"]')) return false;
        return r.width < 43.5 || r.height < 43.5;
      })
      .map((el) => `${el.textContent || el.getAttribute('aria-label')} ${el.getBoundingClientRect().width}x${el.getBoundingClientRect().height}`),
  );
  expect(small, `${label}: targets under 44px`).toEqual([]);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  // 088C's tests require aria-expanded on this searchbox, which axe forbids there: a separate spec.
  const violations = axe.violations
    .map((v) => ({
      ...v,
      nodes: v.nodes.filter((n) => !(v.id === 'aria-allowed-attr' && /type="search"/.test(n.html) && n.html.includes('placeholder="Find a table'))),
    }))
    .filter((v) => v.nodes.length > 0);
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), `${label}: axe`).toEqual([]);
}

/** Draw calls per canvas, to see which scene is drawing. */
async function countDraws(page: Page) {
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
      const original = proto[name] as (...args: unknown[]) => void;
      (proto as unknown as Record<string, unknown>)[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        const canvas = this.canvas as HTMLCanvasElement;
        canvas.dataset.draws = String(Number(canvas.dataset.draws ?? 0) + 1);
        return original.apply(this, args);
      };
    }
  });
}

test.describe('Spec 088D1: Explore in 2D and 3D', () => {
  test('2D loads no scene; the hall keeps filters, walks to a table, previews with E and returns', async ({ page }) => {
    test.setTimeout(60_000);
    await setup(page);
    const heavy: string[] = [];
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (path.startsWith('/hall/') || /deps\/three|sceneRuntime|HallScene/.test(path)) heavy.push(path);
    });
    await page.goto('/explore?level=intermediate&state=open');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(heavy).toEqual([]);

    await page.getByRole('button', { name: '3D hall' }).click();
    await ready(page);
    expect(heavy.length).toBeGreaterThan(0);
    expect(new URL(page.url()).search).toBe('?level=intermediate&state=open&view=hall');
    await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toHaveCount(0);

    await expect(stage(page)).toBeFocused();
    await page.keyboard.down('w');
    await page.waitForTimeout(1500);
    await page.keyboard.up('w');
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Sit down' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'List view' }).click();
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    expect(new URL(page.url()).search).toBe('?level=intermediate&state=open');

    await page.getByRole('button', { name: '3D hall' }).click();
    await ready(page);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    await expect(hall(page)).toHaveCount(0);
  });

  for (const [width, height] of SIZES) {
    test(`2D, hall, Preview and Edit avatar at ${width}x${height}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await setup(page);
      await page.goto('/explore');
      await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${SHOTS}/explore-2d-${width}x${height}.png` });

      await page.getByRole('button', { name: '3D hall' }).click();
      await ready(page);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/hall-${width}x${height}.png` });
      await check(page, `hall ${width}`);

      await page.getByRole('searchbox', { name: 'Find a table or friend' }).click();
      await page.screenshot({ path: `${SHOTS}/search-${width}x${height}.png` });
      await page.getByRole('button', { name: /^Graph Sprint/ }).click();
      await expect(page.getByRole('dialog').getByRole('button', { name: 'Sit down' })).toBeVisible();
      await waitForFiniteAnimations(page);
      await page.screenshot({ path: `${SHOTS}/preview-${width}x${height}.png` });
      await check(page, `preview ${width}`);
      await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();

      await page.getByRole('button', { name: 'Your avatar' }).click();
      await page.getByRole('button', { name: 'Edit avatar' }).click();
      await expect(page.getByRole('heading', { name: 'Edit avatar' })).toBeVisible();
      await page.waitForTimeout(2000);
      await page.screenshot({ path: `${SHOTS}/editor-${width}x${height}.png` });
      await check(page, `editor ${width}`);
    });
  }

  test('Edit avatar: one scene draws; save, cancel and a conflict with a second tab', async ({ page }) => {
    test.setTimeout(90_000);
    await countDraws(page);
    await setup(page);
    await page.goto('/explore?view=hall');
    await ready(page);
    const hallCanvas = stage(page).locator('canvas');
    const openEditor = async () => {
      await page.getByRole('button', { name: 'Your avatar' }).click();
      await page.getByRole('button', { name: 'Edit avatar' }).click();
      await expect(page.getByRole('heading', { name: 'Edit avatar' })).toBeVisible();
    };
    const pick = async (hair: string) => {
      await page.getByRole('tab', { name: 'Hair' }).click();
      await page.getByRole('radio', { name: hair }).check();
    };

    await openEditor();
    await page.waitForTimeout(1500);
    const before = await hallCanvas.getAttribute('data-draws');
    await page.waitForTimeout(1000);
    expect(await hallCanvas.getAttribute('data-draws')).toBe(before);
    await pick('Curly');
    // A learner clicks the tile itself.
    const tile = page.locator('label').filter({ hasText: /^Afro$/ });
    await tile.scrollIntoViewIfNeeded();
    const box = (await tile.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('radio', { name: 'Afro' })).toBeChecked();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: 'Edit avatar' })).toHaveCount(0);
    await expect.poll(async () => hallCanvas.getAttribute('data-draws')).not.toBe(before);

    await openEditor();
    await pick('Bob');
    // The other tab saves first, so this tab's revision is stale.
    await page.evaluate(async (api) => {
      const look = { skin: 2, face: 'A', body: 'Regular', hair: 'Bun', hairColor: 'hair_black', top: 'Vest', topColor: 'sage', bottom: 'Wide', bottomColor: 'denim', acc: [], shoes: 'shoe_green', packColor: 'pack', hatColor: 'beanie' };
      await fetch(`${api}/users/hall-appearance`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ catalogVersion: 1, expectedRevision: 0, appearance: look }) });
    }, API);
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Could not save your avatar' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Bob' })).toBeChecked();
    await page.screenshot({ path: `${SHOTS}/editor-conflict-1440x900.png` });
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect(page.getByRole('heading', { name: 'Edit avatar' })).toHaveCount(0);
  });

  test('at 320x568 the avatar is large and no control covers it', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await setup(page);
    await page.goto('/explore?view=hall');
    await ready(page);
    await page.getByRole('button', { name: 'Your avatar' }).click();
    await page.getByRole('button', { name: 'Edit avatar' }).click();
    const preview = page.getByLabel(/Interactive 3D avatar preview/);
    await expect(preview).toBeVisible();
    await waitForFiniteAnimations(page);
    const canvas = (await preview.boundingBox())!;
    expect(canvas.height).toBeGreaterThanOrEqual(200);
    for (const name of ['Turn left', 'Reset view', 'Turn right', 'Standing', 'Sitting']) {
      const control = name === 'Standing' || name === 'Sitting' ? page.getByText(name, { exact: true }) : page.getByRole('button', { name });
      const box = (await control.boundingBox())!;
      const covers = box.x < canvas.x + canvas.width && box.x + box.width > canvas.x && box.y < canvas.y + canvas.height && box.y + box.height > canvas.y;
      expect(covers, `${name} covers the avatar`).toBe(false);
    }
  });

  for (const [width, height] of [[1440, 900], [375, 812]] as const) {
    test(`at 200% text no label leaves its button (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await setup(page);
      await page.goto('/explore?view=hall');
      await ready(page);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/hall-text200-${width}x${height}.png` });
      const { spilled, hidden } = await page.evaluate(() => {
        const spilled: string[] = [];
        const hidden: string[] = [];
        for (const button of Array.from(document.querySelectorAll<HTMLElement>('button'))) {
          const box = button.getBoundingClientRect();
          if (!box.width || getComputedStyle(button).visibility === 'hidden' || button.closest('[aria-hidden="true"]')) continue;
          if (getComputedStyle(button).overflow === 'hidden') continue;
          // Every visible label and icon; only text that is there for screen readers alone is left out.
          const parts: DOMRect[] = Array.from(button.querySelectorAll('svg')).map((icon) => icon.getBoundingClientRect());
          const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent!.trim();
            if (!text) continue;
            const holder = node.parentElement!;
            const box = holder.getBoundingClientRect();
            const srOnly = box.width <= 1 && box.height <= 1 && getComputedStyle(holder).position === 'absolute';
            if (srOnly) {
              hidden.push(text);
              continue;
            }
            const range = document.createRange();
            range.selectNodeContents(node);
            parts.push(range.getBoundingClientRect());
          }
          if (parts.some((part) => part.width > 0 && (part.right > box.right + 1 || part.left < box.left - 1 || part.bottom > box.bottom + 1))) {
            spilled.push(button.innerText);
          }
        }
        return { spilled, hidden };
      });
      for (const name of hidden) {
        await expect(page.getByRole('button', { name }).first(), `${name} keeps its name`).toBeVisible();
      }
      expect(spilled).toEqual([]);
    });
  }

  test('a failed scene and reduced motion: Friends, Preview and Explore by keyboard', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setup(page);
    await page.route('**/hall/hall.glb', (route) => route.abort());
    await page.goto('/explore?view=hall');
    await expect(page.getByText('Couldn’t load the reading hall.')).toBeVisible({ timeout: 20_000 });

    const friends = page.getByRole('button', { name: 'Friends' });
    await friends.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Friends' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(friends).toBeFocused();

    await page.getByRole('searchbox', { name: 'Find a table or friend' }).focus();
    const result = page.getByRole('button', { name: /^Quiet Reading/ });
    await result.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Sit down' })).toBeVisible();
    await page.keyboard.press('Escape');

    const list = page.getByRole('button', { name: 'List view' }).first();
    await list.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'View room Quiet Reading' })).toBeFocused();
  });

  test('without WebGL the learner stays in 2D and is told', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type.startsWith('webgl')) return null;
        return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    await setup(page);
    await page.goto('/explore?level=intermediate');
    await page.getByRole('button', { name: '3D hall' }).click();
    await expect(page.getByText('3D isn’t available on this device.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    expect(new URL(page.url()).search).toBe('?level=intermediate');
    await page.screenshot({ path: `${SHOTS}/no-webgl-1440x900.png` });
  });
});
