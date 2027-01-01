// Run from the repository root with a fresh, migrated loopback DATABASE_URL ending
// in _test, a dedicated loopback REDIS_URL, and a running Vite dev server.
// PORT and VITE_API_BASE_URL must point to the free loopback backend port.
// HALL_WEB_URL must point to Vite. Provide the backend's local auth settings.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, request } from 'playwright';
import { io } from 'socket.io-client';

const api = new URL(process.env.VITE_API_BASE_URL);
const web = new URL(process.env.HALL_WEB_URL);
const database = new URL(process.env.DATABASE_URL);
const redis = new URL(process.env.REDIS_URL);
for (const url of [api, web, database, redis]) assert.equal(url.hostname, '127.0.0.1');
assert(database.pathname.endsWith('_test'));
assert(database.port && database.port !== '5432');
assert(redis.port && redis.port !== '6379' && /^\/\d+$/.test(redis.pathname));
assert.equal(api.port, process.env.PORT);
const dir = resolve('artifacts/screenshots/e2e/088D1');
const suffix = randomUUID().slice(0, 7);
const title = 'Live Hall Desk 01';
const password = 'HallFixture088D1!';
const problems = new Set();
const results = [];
let server;
let browser;
let hostSocket;
let http;
let shotCount = 0;
let phase = 'setup';
const contexts = [];

function result(name, value) {
  const entry = { phase, name, ...(typeof value === 'string' ? { note: value } : value) };
  results.push(entry);
  console.log(JSON.stringify(entry));
}

async function check(name, run) {
  try {
    const evidence = await run();
    result(name, { status: 'PASS', evidence });
    return true;
  } catch (error) {
    result(name, { status: 'FAIL', error: error.message });
    return false;
  }
}

async function until(read, predicate, timeout = 10000) {
  const start = performance.now();
  let last;
  do {
    last = await read();
    if (predicate(last)) return { last, elapsedMs: Math.round(performance.now() - start) };
    await wait(100);
  } while (performance.now() - start < timeout);
  throw Error(`State did not converge within ${timeout} ms: ${JSON.stringify(last)}`);
}

async function startBackend() {
  assert(!server);
  const existing = await fetch(new URL('/health/db', api)).catch(() => null);
  assert(!existing, 'Backend port is already in use');
  server = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: 'backend', env: { ...process.env, HOST: '127.0.0.1' }, stdio: ['ignore', 'ignore', 'pipe'],
  });
  server.stderr.on('data', data => process.stderr.write(data));
  await until(async () => {
    const response = await fetch(new URL('/health/db', api)).catch(() => null);
    return response?.ok ? response.json() : null;
  }, state => state?.database === database.pathname.slice(1));
}

async function stopBackend() {
  if (!server) return;
  if (server.exitCode === null && server.signalCode === null) {
    const exit = once(server, 'exit');
    server.kill('SIGTERM');
    const killed = globalThis.setTimeout(() => server.kill('SIGKILL'), 4000);
    try {
      await exit;
    } finally {
      clearTimeout(killed);
    }
  }
  server = undefined;
}

async function call(actor, path, method = 'GET', data) {
  const headers = actor?.accessToken ? { Authorization: `Bearer ${actor.accessToken}` } : {};
  const response = await http.fetch(path, { method, headers, data, timeout: 5000 });
  const json = await response.json();
  if (!response.ok()) {
    problems.add(`[${phase}] API ${method} ${path.split('?')[0]} ${response.status()} ${json.code ?? ''}`);
    throw Error(`${method} ${path} returned ${response.status()}: ${JSON.stringify(json)}`);
  }
  return json;
}

async function register(label) {
  const email = `hall${label.toLowerCase()}${suffix}@example.test`;
  const name = `Hall Learner ${label}`;
  const account = await call(null, '/api/auth/register', 'POST', {
    email,
    password,
    username: `hall${label.toLowerCase()}${suffix}`,
    displayName: name,
  });
  await call(account, '/api/users/onboarding', 'PUT', { skip: true });
  return { ...account, email, name, label };
}

async function createRoom(host, roomTitle) {
  const requestId = randomUUID();
  const created = await call(host, '/api/rooms', 'POST', { title: roomTitle, maxCapacity: 2, requestId });
  const cancelled = await call(host, `/api/library/entries/${requestId}`, 'DELETE');
  assert.equal(cancelled.entry.state, 'released');
  return created.room;
}

function track(actor, page) {
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const url = message.location().url;
    problems.add(`[${phase}] ${actor.label} console error ${message.text()} ${url && safeUrl(url)}`.trim());
  });
  page.on('pageerror', error => problems.add(`[${phase}] ${actor.label} page error ${error.message}`));
  page.on('requestfailed', req => {
    problems.add(`[${phase}] ${actor.label} ${req.method()} ${safeUrl(req.url())} ${req.failure()?.errorText}`);
  });
  page.on('response', async response => {
    try {
      const url = new URL(response.url());
      if (response.status() >= 400) {
        problems.add(`[${phase}] ${actor.label} HTTP ${response.status()} ${response.request().method()} ${safeUrl(url)}`);
      }
      if (['/api/rooms/hall-seating', '/api/rooms/hall-rooms', '/api/social/friends'].includes(url.pathname)) {
        actor.responses.push({ path: url.pathname, data: await response.json(), at: performance.now() });
      }
    } catch {
      // Navigation can discard a response before its body is delivered.
    }
  });
  page.on('websocket', socket => {
    socket.on('socketerror', error => problems.add(`[${phase}] ${actor.label} socket error ${error}`));
    for (const [direction, event] of [['in', 'framereceived'], ['out', 'framesent']]) {
      socket.on(event, ({ payload }) => {
        if (typeof payload !== 'string') return;
        const match = payload.match(/^42\d*(\[.*\])$/);
        if (!match) return;
        try {
          const [eventName, data] = JSON.parse(match[1]);
          if (['room:join', 'room:snapshot', 'hall:invalidate'].includes(eventName)) {
            actor.frames.push({ direction, eventName, data, at: performance.now() });
          }
        } catch {
          // Unrelated frames do not affect the observations.
        }
      });
    }
  });
}

function safeUrl(url) {
  const address = new URL(url);
  return address.origin + address.pathname;
}

async function open(actor, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1,
  });
  contexts.push(context);
  const response = await context.request.post(new URL('/api/auth/login', api).href, {
    data: { email: actor.email, password },
  });
  assert.equal(response.status(), 200);
  actor.context = context;
  actor.page = await context.newPage();
  actor.page.setDefaultTimeout(7500);
  actor.responses = [];
  actor.frames = [];
  track(actor, actor.page);
  await actor.page.goto(new URL('/explore', web).href);
  await actor.page.getByRole('button', { name: '3D hall', exact: true }).waitFor();
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const hallStage = page => page.getByRole('application', { name: /3D reading hall/ });
const sit = page => button(page, 'Sit down');
const watch = page => button(page, 'Watch silently');
const visibleText = (page, value) => page.getByText(value, { exact: true }).filter({ visible: true });
const friendsInput = page => page.getByPlaceholder('Name or public table');

async function showFriends(page) {
  if (!(await friendsInput(page).isVisible())) await button(page, 'Friends').click();
  await friendsInput(page).waitFor();
}

function friendLocation(page, name) {
  return visibleText(page, name).locator('..').getByText(title, { exact: true });
}

async function hall(actor, mobile = false) {
  await actor.page.bringToFront();
  const view = button(actor.page, '3D hall');
  await (mobile ? view.tap() : view.click());
  await actor.page.locator('canvas[data-engine]').waitFor();
  await actor.page.getByText('Opening the reading hall…').waitFor({ state: 'hidden', timeout: 20000 });
  assert.equal(new URL(actor.page.url()).searchParams.get('view'), 'hall');
}

async function shot(page, name) {
  assert(shotCount < 11);
  await wait(450);
  await page.screenshot({ path: resolve(dir, `${name}.jpg`), quality: 84, timeout: 10000 });
  shotCount += 1;
}

async function visibility(actor, value) {
  const current = await call(actor, '/api/users/hall-preferences');
  const next = await call(actor, '/api/users/hall-visibility', 'PUT', {
    value, expectedRevision: current.visibility.revision,
  });
  assert.equal(next.visibility.value, value);
  return next.visibility;
}

async function projection(viewer, room) {
  const [seating, friends] = await Promise.all([
    call(viewer, `/api/rooms/hall-seating?roomId=${room.id}`),
    call(viewer, '/api/social/friends'),
  ]);
  return { tables: seating.tables, friends: friends.friends };
}

function browserProjection(viewer, room) {
  const seating = viewer.responses.findLast(item => item.path.endsWith('hall-seating'));
  const friends = viewer.responses.findLast(item => item.path.endsWith('/friends'));
  return {
    table: seating?.data.tables?.find(table => table.roomId === room.id),
    friend: friends?.data.friends?.find(friend => friend.displayName === 'Hall Learner A'),
    seatingAt: seating?.at,
    friendsAt: friends?.at,
  };
}

async function parkAtTable(page) {
  // The first placed table is accessible from the desktop spawn.
  await page.mouse.click(830, 670);
  await hallStage(page).waitFor();
  await page.keyboard.down('w');
  try {
    await wait(700);
  } finally {
    await page.keyboard.up('w');
  }
  await page.keyboard.press('e');
  await sit(page).waitFor();
}

async function entered(actor, room) {
  await actor.page.waitForURL(url => url.pathname === `/rooms/${room.slug}`, { timeout: 12000 });
  return until(() => actor.frames.findLast(frame =>
    frame.eventName === 'room:snapshot' && frame.data.roomId === room.id),
  Boolean);
}

async function closePreview(page) {
  const close = button(page, 'Close');
  if (await close.isVisible()) await close.click();
}

async function pageEscape(page) {
  await page.keyboard.press('Escape');
  await wait(300);
}

async function searchInput(page, term, sequential = false) {
  await closePreview(page);
  const input = page.getByPlaceholder('Find a table or friend');
  await input.click();
  await input.press('Meta+a');
  if (sequential) await input.pressSequentially(term);
  else await page.keyboard.insertText(term);
}

async function search(page, term, sequential = false) {
  await searchInput(page, term, sequential);
  await until(() => new URL(page.url()).searchParams.get('q'), value => value === term);
}

async function hostEvent(event, payload) {
  const ack = await hostSocket.timeout(5000).emitWithAck(event, payload);
  assert(ack?.ok, JSON.stringify(ack));
  return ack.data;
}

async function leave(actor) {
  const page = actor.page;
  await button(page, 'Leave room').click();
  const confirmation = button(page, 'Leave');
  if (await confirmation.isVisible()) await confirmation.click();
  await page.waitForURL(url => !url.pathname.startsWith('/rooms/'), { timeout: 10000 });
}

async function run() {
  await startBackend();
  http = await request.newContext({ baseURL: api.origin });
  const a = await register('A');
  const b = await register('B');
  const c = await register('C');
  const host = await register('Host');
  for (const actor of [a, b]) {
    const shared = await call(actor, '/api/social/sharing', 'PUT', { sessions: true });
    assert.equal(shared.sharing.sessions, true);
  }
  await call(a, `/api/social/following/${b.user.id}`, 'PUT');
  await call(b, `/api/social/following/${a.user.id}`, 'PUT');
  const main = await createRoom(host, title);
  const preference = await call(a, '/api/users/hall-preferences');
  const look = await call(a, '/api/users/hall-appearance', 'PUT', {
    catalogVersion: 1, expectedRevision: preference.look.revision,
    appearance: { ...preference.look.appearance, topColor: 'sage' },
  });
  assert.equal(look.look.appearance.topColor, 'sage');
  await visibility(a, 'private');
  result('fixtures', { accounts: ['A', 'B', 'C', 'Host'], room: main.id, slug: main.slug });
  browser = await chromium.launch({
    channel: 'chromium', headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });

  phase = 'a';
  await open(a);
  await check('Explore, Metal hall, pointer walk, W, Preview, Sit and media off', async () => {
    await hall(a);
    const renderer = await a.page.evaluate(() => {
      const canvas = document.querySelector('canvas[data-engine]');
      const gl = canvas.getContext('webgl2');
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    });
    assert.match(renderer, /Metal/i);
    await shot(a.page, '01-desktop-spawn');
    await parkAtTable(a.page);
    await a.page.getByText(title, { exact: true }).last().waitFor();
    await shot(a.page, '02-desktop-preview');
    const start = performance.now();
    await sit(a.page).click();
    const snapshot = await entered(a, main);
    const seat = snapshot.last.data.seating?.seats.find(item => item.userId === a.user.id);
    assert(seat?.connected, 'Room snapshot lacks A’s connected seat');
    await button(a.page, 'Mic off').first().waitFor();
    await button(a.page, 'Cam off').first().waitFor();
    await shot(a.page, '03-room-media-off');
    return { renderer, seat, elapsedMs: Math.round(snapshot.last.at - start) };
  });

  phase = 'b';
  await open(b);
  await hall(b);
  await open(c);
  await hall(c);
  await showFriends(b.page);
  await showFriends(c.page);
  const bDocument = await b.page.evaluate(() => performance.timeOrigin);
  const cDocument = await c.page.evaluate(() => performance.timeOrigin);
  await check('Private seat is occupied anonymously in API and browser reads', async () => {
    const evidence = {};
    for (const viewer of [b, c]) {
      const apiState = await projection(viewer, main);
      const table = apiState.tables[0];
      assert.deepEqual(table.seats, [{ seatId: 's01', displayName: null }]);
      assert(apiState.friends.every(friend => friend.table === null));
      assert.equal(await friendLocation(viewer.page, a.name).count(), 0);
      const browserState = await until(() => browserProjection(viewer, main),
        state => state.table?.seats.some(seat => seat.displayName === null));
      evidence[viewer.label] = { apiState, browserState: browserState.last };
    }
    await shot(b.page, '04-private-hall');
    return evidence;
  });
  const prefsPage = await a.context.newPage();
  const preferenceTab = { ...a, label: 'A preferences', page: prefsPage };
  track(preferenceTab, prefsPage);
  await prefsPage.setViewportSize({ width: 1024, height: 768 });
  await prefsPage.goto(new URL('/explore?view=hall', web).href);
  await showFriends(prefsPage);
  const publicAt = performance.now();
  await saveVisibility('public');
  async function saveVisibility(value) {
    await prefsPage.getByRole('combobox', { name: 'My table visibility' }).click();
    const response = prefsPage.waitForResponse(item =>
      item.url() === new URL('/api/users/hall-visibility', api).href && item.request().method() === 'PUT');
    await prefsPage.getByRole('option', { name: value === 'public' ? 'Public' : 'Private', exact: true }).click();
    const committed = await response;
    const committedAt = performance.now();
    const confirmed = await committed.json();
    assert.equal(committed.status(), 200);
    assert.equal(confirmed.visibility.value, value);
    return { committedAt, ...confirmed.visibility };
  }
  await check('Public name and mutual friend location arrive without reload', async () => {
    const evidence = {};
    for (const viewer of [b, c]) {
      const state = await until(() => browserProjection(viewer, main), current =>
        current.table?.seats.some(seat => seat.displayName === a.name) &&
        (viewer === b ? current.friend?.table?.roomId === main.id : !current.friend));
      evidence[viewer.label] = { browserState: state.last, apiState: await projection(viewer, main) };
    }
    assert.equal(await b.page.evaluate(() => performance.timeOrigin), bDocument);
    assert.equal(await c.page.evaluate(() => performance.timeOrigin), cDocument);
    result('Public update delivery', { milliseconds: Math.round(evidence.B.browserState.friendsAt - publicAt) });
    return evidence;
  });
  await check('Public seat projects the distinct saved look', async () => {
    const apiState = await projection(b, main);
    const seat = apiState.tables[0]?.seats.find(item => item.displayName === a.name);
    assert(seat?.look || seat?.appearance, `Saved sage look absent from Public projection: ${JSON.stringify(seat)}. Contract 092 specifies a neutral hall avatar.`);
  });

  const strangerTouch = { email: c.email, label: 'C touch observer' };
  await check('Public name is rendered on the stranger’s table tag', async () => {
    await open(strangerTouch, true);
    await hall(strangerTouch, true);
    await strangerTouch.page.touchscreen.tap(275, 580);
    await button(strangerTouch.page, 'Preview').waitFor();
    await visibleText(strangerTouch.page, a.name).waitFor();
    return await visibleText(strangerTouch.page, a.name).textContent();
  });

  phase = 'e';
  await check('Friends chip opens the exact room Preview', async () => {
    await b.page.bringToFront();
    await friendLocation(b.page, a.name).waitFor();
    await shot(b.page, '05-public-friend-location');
    await b.page.getByRole('button', { name: new RegExp(title) }).first().click();
    await sit(b.page).waitFor();
    await b.page.getByText(title, { exact: true }).last().waitFor();
    await closePreview(b.page);
    await showFriends(b.page);
    return title;
  });

  phase = 'b';
  await check('Private revocation clears name and Friends location within 2 seconds', async () => {
    const write = await saveVisibility('private');
    const touchClear = strangerTouch.page
      ? visibleText(strangerTouch.page, a.name).waitFor({ state: 'hidden', timeout: 2000 })
        .then(() => Math.round(performance.now() - write.committedAt))
      : Promise.resolve(null);
    const states = Promise.all([b, c].map(async viewer => {
      const { last } = await until(() => browserProjection(viewer, main), state =>
        state.table?.seats.length === 1 && state.table.seats[0].displayName === null &&
        (viewer === b ? state.friend?.table === null : !state.friend), 2000);
      await friendLocation(viewer.page, a.name).waitFor({ state: 'hidden', timeout: 2000 });
      assert(performance.now() - write.committedAt <= 2000, `Late UI revocation for ${viewer.label}`);
      return {
        label: viewer.label,
        updateMs: Math.max(0, Math.round(Math.max(last.seatingAt, viewer === b ? last.friendsAt : 0) - write.committedAt)),
        browserState: last,
        apiState: await projection(viewer, main),
      };
    }));
    const [evidence, touchTagMs] = await Promise.all([states, touchClear]);
    assert(touchTagMs <= 2000);
    assert.equal(await b.page.evaluate(() => performance.timeOrigin), bDocument);
    assert.equal(await c.page.evaluate(() => performance.timeOrigin), cDocument);
    return { write, evidence, touchTagMs };
  });

  await strangerTouch.context?.close();
  await prefsPage.close();

  phase = 'c';
  await check('Host preview lock clears outsider occupancy and friend location', async () => {
    hostSocket = io(api.origin, { auth: { token: host.accessToken }, transports: ['websocket'] });
    await once(hostSocket, 'connect');
    await hostEvent('room:join', { roomId: main.id });
    await visibility(a, 'public');
    await hostEvent('room:preview:set', { roomId: main.id, requestId: randomUUID(), enabled: false });
    await until(() => browserProjection(c, main), state => state.table?.seats.length === 0);
    const outside = await projection(c, main);
    const friend = await projection(b, main);
    assert.deepEqual(outside.tables[0]?.seats ?? [], []);
    assert(friend.friends.every(item => item.table === null));
    const preview = await call(c, `/api/rooms/${main.slug}/preview`);
    assert.equal(preview.silent.allowed, false);
    return { outside, friend, previewEnabled: preview.preview?.previewEnabled ?? null };
  });
  await check('Host preview lock removes outsider table placement', async () => {
    const outside = await projection(c, main);
    const placements = await call(c, '/api/rooms/hall-rooms');
    assert(!placements.rooms.some(room => room.id === main.id) && !outside.tables[0]?.anchorId,
      `Outsider placement retained at ${outside.tables[0]?.anchorId}. Contract 092 allows the locked room to retain placement.`);
  });
  await check('Full table refuses Sit and Watch takes no seat', async () => {
    await hostEvent('room:preview:set', { roomId: main.id, requestId: randomUUID(), enabled: true });
    await c.page.bringToFront();
    const preview = await call(c, `/api/rooms/${main.slug}/preview`);
    assert.equal(preview.join.code, 'ROOM_FULL');
    assert.equal(preview.silent.allowed, true);
    await pageEscape(c.page);
    await parkAtTable(c.page);
    const sitButton = sit(c.page);
    if (await sitButton.isEnabled()) await sitButton.click();
    await c.page.getByText(/table is full|room is full|no seats|all seats|last seat/i).first().waitFor();
    assert.equal(new URL(c.page.url()).pathname, '/explore');
    await shot(c.page, '06-full-refusal');
    const before = await projection(b, main);
    await watch(c.page).click();
    const snapshot = await entered(c, main);
    assert.equal(snapshot.last.data.seating, null);
    const after = await projection(b, main);
    assert.deepEqual(after.tables, before.tables);
    await shot(c.page, '07-watch-no-seat');
    await leave(c);
    return { join: preview.join, before: before.tables, after: after.tables, watcherSeating: null };
  });
  if (hostSocket?.connected) {
    await hostEvent('room:preview:set', { roomId: main.id, requestId: randomUUID(), enabled: true });
    await hostEvent('room:leave', { roomId: main.id });
    hostSocket.disconnect();
  }

  phase = 'd';
  await check('Explicit Leave clears the seat and friend location without reload', async () => {
    await leave(a);
    const state = await until(() => browserProjection(b, main), current =>
      current.table?.seats.length === 0 && current.friend?.table === null);
    assert.equal(await b.page.evaluate(() => performance.timeOrigin), bDocument);
    return state;
  });
  await check('20-second backend outage clears names and restart restores them', async () => {
    await a.page.goto(new URL('/explore?view=hall', web).href);
    await a.page.locator('canvas[data-engine]').waitFor();
    await wait(800);
    await parkAtTable(a.page);
    await sit(a.page).click();
    await entered(a, main);
    await until(() => browserProjection(b, main), state =>
      state.table?.seats.some(seat => seat.displayName === a.name));
    // Keep an outsider Preview open so the rendered disclosure can be checked.
    await b.page.bringToFront();
    await closePreview(b.page);
    await showFriends(b.page);
    await friendLocation(b.page, a.name).waitFor();
    await shot(b.page, '08-before-outage');
    const at = performance.now();
    await stopBackend();
    await wait(Math.max(0, 20000 - (performance.now() - at)));
    const during = await friendLocation(b.page, a.name).isVisible();
    await shot(b.page, '09-during-outage');
    await startBackend();
    const returned = await until(() => browserProjection(b, main), state =>
      state.seatingAt > at && state.table?.seats.some(seat => seat.displayName === a.name), 20000);
    assert(!during, 'A’s Friends location remains visible during the outage');
    await friendLocation(b.page, a.name).waitFor();
    assert.equal(await b.page.evaluate(() => performance.timeOrigin), bDocument);
    return returned;
  });
  if (!server) await startBackend();
  await check('Logout removes A’s seat disclosure and Friends location', async () => {
    await a.page.bringToFront();
    await button(a.page, 'Log out').click();
    await a.page.waitForURL(url => !url.pathname.startsWith('/rooms/'), { timeout: 10000 });
    const state = await until(() => browserProjection(b, main), current =>
      current.table?.seats.every(seat => seat.displayName !== a.name) && current.friend?.table === null);
    return { state, apiState: await projection(b, main) };
  });

  phase = 'e';
  await check('Hall placements match hall-rooms and 2D includes overflow', async () => {
    for (let index = 2; index <= 10; index += 1) {
      await createRoom(host, `Live Hall Desk ${String(index).padStart(2, '0')}`);
    }
    const listed = await call(b, '/api/rooms?q=Live%20Hall%20Desk');
    assert.equal(listed.publicRooms.length, 10);
    const placed = await call(b, '/api/rooms/hall-rooms');
    assert.equal(placed.rooms.length, 8);
    await search(b.page, 'Live Hall Desk');
    const browserIds = await until(() => {
      const latest = b.responses.findLast(item => item.path.endsWith('hall-seating'));
      return latest?.data.tables?.filter(item => item.anchorId).map(item => item.roomId).sort();
    }, ids => ids?.length === 8);
    const expected = placed.rooms.map(room => room.id).sort();
    assert.deepEqual(browserIds.last, expected);
    const requested = b.responses.findLast(item => item.path.endsWith('hall-rooms'));
    assert.deepEqual(requested?.data.rooms.map(room => room.id).sort(), expected);
    await button(b.page, 'List view').click();
    for (const room of listed.publicRooms) await b.page.getByText(room.title, { exact: true }).first().waitFor();
    return { placed: placed.rooms.map(room => room.title), list: listed.publicRooms.map(room => room.title) };
  });
  await check('Room search opens matching Preview', async () => {
    if (!(await b.page.locator('canvas').count())) await hall(b);
    await search(b.page, 'Desk', true);
    await b.page.getByRole('button', { name: new RegExp(title) }).first().click();
    await sit(b.page).waitFor();
    await visibleText(b.page, title).last().waitFor();
    return title;
  });
  await check('Room search preserves spaces when typed', async () => {
    await searchInput(b.page, title, true);
    await wait(450);
    const query = new URL(b.page.url()).searchParams.get('q');
    assert.equal(query, title);
    return query;
  });

  phase = 'f';
  await check('375×812 touch walk, tag, Preview and Sit', async () => {
    const mobile = { ...c, label: 'C mobile' };
    await open(mobile, true);
    await hall(mobile, true);
    const page = mobile.page;
    await page.touchscreen.tap(275, 580);
    await wait(700);
    await shot(page, '10-touch-walk');
    const preview = button(page, 'Preview');
    await preview.waitFor();
    await preview.tap();
    await sit(page).waitFor();
    await shot(page, '11-touch-preview');
    await sit(page).tap();
    const snapshot = await entered(mobile, main);
    assert(snapshot.last.data.seating?.seats.some(seat => seat.userId === c.user.id && seat.connected));
    return { viewport: page.viewportSize(), room: main.slug };
  });
}

await mkdir(dir, { recursive: true });
try {
  await run();
} catch (error) {
  result('Run interrupted', { status: 'FAIL', error: error.stack });
} finally {
  hostSocket?.disconnect();
  for (const context of contexts) await context.close().catch(error => console.error(error.message));
  await browser?.close();
  await http?.dispose();
  await stopBackend();
  const report = { results, errorsAndFailedRequests: [...problems].sort(), screenshots: shotCount };
  await writeFile(resolve(dir, 'live-check.json'), JSON.stringify(report, null, 2) + '\n');
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
}
