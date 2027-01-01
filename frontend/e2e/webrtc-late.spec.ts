import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { enterThroughPreview, leaveRoomButton } from './helpers/entry';
import { E2E_ORIGIN } from './helpers/origin';

const apiOrigin = 'http://127.0.0.1:4999';
const sfuPort = 17880;
const sfuAddress = `127.0.0.1:${sfuPort}`;
const enabled = process.env.LIVEKIT_E2E === '1';

function storeUrl(name: 'DATABASE_URL' | 'REDIS_URL') {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for LIVEKIT_E2E=1`);
  const url = new URL(value);
  const isolated = url.hostname === '127.0.0.1' && url.port && !['5432', '6379'].includes(url.port);
  const target = name === 'DATABASE_URL'
    ? ['postgres:', 'postgresql:'].includes(url.protocol) && /_test$/.test(url.pathname)
    : url.protocol === 'redis:' && /^\/[1-9]\d*$/.test(url.pathname);
  if (!isolated || !target) throw new Error(`${name} must point to an isolated loopback test store`);
  return url.href;
}

function startProcess(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  const process = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [process.stdout, process.stderr]) {
    stream.on('data', (data) => { output = (output + String(data)).slice(-6000); });
  }
  process.on('error', (error) => { output += String(error); });
  return { process, output: () => output };
}

async function stopProcess(process: ChildProcess) {
  if (!process.pid || process.exitCode !== null || process.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const deadline = setTimeout(() => process.kill('SIGKILL'), 2_000);
    process.once('close', () => {
      clearTimeout(deadline);
      resolve();
    });
    process.kill('SIGTERM');
  });
}

async function expectReady(server: ReturnType<typeof startProcess>, url: string) {
  await expect.poll(async () => {
    if (!server.process.pid || server.process.exitCode !== null) throw new Error(server.output());
    return (await fetch(url).catch(() => undefined))?.ok ?? false;
  }, { message: `Server ready at ${url}` }).toBe(true).catch((error: Error) => {
    throw new Error(`${error.message}\n${server.output()}`);
  });
}

async function register(request: APIRequestContext, displayName: string) {
  const username = `u${randomUUID().slice(0, 8)}`;
  const email = `${username}@example.test`;
  const password = 'password123';
  const reply = await request.post(`${apiOrigin}/api/auth/register`, {
    data: { displayName, username, email, password },
  });
  await expect(reply).toBeOK();
  const { accessToken } = await reply.json() as { accessToken: string };
  return { email, password, accessToken };
}

async function createRoom(request: APIRequestContext, host: Awaited<ReturnType<typeof register>>) {
  const reply = await request.post(`${apiOrigin}/api/rooms`, {
    headers: { Authorization: `Bearer ${host.accessToken}` },
    data: { title: `LiveKit study ${randomUUID().slice(0, 8)}`, roomType: 'chill' },
  });
  await expect(reply).toBeOK();
  const { room } = await reply.json() as { room: { slug: string } };
  return room.slug;
}

async function openTab(
  browser: Browser,
  account: Awaited<ReturnType<typeof register>>,
  slug: string,
  { silent = false } = {},
) {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    permissions: ['camera', 'microphone'],
  });
  const page = await context.newPage();
  let activeSocket: { client: WebSocketRoute; server: WebSocketRoute } | undefined;
  let reconnect = Promise.resolve();
  await page.routeWebSocket('**/socket.io/**', async (socket) => {
    await reconnect;
    activeSocket = { client: socket, server: socket.connectToServer() };
  });

  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
  await page.goto(`/rooms/${slug}`);
  await enterThroughPreview(page, { silent });
  await expect(leaveRoomButton(page)).toBeVisible();

  return {
    page,
    async dropRoomSocket() {
      if (!activeSocket) throw new Error('No room socket to disconnect');
      let restore: () => void = () => {};
      reconnect = new Promise<void>((resolve) => { restore = resolve; });
      const close = { code: 4000, reason: 'E2E transport interruption' };
      await Promise.all([activeSocket.client.close(close), activeSocket.server.close(close)]);
      return restore;
    },
  };
}

function callButton(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function joinVideo(page: Page) {
  await callButton(page, 'Join video').click();
  await expect(callButton(page, 'Leave call')).toBeVisible();
}

async function shareCamera(page: Page) {
  await callButton(page, 'Cam off').click();
  await callButton(page, 'Share camera').click();
  await expect(callButton(page, 'Cam on')).toBeVisible();
}

async function expectFrames(page: Page, name: string) {
  const video = page.locator('[data-slot="call-video-tile"]', { hasText: name }).locator('video');
  await expect(video).toBeVisible();
  const currentTime = () => video.evaluate((element: HTMLVideoElement) => element.currentTime);
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth))
    .toBeGreaterThan(0);
  const before = await currentTime();
  await expect.poll(currentTime).toBeGreaterThan(before + 0.1);
}

test.describe(enabled ? 'LiveKit room video' : 'LiveKit room video (set LIVEKIT_E2E=1 to run)', () => {
  test.skip(!enabled, 'Requires the isolated backend and a loopback livekit-server');

  let directory: string;
  let sfu: ReturnType<typeof startProcess> | undefined;
  let backend: ReturnType<typeof startProcess> | undefined;

  test.beforeAll(async () => {
    const DATABASE_URL = storeUrl('DATABASE_URL');
    const REDIS_URL = storeUrl('REDIS_URL');
    directory = await mkdtemp(join(tmpdir(), 'frontend-livekit-e2e-'));
    const PATH = process.env.PATH;
    sfu = startProcess('livekit-server', [
      '--dev', '--bind', '127.0.0.1', '--node-ip', '127.0.0.1', '--udp-port', '17882',
      '--config-body',
      `port: ${sfuPort}\nrtc:\n  tcp_port: 0\n  enable_loopback_candidate: true\n  ips:\n    includes: [127.0.0.1/32]\nroom:\n  auto_create: false`
        + `\nwebhook:\n  api_key: devkey\n  urls: ['${apiOrigin}/api/media/webhook']`,
    ], directory, { PATH });
    await expectReady(sfu, `http://${sfuAddress}`);

    backend = startProcess(process.execPath, [fileURLToPath(new URL('../../backend/src/server.ts', import.meta.url))], directory, {
      PATH, DATABASE_URL, REDIS_URL,
      PORT: '4999', HOST: '127.0.0.1', NODE_ENV: 'test', CORS_ORIGIN: E2E_ORIGIN,
      JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
      LIVEKIT_URL: `ws://${sfuAddress}`, LIVEKIT_API_KEY: 'devkey',
      LIVEKIT_API_SECRET: 'secret', LIVEKIT_ROOM_AUTO_CREATE: 'false',
    });
    await expectReady(backend, `${apiOrigin}/health/db`);
  });

  test.afterEach(async ({ browser }) => {
    await Promise.all(browser.contexts().map((context) => context.close()));
  });

  test.afterAll(async () => {
    if (backend) await stopProcess(backend.process);
    if (sfu) await stopProcess(sfu.process);
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  test('a camera switched on later reaches the other page and a watcher', async ({ browser, request }) => {
    test.setTimeout(90_000);
    const host = await register(request, 'Alex');
    const slug = await createRoom(request, host);
    const { page: alex } = await openTab(browser, host, slug);
    const { page: maya } = await openTab(browser, await register(request, 'Maya'), slug);
    const { page: watcher } = await openTab(browser, await register(request, 'Robin'), slug, { silent: true });

    for (const page of [alex, maya, watcher]) await joinVideo(page);
    await shareCamera(alex);
    await Promise.all([expectFrames(maya, 'Alex'), expectFrames(watcher, 'Alex')]);
  });

  test('an older tab can receive video after both tabs drop and through 20 seconds of chat', async ({ browser, request }) => {
    test.setTimeout(120_000);
    const host = await register(request, 'Maya');
    const member = await register(request, 'Alex');
    const slug = await createRoom(request, host);
    const { page: maya } = await openTab(browser, host, slug);
    await joinVideo(maya);
    await shareCamera(maya);

    const older = await openTab(browser, member, slug);
    const newer = await openTab(browser, member, slug);
    const olderNotice = older.page.getByText('Sound, mic and camera work in your other tab.');
    await expect(olderNotice).toBeVisible();
    await joinVideo(older.page);
    await expectFrames(older.page, 'Maya');

    const [restoreOlder, restoreNewer] = await Promise.all([older.dropRoomSocket(), newer.dropRoomSocket()]);
    try {
      await Promise.all([older, newer].map(({ page }) =>
        expect(page.getByText('Connection lost. Reconnecting...', { exact: true })).toBeVisible(),
      ));
      await expect(callButton(older.page, 'Leave call')).toBeHidden();
      restoreOlder();
      await expect(older.page.getByText('You are back in the room.', { exact: true })).toBeVisible();
      restoreNewer();
      await expect(newer.page.getByText('You are back in the room.', { exact: true })).toBeVisible();
      await expect(olderNotice).toBeVisible();
    } finally {
      restoreOlder();
      restoreNewer();
    }

    // The publisher reconnects after SFU rotation with its devices off.
    // 087 requires a fresh gesture to publish the camera.
    await expect(callButton(maya, 'Leave call')).toBeVisible();
    await shareCamera(maya);
    await joinVideo(older.page);
    await expectFrames(older.page, 'Maya');

    const composer = maya.getByPlaceholder('Send a message...');
    for (let second = 1; second <= 20; second += 1) {
      const message = `Still here ${second}`;
      await composer.fill(message);
      await composer.press('Enter');
      await expect(older.page.getByText(message, { exact: true })).toBeVisible();
      await expectFrames(older.page, 'Maya');
      await delay(1_000);
    }
    await expectFrames(older.page, 'Maya');
  });
});
