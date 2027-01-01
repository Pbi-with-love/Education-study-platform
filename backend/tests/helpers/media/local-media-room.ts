import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { AccessToken, RoomServiceClient, TokenVerifier } from 'livekit-server-sdk';
import type { VideoGrant } from 'livekit-server-sdk';
import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import { setupBrowserInbound, setupFixtureSignalInterruption, unresolvedReceiverIds } from './browser-inbound.ts';
import { createInboundLedger } from './inbound-ledger.ts';
import { setupSyntheticProofMedia, setupWatchProofBrowser } from './watch-browser.ts';

const url = 'http://127.0.0.1:7880';
const apiKey = 'devkey';
const apiSecret = 'secret';
const require = createRequire(import.meta.url);

function packageVersion(name: 'livekit-client' | 'livekit-server-sdk') {
  const manifest = new URL('../package.json', pathToFileURL(require.resolve(name)));
  return (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version;
}

async function waitForLocalSfu(sfu: ReturnType<typeof spawn>) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (sfu.exitCode !== null || sfu.pid === undefined) throw new Error('Local LiveKit failed to start');
    const listener = spawnSync('lsof', [
      '-a', '-p', String(sfu.pid), '-nP', '-i', '-Fn',
    ], { encoding: 'utf8' }).stdout.split('\n').filter((line) => line.startsWith('n'));
    if (listener.includes('n127.0.0.1:7880') && listener.includes('n127.0.0.1:7882')) {
      if (listener.some((line) => !line.startsWith('n127.0.0.1:'))) {
        throw new Error('Local LiveKit opened a non-loopback socket');
      }
      return;
    }
    await setTimeout(100);
  }
  throw new Error('Local LiveKit did not bind 127.0.0.1:7880');
}

type Permissions = Pick<VideoGrant, 'canSubscribe' | 'canPublish' | 'canPublishData' | 'canPublishSources'>;

function mint(roomName: string, identity: string, permissions: Permissions = {}) {
  const credential = new AccessToken(apiKey, apiSecret, { identity });
  credential.addGrant({
    canSubscribe: false, canPublish: false, canPublishData: false, ...permissions,
    room: roomName, roomJoin: true,
  });
  return credential.toJwt();
}

// Rejects when the signature, expiry or format is no longer valid.
export async function verifiedGrant(jwt: string) {
  return (await new TokenVerifier(apiKey, apiSecret).verify(jwt)).video;
}

async function openClient(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.addScriptTag({ content: `(${setupBrowserInbound.toString()})(${createInboundLedger.toString()}, ${unresolvedReceiverIds.toString()})` });
  await page.evaluate(setupFixtureSignalInterruption);
  await page.addScriptTag({ path: require.resolve('livekit-client') });
  await page.evaluate(setupWatchProofBrowser);
  await page.evaluate(setupSyntheticProofMedia);
  return page;
}

async function connect(browser: Browser, jwt: string) {
  const page = await openClient(browser);
  await page.evaluate(async ({ url, jwt }) => {
    try {
      await window.watchProofRoom.connect(url, jwt);
    } catch {
      throw new Error('Authorized participant could not connect to the local SFU');
    }
  }, { url, jwt });
  return page;
}

export interface LocalMediaRoom {
  name: string;
  provision: (name: string) => Promise<LocalMediaRoom>;
  service: RoomServiceClient;
  join: (identity: string, permissions?: Permissions) => Promise<Page>;
  mint: (identity: string, permissions?: Permissions) => Promise<string>;
  enter: (jwt: string) => Promise<Page>;
  openClient: () => Promise<Page>;
  versions: { sfu: string; browser: string; jsSdk: string; serverSdk: string };
}

export async function withLocalMediaRoom<T>(roomName: string, run: (room: LocalMediaRoom) => Promise<T>, webhookUrl?: string) {
  const version = execFileSync('livekit-server', ['--version'], { encoding: 'utf8' }).trim();
  const sfu = spawn('livekit-server', [
    '--dev', '--bind', '127.0.0.1', '--node-ip', '127.0.0.1', '--udp-port', '7882',
    '--config-body', 'rtc:\n  tcp_port: 0\n  enable_loopback_candidate: true\n  ips:\n    includes: [127.0.0.1/32]\nroom:\n  auto_create: false'
      + (webhookUrl ? `\nwebhook:\n  api_key: ${apiKey}\n  urls: ['${webhookUrl}']` : ''),
  ], { env: { PATH: process.env.PATH }, stdio: 'ignore' });
  sfu.on('error', () => { /* waitForLocalSfu reports a missing process */ });
  const exited = new Promise<void>((resolve) => sfu.once('close', resolve));
  const service = new RoomServiceClient(url, apiKey, apiSecret);
  let browser: Browser | undefined;
  const rooms: string[] = [];
  try {
    await waitForLocalSfu(sfu);
    browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
    const activeBrowser = browser;
    const versions = {
      sfu: version, browser: browser.version(),
      jsSdk: packageVersion('livekit-client'),
      serverSdk: packageVersion('livekit-server-sdk'),
    };
    async function provision(name: string): Promise<LocalMediaRoom> {
      await service.createRoom({ name });
      rooms.push(name);
      return {
        name, provision, service, versions,
        join: async (identity, permissions) => connect(activeBrowser, await mint(name, identity, permissions)),
        mint: (identity, permissions) => mint(name, identity, permissions),
        enter: (jwt) => connect(activeBrowser, jwt),
        openClient: () => openClient(activeBrowser),
      };
    }
    return await run(await provision(roomName));
  } finally {
    try {
      if (browser) {
        try {
          await Promise.all(browser.contexts().map((context) => context.close()));
        } finally {
          await browser.close();
        }
      }
    } finally {
      try {
        await Promise.all(rooms.map((name) => service.deleteRoom(name).catch((error: { status?: number }) => {
          // A rotation proof has already retired its own rooms.
          if (error.status !== 404) throw error;
        })));
      } finally {
        const deadline = globalThis.setTimeout(() => sfu.kill('SIGKILL'), 2000);
        sfu.kill('SIGTERM');
        try {
          await exited;
        } finally {
          clearTimeout(deadline);
        }
      }
    }
  }
}
