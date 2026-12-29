import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import { publishWatchProofMedia, setupWatchProofBrowser } from './watch-browser.ts';
import type { ReceiverEvidence } from './watch-browser.ts';

const url = 'http://127.0.0.1:7880';
const apiKey = 'devkey';
const apiSecret = 'secret';
const roomName = 'watch-media-proof';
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

async function connect(browser: Browser, identity: 'publisher' | 'seated' | 'watch') {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.addScriptTag({ path: require.resolve('livekit-client') });
  await page.evaluate(setupWatchProofBrowser);
  const publisher = identity === 'publisher';
  const credential = new AccessToken(apiKey, apiSecret, { identity });
  credential.addGrant({
    room: roomName, roomJoin: true, canSubscribe: !publisher, canPublish: publisher,
    canPublishData: false, ...(publisher ? { canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE] } : {}),
  });
  await page.evaluate(async ({ url, jwt }) => {
    try {
      await window.watchProofRoom.connect(url, jwt);
    } catch {
      throw new Error('Authorized participant could not connect to the local SFU');
    }
  }, { url, jwt: await credential.toJwt() });
  return page;
}

async function observe(seated: Page, watch: Page) {
  const usable = (receiver: ReceiverEvidence) => receiver.microphone.audioEnergy > 0
    && receiver.microphone.bytes > 0 && receiver.camera.bytes > 0 && receiver.camera.colors.length > 1;
  let latest: { seated: ReceiverEvidence; watch: ReceiverEvidence } | undefined;
  for (let attempt = 0; attempt < 50; attempt++) {
    const [seatedResult, watchResult] = await Promise.all([
      seated.evaluate(() => window.sampleWatchProof()),
      watch.evaluate(() => window.sampleWatchProof()),
    ]);
    latest = { seated: seatedResult, watch: watchResult };
    if (usable(seatedResult) && usable(watchResult) && seatedResult.screen.colors.length > 1
      && seatedResult.screen.frames >= 12 && watchResult.screen.permission === 'not_allowed') return latest;
    await setTimeout(200);
  }
  if (!latest) throw new Error('No receiver observations');
  return latest;
}

export async function runWatchProof(): Promise<{ seated: ReceiverEvidence; watch: ReceiverEvidence }> {
  const version = execFileSync('livekit-server', ['--version'], { encoding: 'utf8' }).trim();
  const sfu = spawn('livekit-server', [
    '--dev', '--bind', '127.0.0.1', '--node-ip', '127.0.0.1', '--udp-port', '7882',
    '--config-body', 'rtc:\n  tcp_port: 0\n  enable_loopback_candidate: true\n  ips:\n    includes: [127.0.0.1/32]',
  ], { env: { PATH: process.env.PATH }, stdio: 'ignore' });
  sfu.on('error', () => { /* waitForLocalSfu reports a missing process */ });
  const exited = new Promise<void>((resolve) => sfu.once('close', resolve));
  const service = new RoomServiceClient(url, apiKey, apiSecret);
  let browser: Browser | undefined;
  let roomCreated = false;
  try {
    await waitForLocalSfu(sfu);
    await service.createRoom({ name: roomName });
    roomCreated = true;
    browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
    const publisher = await connect(browser, 'publisher');
    await publisher.evaluate(publishWatchProofMedia);
    const [seated, watch] = await Promise.all([connect(browser, 'seated'), connect(browser, 'watch')]);
    const evidence = await observe(seated, watch);
    console.info('Configured Watch evidence', {
      sfu: version, browser: browser.version(),
      jsSdk: packageVersion('livekit-client'),
      serverSdk: packageVersion('livekit-server-sdk'),
      ...evidence,
    });
    return evidence;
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
        if (roomCreated) await service.deleteRoom(roomName);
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
