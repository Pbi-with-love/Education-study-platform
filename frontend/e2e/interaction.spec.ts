import { E2E_ORIGIN } from './helpers/origin';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fixtureJoinResponse } from '../tests/helpers/fixtures';
import { PREVIEW_MARKER, joinFromLobby, leaveRoomButton, roomViews } from './helpers/entry';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 812 };
const SHOTS_DIR = process.env.SHOTS_DIR
  ? path.resolve(process.cwd(), process.env.SHOTS_DIR)
  : null;

interface ElementStyleSnapshot {
  bg: [number, number, number];
  border: [number, number, number] | null;
  color: [number, number, number];
  opacity: number;
  cursor: string;
  pointerEvents: string;
  transform: string;
  translate: string;
  scale: string;
  rotate: string;
  boxShadow: string;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  tabRelativeRect: { left: number; top: number; right: number; bottom: number; width: number; height: number } | null;
  isMark: boolean;
  isTextField: boolean;
  isCheckbox: boolean;
  isCheckboxLabel: boolean;
  isDisabled: boolean;
  isPressTarget: boolean;
  hasCursorClass: boolean;
  label: string;
}

interface BoxSnapshot {
  left: number;
  top: number;
  width: number;
  height: number;
}

async function waitForTransition(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await waitForFiniteAnimations(page);
}

async function parkMouse(page: Page) {
  await page.mouse.move(1, 1);
  await waitForTransition(page);
}

async function loginToExplore(page: Page, viewport = DESKTOP) {
  await page.setViewportSize(viewport);
  await page.goto('/');
  await page.getByRole('button', { name: /^Login$/i }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
  await waitForTransition(page);
}

function rgbToLab([r8, g8, b8]: [number, number, number]): [number, number, number] {
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLin(r8);
  const g = toLin(g8);
  const b = toLin(b8);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function deltaE76(a: [number, number, number], b: [number, number, number]): number {
  const la = rgbToLab(a);
  const lb = rgbToLab(b);
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
}

function maxVisualDeltaE(a: ElementStyleSnapshot, b: ElementStyleSnapshot): number {
  const diffs = [deltaE76(a.bg, b.bg), deltaE76(a.color, b.color)];
  if (a.border && b.border) {
    diffs.push(deltaE76(a.border, b.border));
  }
  return Math.max(...diffs);
}

function movementChanged(a: ElementStyleSnapshot, b: ElementStyleSnapshot): boolean {
  return (
    a.transform !== b.transform ||
    a.translate !== b.translate ||
    a.scale !== b.scale ||
    a.rotate !== b.rotate
  );
}

function maxEdgeDelta(a: ElementStyleSnapshot['rect'], b: ElementStyleSnapshot['rect']): number {
  return Math.max(
    Math.abs(a.left - b.left),
    Math.abs(a.right - b.right),
    Math.abs(a.top - b.top),
    Math.abs(a.bottom - b.bottom),
  );
}

/**
 * Tag every visible control, disabled control, and text field within `scopeSelector`
 * (or the open dialog/menu if present) with a sequential `data-int-idx` attribute,
 * returning the count of discovered elements.
 */
async function tagInteractiveElements(page: Page, scopeSelector?: string): Promise<number> {
  return page.evaluate((scope) => {
    document.querySelectorAll('[data-int-idx]').forEach((el) => el.removeAttribute('data-int-idx'));

    let root: ParentNode = document;
    if (scope) {
      const found = document.querySelector(scope);
      if (found) root = found;
    } else {
      const openOverlay = document.querySelector('[role="dialog"], [role="menu"]');
      if (openOverlay) root = openOverlay;
    }

    const CONTROL_SELECTOR = [
      'button',
      'a[href]',
      'summary',
      'select',
      'input',
      'textarea',
      'label',
      '[role="button"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="option"]',
      '[role="switch"]',
      '[role="checkbox"]',
      '[role="radio"]',
    ].join(',');

    const candidates = Array.from(root.querySelectorAll<HTMLElement>(CONTROL_SELECTOR));
    const seen = new Set<HTMLElement>();
    let idx = 0;

    for (const el of candidates) {
      if (seen.has(el)) continue;
      if (el.tagName === 'LABEL') {
        const ctrl = (el as HTMLLabelElement).control;
        if (
          !ctrl ||
          !(ctrl instanceof HTMLInputElement) ||
          (ctrl.type !== 'checkbox' && ctrl.type !== 'radio') ||
          !el.contains(ctrl)
        ) {
          continue;
        }
      }
      if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'hidden') {
        continue;
      }

      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity) === 0 ||
        rect.width < 2 ||
        rect.height < 2
      ) {
        continue;
      }

      // Skip elements hidden via sr-only
      if (rect.width <= 1 && rect.height <= 1) continue;

      seen.add(el);
      el.setAttribute('data-int-idx', String(idx++));
    }

    return idx;
  }, scopeSelector);
}

async function readElementSnapshot(page: Page, idx: number): Promise<ElementStyleSnapshot> {
  return page.evaluate((index) => {
    const el = document.querySelector<HTMLElement>(`[data-int-idx="${index}"]`);
    if (!el) throw new Error(`Missing [data-int-idx="${index}"]`);

    // For reaction buttons whose visual pill is a single inner <span>, inspect the pill for colours
    // when the button itself has a transparent background and no border.
    const ownStyle = window.getComputedStyle(el);
    let colorEl: HTMLElement = el;
    if (
      el.tagName === 'BUTTON' &&
      ownStyle.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      parseFloat(ownStyle.borderTopWidth) === 0 &&
      el.children.length === 1 &&
      el.firstElementChild instanceof HTMLElement &&
      el.firstElementChild.tagName === 'SPAN'
    ) {
      const childStyle = window.getComputedStyle(el.firstElementChild);
      if (childStyle.backgroundColor !== 'rgba(0, 0, 0, 0)') {
        colorEl = el.firstElementChild;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

    const compositeBackground = (node: HTMLElement): [number, number, number] => {
      const chain: string[] = [];
      let cur: HTMLElement | null = node;
      while (cur) {
        chain.push(window.getComputedStyle(cur).backgroundColor);
        cur = cur.parentElement;
      }
      chain.reverse();
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#131211';
      ctx.fillRect(0, 0, 1, 1);
      for (const bg of chain) {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 1, 1);
      }
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    };

    const resolveOverBg = (
      cssColor: string,
      base: [number, number, number],
    ): [number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    };

    const cs = window.getComputedStyle(colorEl);
    const bg = compositeBackground(colorEl);
    const color = resolveOverBg(cs.color, bg);
    const hasBorder = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none';
    const border = hasBorder ? resolveOverBg(cs.borderTopColor, bg) : null;

    const r = el.getBoundingClientRect();
    const tag = el.tagName;
    const inputType = tag === 'INPUT' ? (el as HTMLInputElement).type.toLowerCase() : '';
    const isTextField =
      tag === 'TEXTAREA' ||
      (tag === 'INPUT' &&
        ['text', 'email', 'password', 'search', 'url', 'tel', 'number', ''].includes(inputType));
    const isCheckbox = tag === 'INPUT' && (inputType === 'checkbox' || inputType === 'radio');
    const isCheckboxLabel =
      tag === 'LABEL' &&
      (el as HTMLLabelElement).control instanceof HTMLInputElement &&
      ['checkbox', 'radio'].includes(((el as HTMLLabelElement).control as HTMLInputElement).type);

    const isDisabled =
      el.matches(':disabled') ||
      el.hasAttribute('data-disabled') ||
      el.getAttribute('aria-disabled') === 'true' ||
      (isCheckboxLabel &&
        Boolean(((el as HTMLLabelElement).control as HTMLInputElement)?.disabled));

    const role = el.getAttribute('role') || '';
    const isPressTarget =
      tag === 'BUTTON' || tag === 'A' || role === 'tab' || role === 'button';

    const tablist = role === 'tab' ? el.closest('[role="tablist"]') : null;
    const tlRect = tablist ? tablist.getBoundingClientRect() : null;
    const tabRelativeRect = tlRect
      ? {
          left: r.left - tlRect.left,
          top: r.top - tlRect.top,
          right: r.right - tlRect.left,
          bottom: r.bottom - tlRect.top,
          width: r.width,
          height: r.height,
        }
      : null;

    const label = `${tag.toLowerCase()}[${el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 32) || el.getAttribute('placeholder') || index}]`;

    return {
      bg,
      border,
      color,
      opacity: parseFloat(ownStyle.opacity),
      cursor: ownStyle.cursor,
      pointerEvents: ownStyle.pointerEvents,
      transform: ownStyle.transform,
      translate: ownStyle.translate,
      scale: ownStyle.scale,
      rotate: ownStyle.rotate,
      boxShadow: ownStyle.boxShadow,
      rect: {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      },
      tabRelativeRect,
      isMark: el.getAttribute('data-gradient') === 'mark',
      isTextField,
      isCheckbox,
      isCheckboxLabel,
      isDisabled,
      isPressTarget,
      hasCursorClass:
        el.classList.contains('cursor-pointer') || el.classList.contains('cursor-default'),
      label,
    };
  }, idx);
}

async function readLayoutNeighbors(
  page: Page,
  idx: number,
): Promise<{ parent: BoxSnapshot | null; siblings: BoxSnapshot[] }> {
  return page.evaluate((index) => {
    const el = document.querySelector<HTMLElement>(`[data-int-idx="${index}"]`);
    if (!el || !el.parentElement) return { parent: null, siblings: [] };
    const toBox = (node: Element): BoxSnapshot => {
      const r = node.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    };
    const siblings = Array.from(el.parentElement.children)
      .filter((child) => child !== el && child instanceof HTMLElement)
      .map(toBox);
    return { parent: toBox(el.parentElement), siblings };
  }, idx);
}

function assertBoxesUnchanged(
  before: { parent: BoxSnapshot | null; siblings: BoxSnapshot[] },
  after: { parent: BoxSnapshot | null; siblings: BoxSnapshot[] },
  context: string,
) {
  if (before.parent && after.parent) {
    expect(Math.abs(before.parent.left - after.parent.left), `${context} parent.left`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(before.parent.top - after.parent.top), `${context} parent.top`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(before.parent.width - after.parent.width), `${context} parent.width`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(before.parent.height - after.parent.height), `${context} parent.height`).toBeLessThanOrEqual(0.5);
  }
  expect(after.siblings.length, `${context} sibling count`).toBe(before.siblings.length);
  for (let i = 0; i < before.siblings.length; i++) {
    const b = before.siblings[i];
    const a = after.siblings[i];
    expect(Math.abs(b.left - a.left), `${context} sibling[${i}].left`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.top - a.top), `${context} sibling[${i}].top`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.width - a.width), `${context} sibling[${i}].width`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.height - a.height), `${context} sibling[${i}].height`).toBeLessThanOrEqual(0.5);
  }
}

async function auditScreen(page: Page, screenName: string, scopeSelector?: string) {
  // A menu opened by an earlier press may still be animating out: its items are not this screen's.
  await expect(page.locator('[role="menu"][data-state="closed"]')).toHaveCount(0);
  const count = await tagInteractiveElements(page, scopeSelector);
  expect(count, `${screenName} must yield at least one control`).toBeGreaterThan(0);

  for (let i = 0; i < count; i++) {
    const loc = page.locator(`[data-int-idx="${i}"]`);
    if (!(await loc.isVisible())) continue;
    await loc.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    await parkMouse(page);

    const rest = await readElementSnapshot(page, i);
    const ctx = `${screenName} -> ${rest.label}`;

    // 1. Cursor + no leftover cursor-pointer / cursor-default utility classes on controls
    if (rest.isDisabled) {
      expect(rest.cursor, `${ctx} disabled cursor`).toBe('not-allowed');
      expect(rest.pointerEvents, `${ctx} disabled pointer-events must not be none`).not.toBe('none');
      continue;
    }

    if (rest.isTextField) {
      expect(rest.cursor, `${ctx} text field cursor`).toBe('text');
    } else {
      expect(rest.cursor, `${ctx} control cursor`).toBe('pointer');
      expect(rest.hasCursorClass, `${ctx} must not carry cursor-pointer/cursor-default`).toBe(false);
    }

    // Checkbox reacts through its wrapping label
    if (rest.isCheckbox) continue;

    const beforeBoxes = await readLayoutNeighbors(page, i);
    const cx = rest.rect.left + rest.rect.width / 2;
    const cy = rest.rect.top + rest.rect.height / 2;

    // 2. Hover
    await page.mouse.move(cx, cy);
    await waitForTransition(page);
    const hovered = await readElementSnapshot(page, i);
    const afterHoverBoxes = await readLayoutNeighbors(page, i);
    assertBoxesUnchanged(beforeBoxes, afterHoverBoxes, `${ctx} (hover)`);

    if (rest.isMark) {
      expect(hovered.opacity, `${ctx} mark hover opacity`).toBeLessThanOrEqual(0.85);
    } else if (rest.isTextField) {
      expect(rest.border && hovered.border, `${ctx} text field border`).toBeTruthy();
      const borderDelta = deltaE76(rest.border!, hovered.border!);
      expect(borderDelta, `${ctx} text field border hover Delta E`).toBeGreaterThanOrEqual(10);
    } else {
      const dE = maxVisualDeltaE(rest, hovered);
      expect(dE, `${ctx} hover Delta E (${dE.toFixed(2)})`).toBeGreaterThanOrEqual(10);
    }

    // 3. Press (every button, tab and nav item)
    if (rest.isPressTarget) {
      await page.mouse.down();
      await waitForTransition(page);
      const pressed = await readElementSnapshot(page, i);
      // Move mouse off BEFORE mouse.up() so nothing is clicked
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await waitForTransition(page);

      if (rest.isMark) {
        expect(pressed.opacity, `${ctx} mark press opacity < hover`).toBeLessThan(hovered.opacity);
      } else {
        const pressVsHover = maxVisualDeltaE(hovered, pressed);
        expect(
          pressVsHover,
          `${ctx} press colour must differ from hover (dE=${pressVsHover.toFixed(2)})`,
        ).toBeGreaterThan(0.5);
      }

      expect(movementChanged(rest, pressed), `${ctx} press must include movement`).toBe(true);
      const edgeDelta =
        rest.tabRelativeRect && pressed.tabRelativeRect
          ? maxEdgeDelta(rest.tabRelativeRect, pressed.tabRelativeRect)
          : maxEdgeDelta(rest.rect, pressed.rect);
      expect(edgeDelta, `${ctx} press edge movement (${edgeDelta.toFixed(2)}px)`).toBeLessThanOrEqual(2.1);

      // A menu trigger opens on pointer down, and its menu would lie over the next controls.
      const openMenu = page.locator('[role="menu"][data-state="open"]');
      if (!scopeSelector && (await openMenu.count()) > 0) {
        await page.keyboard.press('Escape');
        await expect(openMenu).toHaveCount(0);
      }
    } else {
      await parkMouse(page);
    }
  }
}

async function runPublicAuthSweep(page: Page, viewport: { width: number; height: number }, tag: string) {
  await page.setViewportSize(viewport);

  // Landing
  await page.goto('/');
  await expect(page.getByText(/THE NEXUS OF/i)).toBeVisible();
  await auditScreen(page, `landing@${tag}`);

  // Login
  await page.goto('/login');
  await expect(page.getByText('Welcome back')).toBeVisible();
  await auditScreen(page, `login@${tag}`);

  // Register
  await page.goto('/register');
  await expect(page.getByText('Create your account')).toBeVisible();
  await auditScreen(page, `register@${tag}`);

  // 404
  await page.goto('/this-route-does-not-exist-031d');
  await expect(page.getByText('Page not found')).toBeVisible();
  await auditScreen(page, `404@${tag}`);
}

async function runAppNavigationSweep(page: Page, viewport: { width: number; height: number }, tag: string) {
  // Login -> Explore (also exercise Clear search button on desktop where search input is visible)
  await loginToExplore(page, viewport);
  if (viewport.width >= 640) {
    await page.locator('#topbar-search').fill('DSA');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Clear search' })).toBeVisible();
  }
  await auditScreen(page, `explore@${tag}`);
  if (viewport.width >= 640) {
    await page.locator('#topbar-search').fill('');
  }

  // Dashboard
  await page.getByRole('button', { name: /Dashboard/i }).first().click();
  await expect(page.getByText('Weekly Wrap')).toBeVisible();
  await auditScreen(page, `dashboard@${tag}`);

  // Profile
  await page.getByRole('button', { name: /Profile/i }).first().click();
  await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();
  await auditScreen(page, `profile@${tag}`);

  // Edit profile dialog
  await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await auditScreen(page, `edit-dialog@${tag}`, '[role="dialog"]');
  await page.getByRole('button', { name: /^Cancel$/i }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function runStudyRoomSweep(page: Page, viewport: { width: number; height: number }, tag: string) {
  await loginToExplore(page, viewport);

  // Lobby
  await page.getByRole('button', { name: /Study Room/i }).first().click();
  await expect(page.getByText('Create a new room')).toBeVisible();
  await auditScreen(page, `lobby@${tag}`);

  // Join view (/rooms/room-1)
  await page.goto('/rooms/room-1');
  await expect(page.getByText(PREVIEW_MARKER)).toBeVisible();
  await auditScreen(page, `join@${tag}`);

  // Active room as host
  await page.getByRole('button', { name: 'Join room', exact: true }).click();
  await expect(leaveRoomButton(page)).toBeVisible();
  await waitForTransition(page);

  if (viewport.width < 1024) {
    // Audit each pane at 375: Video (default), People, Chat
    await auditScreen(page, `room-video@${tag}`);
    await page.getByRole('button', { name: /^People$/i }).click();
    await expect(page.getByText('Participants', { exact: true })).toBeVisible();
    await auditScreen(page, `room-people@${tag}`);
    await roomViews(page).getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(page.locator('#room-chat-input')).toBeVisible();
    await auditScreen(page, `room-chat@${tag}`);
  } else {
    await auditScreen(page, `room-host@${tag}`);
  }

  // The timer lives on the Video tab; a menu closed by the last sweep may still be leaving.
  if (viewport.width < 1024) await roomViews(page).getByRole('button', { name: 'Video', exact: true }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);

  // Pomodoro menu
  await page.getByTitle('Start Pomodoro').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await auditScreen(page, `pomodoro-menu@${tag}`, '[role="menu"]');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
}

test.describe('Interaction feedback: cursor, hover, press, states (Spec 031d)', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('1-3a. Cursor, hover (>=10 Delta E, no layout shift), and press at 1440 (public & auth)', async ({ page }) => {
    test.setTimeout(120_000);
    await runPublicAuthSweep(page, DESKTOP, '1440');
  });

  test('1-3b. Cursor, hover (>=10 Delta E, no layout shift), and press at 1440 (explore, dashboard, profile)', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await runAppNavigationSweep(page, DESKTOP, '1440');
  });

  test('1-3c. Cursor, hover (>=10 Delta E, no layout shift), and press at 1440 (study room)', async ({ page }) => {
    test.setTimeout(120_000);
    await runStudyRoomSweep(page, DESKTOP, '1440');
  });

  test('1-3a. Cursor, hover (>=10 Delta E, no layout shift), and press at 375 (public & auth)', async ({ page }) => {
    test.setTimeout(120_000);
    await runPublicAuthSweep(page, MOBILE, '375');
  });

  test('1-3b. Cursor, hover (>=10 Delta E, no layout shift), and press at 375 (explore, dashboard, profile)', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await runAppNavigationSweep(page, MOBILE, '375');
  });

  test('1-3c. Cursor, hover (>=10 Delta E, no layout shift), and press at 375 (study room)', async ({ page }) => {
    test.setTimeout(120_000);
    await runStudyRoomSweep(page, MOBILE, '375');
  });

  test('4. Non-clickable cards, Explore rows, lobby rows, and people rows do not react on hover', async ({
    page,
  }) => {
    const assertStaticOnHover = async (target: Locator, name: string) => {
      await target.scrollIntoViewIfNeeded();
      await parkMouse(page);
      const readStyles = () =>
        target.evaluate((el) => {
          const s = window.getComputedStyle(el);
          return {
            bg: s.backgroundColor,
            border: s.borderColor,
            color: s.color,
            opacity: s.opacity,
            transform: s.transform,
            translate: s.translate,
            scale: s.scale,
            rotate: s.rotate,
            boxShadow: s.boxShadow,
            cursor: s.cursor,
          };
        });
      const before = await readStyles();
      const box = await target.boundingBox();
      expect(box, `${name} must have a bounding box`).toBeTruthy();
      // Hover near the text (left-middle of the row/card, away from right-aligned buttons)
      await page.mouse.move(box!.x + Math.min(48, box!.width / 3), box!.y + box!.height / 2);
      await waitForTransition(page);
      const after = await readStyles();
      expect(after, `${name} must not change on hover`).toEqual(before);
    };

    await loginToExplore(page, DESKTOP);
    // Card on Explore (Trending Topics first card)
    const topicCard = page.locator('[data-slot="card"]').first();
    await assertStaticOnHover(topicCard, 'Explore Card');

    // Explore room row
    const exploreRow = page
      .locator('h4', { hasText: 'DSA - Graph Sprint' })
      .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
    await assertStaticOnHover(exploreRow, 'Explore room row');

    // Lobby row
    await page.getByRole('button', { name: /Study Room/i }).first().click();
    await expect(page.getByText('Open study rooms')).toBeVisible();
    const lobbyRow = page
      .locator('p', { hasText: 'DSA - Graph Sprint' })
      .first()
      .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
    await assertStaticOnHover(lobbyRow, 'Lobby row');

    // People row in active room
    await joinFromLobby(page);
    await expect(page.getByText('Participants', { exact: true })).toBeVisible();
    const peopleRow = page.locator('aside').first().locator('div.py-4').first();
    await assertStaticOnHover(peopleRow, 'People row');
  });

  test('5. Reduced motion: hover and press change colour with zero movement', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginToExplore(page, DESKTOP);

    const btn = page.getByRole('button', { name: /^View room/ }).first();
    await btn.scrollIntoViewIfNeeded();
    await btn.evaluate((el) => el.setAttribute('data-int-idx', '0'));
    await parkMouse(page);

    const rest = await readElementSnapshot(page, 0);
    const cx = rest.rect.left + rest.rect.width / 2;
    const cy = rest.rect.top + rest.rect.height / 2;

    await page.mouse.move(cx, cy);
    await waitForTransition(page);
    const hovered = await readElementSnapshot(page, 0);
    expect(maxVisualDeltaE(rest, hovered), 'Reduced motion hover colour change').toBeGreaterThanOrEqual(10);
    expect(movementChanged(rest, hovered), 'Reduced motion hover must not move').toBe(false);

    await page.mouse.down();
    await waitForTransition(page);
    const pressed = await readElementSnapshot(page, 0);
    await page.mouse.move(1, 1);
    await page.mouse.up();

    expect(maxVisualDeltaE(hovered, pressed), 'Reduced motion press colour change').toBeGreaterThan(0.5);
    expect(movementChanged(rest, pressed), 'Reduced motion press must not move').toBe(false);
  });

  test('6. Touch: tapping nav item, tab, and toggle leaves no sticky hover style', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: MOBILE,
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await installMockApi(page);
    await installFakeSocketIo(page);

    // Tab on /login
    await page.goto('/login');
    await expect(page.getByText('Welcome back')).toBeVisible();
    const registerTab = page.getByRole('tab', { name: 'Register' });
    await registerTab.tap();
    await expect(page.getByText('Create your account')).toBeVisible();
    await waitForTransition(page);

    // Confirm inactive Login tab has no stuck hover/active movement
    const loginTab = page.getByRole('tab', { name: 'Login' });
    const loginTabTransform = await loginTab.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return { transform: s.transform, translate: s.translate, scale: s.scale, rotate: s.rotate };
    });
    expect(loginTabTransform).toEqual({
      transform: 'none',
      translate: 'none',
      scale: 'none',
      rotate: 'none',
    });

    // Sign in and tap mobile nav item
    await loginTab.tap();
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).tap();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
    const studyNavBtn = mobileNav.getByRole('button', { name: 'Study Room' });
    await studyNavBtn.tap();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await waitForTransition(page);

    const studyNavMatchesHover = await studyNavBtn.evaluate((el) =>
      window.matchMedia('(hover: hover)').matches || el.matches(':active'),
    );
    expect(studyNavMatchesHover, 'Touch device must not match (hover: hover) or stay :active').toBe(false);

    // Active room toggle
    await page.getByRole('button', { name: 'Join room', exact: true }).tap();
    await expect(page.getByText(PREVIEW_MARKER)).toBeVisible();
    await page.getByRole('button', { name: 'Join room', exact: true }).tap();
    await expect(leaveRoomButton(page)).toBeVisible();
    const peopleBtn = page.getByRole('button', { name: /^People$/i });
    await peopleBtn.tap();
    await expect(page.getByText('Participants', { exact: true })).toBeVisible();
    const availableBtn = page.getByRole('button', { name: /^Available$/i });
    await availableBtn.tap();
    await waitForTransition(page);
    const toggleTransform = await availableBtn.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return { transform: s.transform, translate: s.translate, scale: s.scale, rotate: s.rotate };
    });
    expect(toggleTransform).toEqual({
      transform: 'none',
      translate: 'none',
      scale: 'none',
      rotate: 'none',
    });

    await context.close();
  });

  test('7. Disabled controls show not-allowed, ignore hover, and block real clicks', async ({
    page,
  }) => {
    // Busy "Join room" button
    let joinRequestCount = 0;
    let releaseJoin!: () => void;
    const joinGate = new Promise<void>((resolve) => {
      releaseJoin = resolve;
    });

    await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', async (route) => {
      joinRequestCount++;
      await joinGate;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': E2E_ORIGIN,
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify(fixtureJoinResponse),
      });
    });

    await loginToExplore(page, DESKTOP);
    await page.getByRole('button', { name: /Study Room/i }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();

    const joinBtn = page.getByRole('button', { name: 'Join room', exact: true });
    await joinBtn.click();
    await expect(page.getByText(PREVIEW_MARKER)).toBeVisible();
    await joinBtn.click();
    const joiningBtn = page.getByRole('button', { name: 'Joining...', exact: true });
    await expect(joiningBtn).toBeDisabled();

    await joiningBtn.evaluate((el) => el.setAttribute('data-int-idx', '0'));
    await parkMouse(page);
    const busyRest = await readElementSnapshot(page, 0);
    expect(busyRest.cursor, 'Busy Join room cursor').toBe('not-allowed');
    expect(busyRest.pointerEvents, 'Busy Join room pointer-events').not.toBe('none');

    const jcx = busyRest.rect.left + busyRest.rect.width / 2;
    const jcy = busyRest.rect.top + busyRest.rect.height / 2;
    await page.mouse.move(jcx, jcy);
    await waitForTransition(page);
    const busyHover = await readElementSnapshot(page, 0);
    expect(maxVisualDeltaE(busyRest, busyHover), 'Busy button must not change on hover').toBeLessThan(0.5);
    expect(movementChanged(busyRest, busyHover)).toBe(false);

    // Real mouse click at centre sends no extra request
    await page.mouse.click(jcx, jcy);
    expect(joinRequestCount, 'Disabled busy button must not trigger another join request').toBe(1);

    // Release join and confirm room opens
    releaseJoin();
    await expect(leaveRoomButton(page)).toBeVisible();
  });

  test('8. axe color-contrast on hovered & pressed controls, and focus ring on hovered button', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const checkContrastHoverAndPress = async (loc: Locator, name: string) => {
      await loc.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
      await loc.evaluate((el) => el.setAttribute('data-axe-target', '1'));
      const box = await loc.boundingBox();
      expect(box, `${name} box`).toBeTruthy();
      const cx = box!.x + box!.width / 2;
      const cy = box!.y + box!.height / 2;

      // Hovered
      await page.mouse.move(cx, cy);
      await waitForTransition(page);
      const hoverAxe = await new AxeBuilder({ page })
        .include('[data-axe-target="1"]')
        .withRules(['color-contrast'])
        .analyze();
      expect(hoverAxe.violations, `${name} hover contrast`).toEqual([]);

      // Pressed
      await page.mouse.down();
      await waitForTransition(page);
      const pressAxe = await new AxeBuilder({ page })
        .include('[data-axe-target="1"]')
        .withRules(['color-contrast'])
        .analyze();
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await waitForTransition(page);
      await loc.evaluate((el) => el.removeAttribute('data-axe-target'));
      expect(pressAxe.violations, `${name} press contrast`).toEqual([]);
    };

    // Login: default button, ghost button, tab
    await page.setViewportSize(DESKTOP);
    await page.goto('/login');
    await expect(page.getByText('Welcome back')).toBeVisible();
    await checkContrastHoverAndPress(page.getByRole('button', { name: /Sign in/i }), 'Button default');
    await checkContrastHoverAndPress(page.getByRole('button', { name: /Back/i }), 'Button ghost');
    await checkContrastHoverAndPress(page.getByRole('tab', { name: 'Register' }), 'Tab inactive');

    // Focus ring visible on a hovered button
    await page.keyboard.press('Tab');
    const focusedBtn = page.getByRole('button', { name: /Back/i });
    await focusedBtn.focus();
    // Trigger keyboard modality so :focus-visible applies
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const focusBox = await focusedBtn.boundingBox();
    await page.mouse.move(focusBox!.x + focusBox!.width / 2, focusBox!.y + focusBox!.height / 2);
    await waitForTransition(page);
    const focusOutline = await focusedBtn.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return { style: s.outlineStyle, width: s.outlineWidth };
    });
    expect(focusOutline.style, 'Focus ring style on hovered button').not.toBe('none');
    expect(parseFloat(focusOutline.width), 'Focus ring width on hovered button').toBeGreaterThan(0);

    // Explore: soft button, secondary button, sidebar nav item
    await loginToExplore(page, DESKTOP);
    await checkContrastHoverAndPress(page.getByRole('button', { name: /^View room/ }).first(), 'Button soft');
    await checkContrastHoverAndPress(
      page.getByRole('button', { name: /Find rooms for/i }).first(),
      'Button secondary',
    );
    await checkContrastHoverAndPress(
      page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Dashboard' }),
      'Sidebar nav item',
    );

    // Active room: destructive button, room toggle, menu item (already logged in on Explore)
    await page.getByRole('button', { name: /Study Room/i }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await joinFromLobby(page);
    await expect(leaveRoomButton(page)).toBeVisible();
    await waitForTransition(page);
    await checkContrastHoverAndPress(leaveRoomButton(page), 'Button destructive');
    await checkContrastHoverAndPress(page.getByRole('button', { name: /^Available$/i }), 'Room toggle');

    await page.getByTitle('Start Pomodoro').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await checkContrastHoverAndPress(page.getByRole('menuitem', { name: /Focus/i }), 'Menu item');
  });

  test('Screenshots: capture 24 cropped control states (rest/hover/press)', async ({ page }) => {
    test.skip(!SHOTS_DIR, 'Set SHOTS_DIR to capture interaction screenshots');
    fs.mkdirSync(SHOTS_DIR!, { recursive: true });

    const captureControl = async (
      name: string,
      clipTarget: Locator,
      interactTarget: Locator = clipTarget,
    ) => {
      await clipTarget.scrollIntoViewIfNeeded();
      await parkMouse(page);

      const clipBox = await clipTarget.boundingBox();
      const hitBox = await interactTarget.boundingBox();
      expect(clipBox && hitBox, `${name} bounding boxes`).toBeTruthy();

      const vp = page.viewportSize()!;
      const x = Math.max(0, Math.floor(clipBox!.x - 16));
      const y = Math.max(0, Math.floor(clipBox!.y - 16));
      const width = Math.min(vp.width - x, Math.ceil(clipBox!.width + 32));
      const height = Math.min(vp.height - y, Math.ceil(clipBox!.height + 32));
      const clip = { x, y, width, height };

      await page.screenshot({ path: path.join(SHOTS_DIR!, `${name}-rest.png`), clip });

      const cx = hitBox!.x + hitBox!.width / 2;
      const cy = hitBox!.y + hitBox!.height / 2;
      await page.mouse.move(cx, cy);
      await waitForTransition(page);
      await page.screenshot({ path: path.join(SHOTS_DIR!, `${name}-hover.png`), clip });

      await page.mouse.down();
      await waitForTransition(page);
      await page.screenshot({ path: path.join(SHOTS_DIR!, `${name}-press.png`), clip });

      await page.mouse.move(1, 1);
      await page.mouse.up();
      await waitForTransition(page);
    };

    // /login -> button-default, button-ghost, tab
    await page.setViewportSize(DESKTOP);
    await page.goto('/login');
    await expect(page.getByText('Welcome back')).toBeVisible();
    await captureControl('button-default', page.getByRole('button', { name: /Sign in/i }));
    await captureControl('button-ghost', page.getByRole('button', { name: /Back/i }));
    await captureControl('tab', page.getByRole('tab', { name: 'Register' }));

    // /explore -> button-soft, sidebar-item, room-row
    await loginToExplore(page, DESKTOP);
    await captureControl('button-soft', page.getByRole('button', { name: /^View room/ }).first());
    await captureControl(
      'sidebar-item',
      page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Dashboard' }),
    );
    const exploreRow = page
      .locator('h4', { hasText: 'DSA - Graph Sprint' })
      .locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
    await captureControl('room-row', exploreRow, exploreRow.getByRole('button', { name: /^View room/ }));

    // /rooms -> button-secondary
    await page.getByRole('button', { name: /Study Room/i }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await captureControl('button-secondary', page.getByRole('button', { name: 'Refresh' }));

    // active room -> button-destructive
    await joinFromLobby(page);
    await expect(leaveRoomButton(page)).toBeVisible();
    await waitForTransition(page);
    await captureControl('button-destructive', leaveRoomButton(page));
  });
});
