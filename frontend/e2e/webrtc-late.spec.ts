import { E2E_ORIGIN } from './helpers/origin';
import { expect, test, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import type { LiveParticipant } from '@nexus/contracts';
import { joinFromLobby, leaveRoomButton } from './helpers/entry';
import { installMockApi } from './helpers/mock-api';
import {
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../tests/helpers/fixtures';

type User = typeof fixtureUser;
interface Tab {
  sid: string;
  ws: WebSocketRoute;
  userId: string;
  lurk: boolean;
}

/** A small relay: every tab has its own socket id, and webrtc:* goes to targetSocketId. */
function createRelay() {
  const tabs = new Map<string, Tab>();
  const people = new Map<string, LiveParticipant>();
  let count = 0;
  let messages = 0;

  const send = (tab: Tab, event: string, payload: unknown) =>
    tab.ws.send(`42${JSON.stringify([event, payload])}`);
  const broadcast = (event: string, payload: unknown, except?: string) => {
    for (const tab of tabs.values()) if (tab.sid !== except) send(tab, event, payload);
  };

  async function connect(page: Page, user: User) {
    await page.routeWebSocket(/socket\.io/, (ws) => {
      count += 1;
      const sid = `relay-${String(count).padStart(2, '0')}`;
      const tab: Tab = { sid, ws, userId: user.id, lurk: false };
      ws.send(
        `0{"sid":"engine-${sid}","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}`,
      );
      ws.onMessage((raw) => {
        const msg = String(raw);
        if (msg === '2') return ws.send('3');
        if (msg.startsWith('40')) return ws.send(`40{"sid":"${sid}"}`);
        const match = /^42(\d*)(\[[\s\S]*\])$/.exec(msg);
        if (!match) return;
        const [, ackId, json] = match;
        const [event, payload] = JSON.parse(json) as [string, Record<string, unknown>];
        const ack = (data: unknown) => ackId && ws.send(`43${ackId}${JSON.stringify([data])}`);

        if (event === 'room:join') {
          tab.lurk = Boolean(payload.lurk);
          tabs.set(sid, tab);
          let joined: LiveParticipant | null = null;
          if (!tab.lurk) {
            const base =
              user.id === fixtureUser.id ? fixtureSelfLiveParticipant : fixtureOtherLiveParticipant;
            const media = payload.mediaState as { isMicOn: boolean; isCameraOn: boolean };
            joined = { ...base, ...media, userId: user.id, socketId: sid, connected: true };
            people.set(user.id, joined);
          }
          ack({
            ok: true,
            data: {
              ...fixtureSnapshot,
              isLurker: tab.lurk,
              participants: [...people.values()],
              serverTime: Date.now(),
            },
          });
          if (joined) broadcast('participant:joined', { roomId: 'room-1', participant: joined }, sid);
          return;
        }
        if (event.startsWith('webrtc:')) {
          const target = tabs.get(payload.targetSocketId as string);
          if (target) send(target, event, { ...payload, sourceSocketId: sid });
          return ack({ ok: true });
        }
        if (event === 'participant:media') {
          const person = people.get(user.id);
          if (person && person.socketId === sid) {
            const next = {
              ...person,
              isMicOn: Boolean(payload.isMicOn),
              isCameraOn: Boolean(payload.isCameraOn),
            };
            people.set(user.id, next);
            broadcast('participant:updated', { roomId: 'room-1', participant: next }, sid);
          }
        }
        ack({ ok: true });
      });
    });
  }

  return {
    connect,
    drop(userId: string) {
      for (const tab of [...tabs.values()]) {
        if (tab.userId !== userId) continue;
        tabs.delete(tab.sid);
        void tab.ws.close();
      }
    },
    say(body: string) {
      messages += 1;
      broadcast('chat:new', {
        id: `relay-msg-${messages}`,
        questionId: null,
        roomId: 'room-1',
        sessionId: 'session-1',
        body,
        messageType: 'text',
        createdAt: new Date().toISOString(),
        senderUserId: fixtureOtherUser.id,
        senderName: fixtureOtherUser.displayName,
        senderAvatarUrl: fixtureOtherUser.avatarUrl,
      });
    },
  };
}

type Relay = ReturnType<typeof createRelay>;

async function openTab(browser: Browser, relay: Relay, user: User, { silent = false } = {}) {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    permissions: ['camera', 'microphone'],
  });
  const page = await context.newPage();
  await installMockApi(page);
  // mock-api always signs in fixtureUser; answer as `user` once this page has logged in.
  const auth = { ok: true, accessToken: `tok-${user.id}`, user };
  let loggedIn = false;
  await page.route(/127\.0\.0\.1:4999\/api\/auth\/(login|refresh|me)$/, (route) => {
    loggedIn ||= route.request().url().endsWith('/login');
    if (!loggedIn || route.request().method() === 'OPTIONS') return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': E2E_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify(auth),
    });
  });
  await relay.connect(page, user);

  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill(user.email);
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
  await page.getByRole('button', { name: /Study Room/i }).first().click();
  await joinFromLobby(page, { silent });
  await expect(leaveRoomButton(page)).toBeVisible();
  return page;
}

async function joinVideo(page: Page) {
  await page.getByRole('button', { name: 'Join video', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Leave call', exact: true })).toBeVisible();
}

async function shareCamera(page: Page) {
  await page.getByRole('button', { name: 'Cam off', exact: true }).click();
  await page.getByRole('button', { name: 'Share camera', exact: true }).click();
}

const frames = (page: Page, name: string) =>
  page
    .locator('[data-slot="call-video-tile"]', { hasText: name })
    .locator('video')
    .evaluate((video: HTMLVideoElement) => video.getVideoPlaybackQuality().totalVideoFrames);

async function expectFrames(page: Page, name: string) {
  const before = await frames(page, name);
  await expect.poll(() => frames(page, name), { timeout: 15_000 }).toBeGreaterThan(before + 10);
}

test.describe('Spec 028: media added after joining, between real pages', () => {
  test('a camera switched on later reaches the other page and a viewer', async ({ browser }) => {
    test.setTimeout(90_000);
    const relay = createRelay();
    const alex = await openTab(browser, relay, fixtureUser);
    const maya = await openTab(browser, relay, fixtureOtherUser);
    const viewer = await openTab(browser, relay, fixtureUser, { silent: true });

    for (const page of [alex, maya, viewer]) await joinVideo(page);
    await shareCamera(alex);

    await expectFrames(maya, fixtureUser.displayName);
    await expectFrames(viewer, fixtureUser.displayName);
  });

  test('an older tab keeps the video through a drop of both tabs and 20 s of chat', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const relay = createRelay();
    const maya = await openTab(browser, relay, fixtureOtherUser);
    await joinVideo(maya);
    await shareCamera(maya);
    const older = await openTab(browser, relay, fixtureUser);
    await joinVideo(older);
    const newer = await openTab(browser, relay, fixtureUser);
    await expect(older.getByText('Sound, mic and camera work in your other tab.')).toBeVisible();
    await expectFrames(older, fixtureOtherUser.displayName);

    relay.drop(fixtureUser.id);
    for (const page of [older, newer]) {
      // The first retry is immediate, so the banner can be gone before it is looked for.
      await expect(page.getByRole('status')).toContainText('You are back in the room.');
    }
    await expectFrames(older, fixtureOtherUser.displayName);
    await expectFrames(newer, fixtureOtherUser.displayName);

    // Chat for as long as 400 frames take to arrive (about 20 s of the fake camera).
    let seen = await frames(older, fixtureOtherUser.displayName);
    for (let i = 0; i < 20; i += 1) {
      relay.say(`still here ${i}`);
      await expect
        .poll(() => frames(older, fixtureOtherUser.displayName), { timeout: 5_000 })
        .toBeGreaterThan(seen + 19);
      seen = await frames(older, fixtureOtherUser.displayName);
    }
  });
});
