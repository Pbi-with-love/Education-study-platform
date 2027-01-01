async (page) => {
  const phase = page.getByLabel('Scene phase');
  const canvas = page.locator('#stage canvas');
  const url = 'http://127.0.0.1:3193/tests/fixtures/088D3A/';
  const issues = [];
  page.on('pageerror', (error) => issues.push(error.message));
  page.on('requestfailed', (request) => issues.push(request.url() + ' ' + request.failure()?.errorText));
  page.on('response', (response) => {
    if (response.status() >= 400) issues.push(response.url() + ' ' + response.status());
  });
  page.on('console', (message) => {
    if (message.type() === 'error') issues.push(message.text());
  });
  await page.addInitScript(() => {
    const contexts = new Map();
    const getContext = HTMLCanvasElement.prototype.getContext;
    const visibility = { hidden: false };
    const draws = { value: 0 };
    Object.defineProperty(document, 'hidden', { get: () => visibility.hidden });
    HTMLCanvasElement.prototype.getContext = function (...args) {
      const result = getContext.apply(this, args);
      if (args[0] === 'webgl2' && result) contexts.set(this, result);
      return result;
    };
    const clear = WebGL2RenderingContext.prototype.clear;
    WebGL2RenderingContext.prototype.clear = function (...args) {
      draws.value += 1;
      return clear.apply(this, args);
    };
    window.tableCheck = { contexts, visibility, draws };
  });

  async function expectPhase(value) {
    await phase.getByText(value, { exact: true }).or(page.getByText(value, { exact: true })).first()
      .waitFor({ timeout: 15000 });
  }

  async function expectCanvasSize() {
    await page.waitForFunction(() => {
      const stage = document.querySelector('#stage');
      const surface = stage.querySelector('canvas');
      return surface && surface.clientWidth === stage.clientWidth && surface.clientHeight === stage.clientHeight &&
        Math.abs(surface.width / surface.height - stage.clientWidth / stage.clientHeight) < 0.02;
    });
  }

  async function click(name) {
    await page.getByRole('button', { name, exact: true }).click();
  }

  async function capture(name) {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await canvas.screenshot({ path: `artifacts/screenshots/088D3A/${name}.png` });
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url);
  await expectPhase('ready');
  await click('Toggle reduced motion');
  await page.waitForLoadState('networkidle');
  for (const [control, name] of [
    ['Empty', 'empty'],
    ['One', 'one'],
    ['Full with overflow', 'full'],
    ['Update people', 'updated'],
    ['Clear seating', 'cleared'],
  ]) {
    await click(control);
    await page.waitForLoadState('networkidle');
    if (await page.evaluate(() => window.tableCheck.contexts.size) !== 1) {
      throw new Error('A seating update created another renderer');
    }
    await capture(name);
  }

  await click('Resize stage');
  await expectCanvasSize();
  await click('Resize stage');
  await expectCanvasSize();

  const hiddenDraw = await page.evaluate(async () => {
    const { visibility, draws } = window.tableCheck;
    visibility.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    const before = draws.value;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return before !== draws.value;
  });
  if (hiddenDraw) throw new Error('The hidden scene still draws');
  await page.evaluate(() => {
    window.tableCheck.visibility.hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });

  const previous = await canvas.elementHandle();
  await click('Remount');
  await expectPhase('ready');
  if (await canvas.count() !== 1 || !await previous.evaluate((element) => !element.isConnected)) {
    throw new Error('Remount kept the previous canvas');
  }
  await page.waitForFunction(() => {
    const [old, current] = [...window.tableCheck.contexts.values()];
    return window.tableCheck.contexts.size === 2 && old.isContextLost() && !current.isContextLost();
  });

  await canvas.evaluate((surface) => {
    surface.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
  });
  await expectPhase('context-lost');
  await canvas.evaluate((surface) => {
    surface.getContext('webgl2').getExtension('WEBGL_lose_context').restoreContext();
  });
  await expectPhase('ready');
  await click('Blank plate');
  await capture('blank-plate');
  await page.reload();
  await expectPhase('ready');
  await click('Toggle reduced motion');
  await page.waitForLoadState('networkidle');
  await click('Hide fixture controls');

  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [375, 812], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await expectCanvasSize();
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
      throw new Error(`Horizontal overflow at ${width}px`);
    }
    await capture(`table-${width}x${height}`);
  }
  if (issues.length) throw new Error(issues.join('\n'));
  return 'Verified seating states, one active renderer, resize, hidden pause, context recovery and five viewport captures.';
}
