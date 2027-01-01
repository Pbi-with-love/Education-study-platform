// Browser check of real rectangles. Start the dev server, then: node tests/fixtures/088D1A/measure.mjs
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const URL = 'http://127.0.0.1:3191/tests/fixtures/088D1A/';
const SHOTS = '../artifacts/screenshots/088D1A';
const SIZES = [[1440, 900], [1024, 768], [768, 1024], [375, 812], [320, 568]];

// Reads the DOM rectangles, and the heads from HallStage's last frame (through React's fiber).
function read() {
  const region = document.querySelector('[aria-label="Reading hall"]');
  let fiber = region[Object.keys(region).find((k) => k.startsWith('__reactFiber'))];
  let frame = null;
  for (; fiber && !frame; fiber = fiber.return) {
    for (let hook = fiber.memoizedState; hook && !frame; hook = hook.next) {
      if (hook.memoizedState?.current?.anchors) frame = hook.memoizedState.current;
    }
  }
  const origin = region.getBoundingClientRect();
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return { name: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30), left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top, w: r.width, h: r.height };
  };
  const shown = (el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 1 && r.height > 1;
  };
  const tag = document.querySelector('[data-hall-tag]');
  const controls = [...document.querySelectorAll('button, input, a[href], [aria-label^="Movement joystick"]')].filter(shown);
  const bars = controls.filter((el) => el.closest('[data-hall-top-hud], [data-hall-bottom-hud]')).map(rect);
  return {
    frame,
    view: { w: window.innerWidth, h: window.innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    tag: tag && shown(tag) ? { ...rect(tag), compact: tag.dataset.compact === 'true' } : null,
    chips: [...document.querySelectorAll('button[aria-hidden="true"][tabindex="-1"]')].filter(shown).map(rect),
    controls: controls.map(rect),
    bars,
  };
}

const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function check(label, m, { sheet = false, large = false } = {}) {
  const fail = [];
  if (m.scrollWidth > m.view.w) fail.push('sideways scroll');
  assert.ok(m.controls.length > 3, `${label}: no controls found`);
  const side = m.view.w >= 1024 ? 24 : 12;
  for (const c of m.controls) {
    if (c.left < -0.5 || c.top < -0.5 || c.right > m.view.w + 0.5 || c.bottom > m.view.h + 0.5) fail.push(`outside viewport: ${c.name} ${JSON.stringify(c)}`);
    if (c.w < 43.5 || c.h < 43.5) if (!/Use list instead/.test(c.name)) fail.push(`under 44px: ${c.name} ${c.w}x${c.h}`);
  }
  if (!sheet) {
    for (const c of m.bars.filter((b) => /^(View|Preview)$|joystick/.test(b.name))) {
      if (c.left < side - 12.5 || c.right > m.view.w - 11.5) fail.push(`side margin: ${c.name} ${c.left}-${c.right}`);
    }
    assert.ok(m.frame?.self, `${label}: own avatar not measured`);
    const heads = m.frame.anchors.L1.heads;
    assert.ok(heads, `${label}: seated heads not measured`);
    // With 200% text the label may have no room at all; then it is hidden, and Preview is in the bottom bar.
    if (!m.tag && !large) fail.push('tag not shown');
    if (!m.tag && large) console.log(label, 'tag hidden: no free spot');
    if (m.tag) {
      if (hits(m.tag, m.frame.self)) fail.push('tag over own avatar');
      if (hits(m.tag, heads)) fail.push('tag over seated heads');
      for (const b of m.bars) if (hits(m.tag, b)) fail.push(`tag over bar: ${b.name}`);
      if (m.tag.left < side - 0.5 || m.tag.right > m.view.w - side + 0.5 || m.tag.top < 0 || m.tag.bottom > m.view.h) fail.push('tag outside screen');
    }
    for (const c of m.chips) if (hits(c, m.frame.self) || (m.tag && hits(c, m.tag))) fail.push(`chip overlap: ${c.name}`);
    for (const [i, a] of m.bars.entries()) for (const b of m.bars.slice(i + 1)) if (hits(a, b) && !/Use list instead/.test(a.name + b.name)) fail.push(`bar controls overlap: ${a.name} / ${b.name}`);
  }
  const round = (b) => b && Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v) : v]));
  console.log(label, JSON.stringify({ tag: round(m.tag), self: round(m.frame?.self), heads: round(m.frame?.anchors.L1.heads), chips: m.chips.length }), fail.length ? `FAIL\n  ${fail.join('\n  ')}` : 'ok');
  return fail.length;
}

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failures = 0;
try {
  for (const [width, height] of SIZES) {
    const phone = width < 1024;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const open = async () => {
      await page.goto(URL);
      await page.getByText('Opening the reading hall…').waitFor({ state: 'detached', timeout: 60000 });
      await page.waitForTimeout(1500);
    };
    await open();
    failures += check(`${width}x${height}`, await page.evaluate(read));
    await page.screenshot({ path: `${SHOTS}/hall-${width}x${height}.png` });

    if (width === 1440) {
      await page.locator('[data-hall-tag]').getByRole('button', { name: 'Preview' }).click();
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${SHOTS}/preview-1440x900.png` });
      await page.keyboard.press('Escape');
    }
    if (width === 375) {
      await page.getByRole('button', { name: 'View', exact: true }).click();
      await page.waitForTimeout(800);
      const sheet = await page.getByRole('dialog').boundingBox();
      const actions = ['Close', 'Turn left', 'Turn right', 'Reset the view', 'Reduce motion'];
      for (const name of actions) {
        const role = name === 'Reduce motion' ? 'switch' : 'button';
        const box = await page.getByRole('dialog').getByRole(role, { name }).boundingBox();
        const inside = box.y >= 0 && box.y + box.height <= height && box.x >= 0 && box.x + box.width <= width;
        if (!inside) failures += 1;
        console.log(`view sheet ${name}`, inside ? 'ok' : 'FAIL');
      }
      console.log('view sheet', JSON.stringify(sheet));
      await page.screenshot({ path: `${SHOTS}/view-sheet-375x812.png` });
    }
    if (width < 1024) {
      // 200% text.
      await page.addInitScript(() => {
        new MutationObserver((_, o) => {
          if (!document.documentElement) return;
          document.documentElement.style.fontSize = '200%';
          o.disconnect();
        }).observe(document, { childList: true, subtree: true });
      });
      await open();
      failures += check(`${width}x${height} 200% text`, await page.evaluate(read), { large: true });
      await page.screenshot({ path: `${SHOTS}/hall-${width}x${height}-text200.png` });
    }
    if (errors.length) {
      failures += 1;
      console.log('page errors', errors);
    }
    if (width === 375 || width === 320) {
      // Empty hall: the quiet card is on the screen at 375, and inside the Nexus menu on the short 320 screen.
      const empty = await browser.newPage({ viewport: { width, height }, hasTouch: true });
      await empty.goto(`${URL}?scenario=empty`);
      await empty.getByText('Opening the reading hall…').waitFor({ state: 'detached', timeout: 60000 });
      await empty.waitForTimeout(1500);
      if (width === 320) {
        await empty.screenshot({ path: `${SHOTS}/empty-${width}x${height}.png` });
        await empty.getByRole('button', { name: 'Nexus' }).click();
        await empty.waitForTimeout(800);
      }
      const button = empty.getByRole('button', { name: 'Create a room' });
      await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox();
      const inside = box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height && box.height >= 43.5;
      if (!inside) failures += 1;
      console.log(`${width}x${height} empty: Create a room`, JSON.stringify(box), inside ? 'ok' : 'FAIL');
      await empty.screenshot({ path: `${SHOTS}/empty-${width === 320 ? 'menu-' : ''}${width}x${height}.png` });
      await empty.close();
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(`failures: ${failures}`);
process.exitCode = failures ? 1 : 0;
