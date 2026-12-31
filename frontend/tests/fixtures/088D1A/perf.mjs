// Browser run: full-hall triangles, refresh leaks, open/close cycles and a walk. Dev server on 3191 first.
import { chromium } from '@playwright/test';

const URL = 'http://127.0.0.1:3191/tests/fixtures/088D1A/';
const SIZE = { width: Number(process.argv[2] ?? 1440), height: Number(process.argv[3] ?? 900) };

// The runtime lives in HallScene's activeRuntimeRef; reach it through React's fiber.
function findRuntime() {
  const canvas = document.querySelector('canvas');
  let fiber = canvas[Object.keys(canvas).find((k) => k.startsWith('__reactFiber'))];
  for (; fiber; fiber = fiber.return) {
    for (let hook = fiber.memoizedState; hook; hook = hook.next) {
      if (hook.memoizedState?.current?.getSnapshot) return (window.__rt = hook.memoizedState.current);
    }
  }
  throw new Error('runtime not found');
}

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: SIZE });
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => /WebGL context|THREE\./.test(m.text()) && problems.push(m.text()));
  const ready = async () => {
    await page.getByText('Opening the reading hall…').waitFor({ state: 'detached', timeout: 60000 });
    await page.waitForTimeout(1200);
    await page.evaluate(findRuntime);
  };
  await page.goto(URL);
  await ready();
  const snap = () => page.evaluate(() => {
    const s = window.__rt.getSnapshot();
    return { triangles: s.triangles, drawCalls: s.drawCalls, textures: s.textures, geometries: s.geometries };
  });
  const seats = (n) => Array.from({ length: 48 }, (_, i) => ({ anchorId: `T${1 + Math.floor(i / 6)}`, chair: i % 6 })).slice(0, n);

  const worst = async (seated) => {
    const top = { triangles: 0, drawCalls: 0 };
    for (let t = 1; t <= 8; t += 1) {
      await page.evaluate(([id, list]) => { window.__rt.goToTable(id); window.__rt.setSeated(list); }, [`T${t}`, seated]);
      for (let turn = 0; turn < 16; turn += 1) {
        await page.evaluate(() => window.__rt.turn(Math.PI / 8));
        await page.waitForTimeout(350);
        const s = await snap();
        if (s.triangles > top.triangles) Object.assign(top, { triangles: s.triangles, at: `T${t} turn ${turn}` });
        top.drawCalls = Math.max(top.drawCalls, s.drawCalls);
      }
    }
    return top;
  };
  console.log('worst empty', JSON.stringify(await worst([])));
  console.log('worst every seat taken', JSON.stringify(await worst(seats(48))));

  // 20 refreshes with 5 people and the same data.
  await page.evaluate((list) => { window.__rt.goToTable('T1'); window.__rt.setSeated(list); }, seats(5));
  await page.waitForTimeout(1500);
  const before = await snap();
  for (let i = 0; i < 20; i += 1) {
    await page.evaluate((list) => {
      window.__rt.setTables({ T1: 'Algorithms Practice', T2: 'Linear Algebra Sprint', T3: 'Quiet Reading Corner' });
      window.__rt.setSeated([...list]);
    }, seats(5));
    await page.waitForTimeout(120);
  }
  // Then 20 refreshes where one seat changes hands each time.
  await page.waitForTimeout(1500);
  const same = await snap();
  for (let i = 0; i < 20; i += 1) {
    await page.evaluate((list) => window.__rt.setSeated(list), [...seats(4), { anchorId: 'T1', chair: 4 + (i % 2) }]);
    await page.waitForTimeout(120);
  }
  await page.evaluate((list) => window.__rt.setSeated(list), seats(5));
  await page.waitForTimeout(1500);
  const changed = await snap();
  const counts = (s) => `textures ${s.textures} geometries ${s.geometries}`;
  console.log(`refresh: start ${counts(before)} | after 20 same ${counts(same)} | after 20 changed ${counts(changed)}`);

  // Walk up and down the aisle with every seat taken.
  await page.evaluate((list) => window.__rt.setSeated(list), seats(48));
  await page.reload();
  await ready();
  await page.evaluate((list) => window.__rt.setSeated(list), seats(48));
  const walk = await page.evaluate(async () => {
    const times = [];
    let last = performance.now();
    let most = 0;
    let on = true;
    const tick = (now) => { most = Math.max(most, window.__rt.getSnapshot().triangles); times.push(now - last); last = now; if (on) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    for (const key of ['forward', 'left', 'forward', 'right', 'back', 'back']) {
      window.__rt.setKey(key, true);
      await new Promise((r) => setTimeout(r, 2000));
      window.__rt.setKey(key, false);
    }
    on = false;
    times.sort((a, b) => a - b);
    const at = (p) => Number(times[Math.floor((times.length - 1) * p)].toFixed(1));
    return { frames: times.length, p50: at(0.5), p95: at(0.95), mostTriangles: most };
  });
  console.log('walk', JSON.stringify(walk), JSON.stringify(await snap()));

  const cycles = [];
  for (let i = 0; i < 8; i += 1) {
    await page.evaluate(() => window.__hallStageFixture.setMounted(false));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__hallStageFixture.setMounted(true));
    await ready();
    const s = await snap();
    cycles.push(`${s.textures}/${s.geometries}`);
  }
  console.log('8 open/close cycles, textures/geometries after each', cycles.join(' '), 'canvases', await page.locator('canvas').count());
  console.log('problems', JSON.stringify([...new Set(problems)].slice(0, 5)), problems.length);
} finally {
  await browser.close();
}
