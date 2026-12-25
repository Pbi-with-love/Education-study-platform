import { E2E_ORIGIN } from './helpers/origin';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  fixtureHistoryRoom,
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureParticipant,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../tests/helpers/fixtures';
import { joinFromLobby } from './helpers/entry';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

function jsonRoute(page: Page, urlPattern: string, status: number, body: unknown) {
  return page.route(urlPattern, (route) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify(body),
    }),
  );
}

async function authenticateMock(page: Page, userOverride?: Partial<typeof fixtureUser>) {
  const user = { ...fixtureUser, ...userOverride };
  await jsonRoute(page, 'http://127.0.0.1:4999/api/auth/refresh', 200, {
    ok: true,
    accessToken: 'e2e-access-token',
    user,
  });
  await jsonRoute(page, 'http://127.0.0.1:4999/api/auth/me', 200, {
    ok: true,
    user,
  });
}

async function waitForPageReady(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
  });
}

interface FakeSocketOptions {
  participants?: Array<typeof fixtureParticipant>;
  phase?: 'PROBLEM' | 'DISCUSSION' | 'SOLUTION';
  pomodoroState?: {
    roomId: string;
    cycleType: 'focus' | 'short_break' | 'long_break';
    status: 'running' | 'paused';
    endsAt: number | null;
    remainingMs: number | null;
  } | null;
  isLurker?: boolean;
}

async function installCustomFakeSocket(page: Page, opts: FakeSocketOptions = {}) {
  let msgCounter = 1000;
  const activeSockets = new Set<import('@playwright/test').WebSocketRoute>();
  await page.routeWebSocket(/socket\.io/, (ws) => {
    activeSockets.add(ws);
    ws.onClose(() => {
      activeSockets.delete(ws);
    });
    ws.send(
      '0{"sid":"e2e-sid-1","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
    );
    ws.onMessage((raw) => {
      const msg = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (msg === '2') {
        ws.send('3');
        return;
      }
      if (msg.startsWith('40')) {
        ws.send('40{"sid":"e2e-ns-1"}');
        return;
      }
      const match = /^42(\d*)(\[[\s\S]*\])$/.exec(msg);
      if (!match) return;
      const [, ackId, jsonStr] = match;
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonStr);
      } catch {
        return;
      }
      if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') return;
      const [event, payload] = parsed as [string, Record<string, unknown>];

      if (event === 'room:join') {
        const isLurker = opts.isLurker ?? Boolean(payload.lurk);
        const rawOthers = opts.participants
          ? opts.participants.map((p) => ({ role: 'member' as const, connected: true, ...p }))
          : fixtureSnapshot.participants.filter((p) => p.userId !== fixtureUser.id);
        const participants = isLurker ? rawOthers : [{ ...fixtureSelfLiveParticipant, socketId: 'e2e-ns-1' }, ...rawOthers];
        const snapshot = {
          ...fixtureSnapshot,
          participants,
          phase: opts.phase ?? fixtureSnapshot.phase,
          timer: opts.pomodoroState ?? null,
          isLurker,
          serverTime: Date.now(),
        };
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true, data: snapshot }])}`);
        }
        return;
      }

      if (event === 'chat:send') {
        msgCounter += 1;
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
        }
        ws.send(
          `42${JSON.stringify([
            'chat:new',
            {
              id: `msg-sent-${msgCounter}`,
              roomId: payload.roomId,
              sessionId: payload.sessionId,
              body: payload.body,
              createdAt: '2026-12-20T10:25:00.000Z',
              senderUserId: fixtureUser.id,
              senderName: fixtureUser.displayName,
              senderAvatarUrl: fixtureUser.avatarUrl,
              messageType: 'text',
            },
          ])}`,
        );
        return;
      }

      if (event === 'pomodoro:start') {
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
        }
        ws.send(
          `42${JSON.stringify([
            'pomodoro:sync',
            {
              roomId: payload.roomId,
              cycleType: payload.cycleType || 'focus',
              status: 'running',
              endsAt: Date.now() + 25 * 60 * 1000,
              remainingMs: null,
            },
          ])}`,
        );
        return;
      }

      if (ackId) {
        ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
      }
    });
  });

  return {
    emit(event: string, payload: unknown) {
      const frame = `42${JSON.stringify([event, payload])}`;
      for (const ws of activeSockets) {
        try {
          ws.send(frame);
        } catch {
          activeSockets.delete(ws);
        }
      }
    },
  };
}

function makeParticipants(count: number) {
  const statuses = ['coding', 'reading', 'stuck'] as const;
  return Array.from({ length: count }, (_, i) => ({
    ...fixtureParticipant,
    socketId: `sock-p-${i + 1}`,
    userId: `user-p-${i + 1}`,
    username: `learner${i + 1}`,
    displayName: i === 0 ? 'Maya Chen' : `Learner ${i + 1}`,
    headline: `CS Track #${i + 1}`,
    isMicOn: i % 2 === 0,
    isCameraOn: false,
    status: statuses[i % statuses.length],
  }));
}

function makeMessages(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `msg-bulk-${i + 1}`,
    body: `Study note #${i + 1}: reviewing graph traversal invariants and complexity bounds.`,
    messageType: 'text' as const,
    createdAt: `2026-12-20T10:${String(i % 60).padStart(2, '0')}:00.000Z`,
    senderUserId: i % 2 === 0 ? fixtureOtherUser.id : fixtureUser.id,
    senderName: i % 2 === 0 ? fixtureOtherUser.displayName : fixtureUser.displayName,
    senderAvatarUrl: i % 2 === 0 ? fixtureOtherUser.avatarUrl : fixtureUser.avatarUrl,
  }));
}

async function enterDefaultRoom(page: Page) {
  await page.goto('/rooms');
  await expect(page.getByRole('button', { name: 'Join room', exact: true })).toBeVisible();
  await joinFromLobby(page);
  await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
  await waitForPageReady(page);
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    scrollWidth,
    `${label}: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`,
  ).toBeLessThanOrEqual(innerWidth);
}

async function assertTypeRadiusGradientsBlur(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const fontSizes = new Set<number>();
    const smallTexts: string[] = [];
    const radii = new Set<number>();
    const unmarkedGradients: string[] = [];
    const nonMarkGradients: string[] = [];
    const bgClipText: string[] = [];
    const blurEls: string[] = [];

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let node: Node | null = walker.currentNode;
    while (node) {
      const el = node as HTMLElement;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const hidden =
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity) === 0 ||
        rect.width === 0 ||
        rect.height === 0 ||
        el.classList.contains('sr-only');

      if (!hidden) {
        let hasDirectText = false;
        for (const child of Array.from(el.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE && (child.textContent || '').trim().length > 0) {
            hasDirectText = true;
            break;
          }
        }
        if (hasDirectText) {
          const fs = Math.round(parseFloat(style.fontSize) * 10) / 10;
          fontSizes.add(fs);
          if (fs < 12) {
            smallTexts.push(`${fs}px: "${(el.textContent || '').trim().slice(0, 40)}"`);
          }
        }

        const hasBg =
          style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
        const hasBorder = parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none';
        if (hasBg || hasBorder) {
          const r = Math.round(parseFloat(style.borderTopLeftRadius));
          const minDim = Math.min(rect.width, rect.height);
          const isFull = r >= 999 || (minDim > 0 && r >= Math.floor(minDim / 2));
          if (r > 0 && !isFull) {
            radii.add(r);
          }
        }

        if (style.backgroundImage && style.backgroundImage.includes('gradient')) {
          const holder = el.closest('[data-gradient]');
          if (!holder) {
            unmarkedGradients.push(el.outerHTML.slice(0, 120));
          } else {
            const name = holder.getAttribute('data-gradient') || 'unknown';
            if (name !== 'mark') {
              nonMarkGradients.push(name);
            }
          }
        }

        const clip = style.backgroundClip || style.webkitBackgroundClip;
        if (clip === 'text') {
          bgClipText.push(el.outerHTML.slice(0, 120));
        }

        if (style.backdropFilter && style.backdropFilter !== 'none') {
          blurEls.push(`backdrop-filter:${style.backdropFilter} on ${el.outerHTML.slice(0, 100)}`);
        }
        if (style.filter && style.filter.includes('blur')) {
          blurEls.push(`filter:${style.filter} on ${el.outerHTML.slice(0, 100)}`);
        }
      }
      node = walker.nextNode();
    }

    return {
      fontSizes: Array.from(fontSizes).sort((a, b) => a - b),
      smallTexts,
      radii: Array.from(radii).sort((a, b) => a - b),
      unmarkedGradients,
      nonMarkGradients,
      bgClipText,
      blurEls,
    };
  });

  expect(result.smallTexts, `${label}: text under 12px`).toEqual([]);
  expect(
    result.fontSizes.length,
    `${label}: too many font sizes (${result.fontSizes.join(', ')})`,
  ).toBeLessThanOrEqual(6);
  expect(
    result.radii.length,
    `${label}: too many non-full radii (${result.radii.join(', ')})`,
  ).toBeLessThanOrEqual(3);
  expect(result.unmarkedGradients, `${label}: gradient outside [data-gradient]`).toEqual([]);
  expect(result.nonMarkGradients, `${label}: non-mark gradient found`).toEqual([]);
  expect(result.bgClipText, `${label}: background-clip: text found`).toEqual([]);
  expect(result.blurEls, `${label}: blur or backdrop-filter found`).toEqual([]);
}

async function assertNoAxeViolations(page: Page, exclude: string[] = ['video']) {
  await waitForPageReady(page);
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  for (const selector of exclude) {
    builder = builder.exclude(selector);
  }
  const results = await builder.analyze();
  expect(
    results.violations,
    results.violations
      .map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`)
      .join('\n'),
  ).toEqual([]);
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

test.describe('Spec 031c: Study Room layout, look, and accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await authenticateMock(page);
  });

  test('composer stays inside viewport and page does not scroll with 100 messages at all 5 sizes, on focus and send', async ({
    page,
  }) => {
    await installCustomFakeSocket(page, { phase: 'DISCUSSION' });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, {
      ...fixtureJoinResponse,
      messages: makeMessages(100),
    });

    const viewports = [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ];

    await page.setViewportSize(viewports[0]);
    await enterDefaultRoom(page);
    await expect(page.getByText('Study note #100:')).toBeVisible();

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await waitForPageReady(page);

      if (vp.width < 1024) {
        const chatTab = page.locator('nav[aria-label="Study room views"] button', {
          hasText: /^Chat$/i,
        });
        await expect(chatTab).toBeVisible();
        await chatTab.click();
      }

      const input = page.locator('#room-chat-input');
      const sendBtn = page.getByRole('button', { name: /Send message/i });
      await expect(input).toBeVisible();
      await expect(sendBtn).toBeVisible();

      const scrollState = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        scrollY: window.scrollY,
      }));
      expect(
        scrollState.scrollHeight,
        `${vp.width}x${vp.height}: page must not scroll vertically`,
      ).toBeLessThanOrEqual(scrollState.innerHeight + 1);
      expect(scrollState.scrollY, `${vp.width}x${vp.height}: scrollY must be 0`).toBe(0);

      const inputBoxBefore = await input.boundingBox();
      const sendBoxBefore = await sendBtn.boundingBox();
      expect(inputBoxBefore).not.toBeNull();
      expect(sendBoxBefore).not.toBeNull();
      expect(inputBoxBefore!.y).toBeGreaterThanOrEqual(0);
      expect(inputBoxBefore!.y + inputBoxBefore!.height).toBeLessThanOrEqual(vp.height + 1);
      expect(sendBoxBefore!.y + sendBoxBefore!.height).toBeLessThanOrEqual(vp.height + 1);

      await input.focus();
      const scrollAfterFocus = await page.evaluate(() => window.scrollY);
      expect(scrollAfterFocus, `${vp.width}x${vp.height}: focus moved page scroll`).toBe(0);
      const inputBoxAfterFocus = await input.boundingBox();
      expect(Math.abs(inputBoxAfterFocus!.y - inputBoxBefore!.y)).toBeLessThanOrEqual(2);

      const sentText = `Ping from ${vp.width}x${vp.height}`;
      await input.fill(sentText);
      await input.press('Enter');
      await expect(page.getByText(sentText)).toBeVisible();

      const scrollAfterSend = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        scrollY: window.scrollY,
      }));
      expect(scrollAfterSend.scrollHeight).toBeLessThanOrEqual(scrollAfterSend.innerHeight + 1);
      expect(scrollAfterSend.scrollY).toBe(0);
      const inputBoxAfterSend = await input.boundingBox();
      expect(inputBoxAfterSend!.y + inputBoxAfterSend!.height).toBeLessThanOrEqual(vp.height + 1);
    }
  });

  test('pane widths at 1440/1280/1024, head <= 136 at 1440, single pane + switch under 1024, pane >= 420 at 375x812', async ({
    page,
  }) => {
    await installCustomFakeSocket(page, { phase: 'DISCUSSION' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterDefaultRoom(page);

    const peoplePane = page.locator('aside', { hasText: 'Participants' }).first();
    const videoPane = page.locator('section[aria-label="Room video and insights"]');
    const chatPane = page.locator('aside', { hasText: 'Live Chat' }).first();

    // 1440: People 240, Video 1fr, Chat 344; head <= 136
    const p1440 = await peoplePane.boundingBox();
    const v1440 = await videoPane.boundingBox();
    const c1440 = await chatPane.boundingBox();
    const main1440 = await page.locator('[role="main"]').boundingBox();
    expect(p1440!.width).toBeGreaterThanOrEqual(236);
    expect(p1440!.width).toBeLessThanOrEqual(244);
    expect(c1440!.width).toBeGreaterThanOrEqual(340);
    expect(c1440!.width).toBeLessThanOrEqual(348);
    expect(v1440!.width).toBeGreaterThanOrEqual(216);
    const headHeight1440 = v1440!.y - main1440!.y;
    expect(headHeight1440, `1440 head height=${headHeight1440}`).toBeLessThanOrEqual(136);

    // 1280: People 240, Video 1fr, Chat 344
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForPageReady(page);
    const p1280 = await peoplePane.boundingBox();
    const v1280 = await videoPane.boundingBox();
    const c1280 = await chatPane.boundingBox();
    expect(p1280!.width).toBeGreaterThanOrEqual(236);
    expect(p1280!.width).toBeLessThanOrEqual(244);
    expect(c1280!.width).toBeGreaterThanOrEqual(340);
    expect(c1280!.width).toBeLessThanOrEqual(348);
    expect(v1280!.width).toBeGreaterThanOrEqual(216);

    // 1024: People 216, Video 1fr, Chat 320
    await page.setViewportSize({ width: 1024, height: 768 });
    await waitForPageReady(page);
    const p1024 = await peoplePane.boundingBox();
    const v1024 = await videoPane.boundingBox();
    const c1024 = await chatPane.boundingBox();
    expect(p1024!.width).toBeGreaterThanOrEqual(212);
    expect(p1024!.width).toBeLessThanOrEqual(220);
    expect(c1024!.width).toBeGreaterThanOrEqual(316);
    expect(c1024!.width).toBeLessThanOrEqual(324);
    expect(v1024!.width).toBeGreaterThanOrEqual(216);

    // Under 1024 (768 and 375): exactly one pane visible at a time and switch works
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await waitForPageReady(page);

      const switchNav = page.locator('nav[aria-label="Study room views"]');
      await expect(switchNav).toBeVisible();

      // Default Video pane
      await expect(videoPane).toBeVisible();
      await expect(peoplePane).toBeHidden();
      await expect(chatPane).toBeHidden();
      if (vp.width === 375) {
        const vb = await videoPane.boundingBox();
        expect(vb!.height, `375x812 video pane height=${vb!.height}`).toBeGreaterThanOrEqual(420);
      }

      // Switch to People
      await switchNav.getByRole('button', { name: /^People$/i }).click();
      await expect(peoplePane).toBeVisible();
      await expect(videoPane).toBeHidden();
      await expect(chatPane).toBeHidden();
      if (vp.width === 375) {
        const pb = await peoplePane.boundingBox();
        expect(pb!.height, `375x812 people pane height=${pb!.height}`).toBeGreaterThanOrEqual(420);
      }

      // Switch to Chat
      await switchNav.getByRole('button', { name: /^Chat$/i }).click();
      await expect(chatPane).toBeVisible();
      await expect(videoPane).toBeHidden();
      await expect(peoplePane).toBeHidden();
      if (vp.width === 375) {
        const cb = await chatPane.boundingBox();
        expect(cb!.height, `375x812 chat pane height=${cb!.height}`).toBeGreaterThanOrEqual(420);
      }

      // Back to Video
      await switchNav.getByRole('button', { name: /^Video$/i }).click();
      await expect(videoPane).toBeVisible();
    }
  });

  test('video tiles have equal size (>= 200px wide) and 16px gap for 1, 2, 5 and 9 people', async ({
    page,
  }) => {
    for (const totalPeople of [1, 2, 5, 9]) {
      const remoteParticipants = makeParticipants(totalPeople - 1);
      await installCustomFakeSocket(page, {
        participants: remoteParticipants,
        phase: 'DISCUSSION',
      });
      await page.setViewportSize({ width: 1440, height: 900 });
      await enterDefaultRoom(page);

      const tiles = page.locator('[data-slot="video-tile"]');
      await expect(tiles).toHaveCount(totalPeople);

      const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (let i = 0; i < totalPeople; i++) {
        const b = await tiles.nth(i).boundingBox();
        expect(b, `totalPeople=${totalPeople} tile ${i} missing box`).not.toBeNull();
        expect(b!.width, `totalPeople=${totalPeople} tile ${i} width < 200`).toBeGreaterThanOrEqual(
          200,
        );
        boxes.push(b!);
      }

      if (totalPeople === 1) {
        expect(boxes[0].width).toBeLessThanOrEqual(642);
      } else {
        for (let i = 1; i < boxes.length; i++) {
          expect(
            Math.abs(boxes[i].width - boxes[0].width),
            `totalPeople=${totalPeople}: tile ${i} width differs from tile 0`,
          ).toBeLessThanOrEqual(2);
          expect(
            Math.abs(boxes[i].height - boxes[0].height),
            `totalPeople=${totalPeople}: tile ${i} height differs from tile 0`,
          ).toBeLessThanOrEqual(2);
        }

        // Check horizontal and vertical gaps are 16px
        const sameRowRight = boxes.find(
          (b) => Math.abs(b.y - boxes[0].y) <= 2 && b.x > boxes[0].x,
        );
        if (sameRowRight) {
          const hGap = Math.round(sameRowRight.x - (boxes[0].x + boxes[0].width));
          expect(hGap, `totalPeople=${totalPeople}: horizontal gap=${hGap}`).toBeGreaterThanOrEqual(
            15,
          );
          expect(hGap, `totalPeople=${totalPeople}: horizontal gap=${hGap}`).toBeLessThanOrEqual(
            17,
          );
        }

        const nextRowBelow = boxes.find(
          (b) => Math.abs(b.x - boxes[0].x) <= 2 && b.y > boxes[0].y,
        );
        if (nextRowBelow) {
          const vGap = Math.round(nextRowBelow.y - (boxes[0].y + boxes[0].height));
          expect(vGap, `totalPeople=${totalPeople}: vertical gap=${vGap}`).toBeGreaterThanOrEqual(
            15,
          );
          expect(vGap, `totalPeople=${totalPeople}: vertical gap=${vGap}`).toBeLessThanOrEqual(17);
        }
      }
    }
  });

  test('avatars stay square with 40-char name; 200-char link and 1000-char message stay inside bubbles', async ({
    page,
  }) => {
    const fortyCharName = 'AlexandriaBartholomewChristophersmithson'; // 40 chars
    const link200 = `https://docs.example.org/algorithms/graphs/${'shortest-path-benchmark-segment/'.repeat(5)}end`;
    const msg1000 = 'This is a long collaborative study explanation covering graph invariants, priority queues, and amortized analysis. '.repeat(
      9,
    );

    await installCustomFakeSocket(page, {
      phase: 'DISCUSSION',
      participants: [
        {
          ...fixtureParticipant,
          displayName: fortyCharName,
        },
      ],
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, {
      ...fixtureJoinResponse,
      messages: [
        {
          id: 'msg-link',
          body: link200,
          messageType: 'text',
          createdAt: '2026-12-20T10:05:00.000Z',
          senderUserId: fixtureOtherUser.id,
          senderName: fortyCharName,
          senderAvatarUrl: fixtureOtherUser.avatarUrl,
        },
        {
          id: 'msg-1000',
          body: msg1000,
          messageType: 'text',
          createdAt: '2026-12-20T10:06:00.000Z',
          senderUserId: fixtureUser.id,
          senderName: fixtureUser.displayName,
          senderAvatarUrl: fixtureUser.avatarUrl,
        },
      ],
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await enterDefaultRoom(page);

    const peoplePane = page.locator('aside', { hasText: 'Participants' }).first();
    const avatarImgs = peoplePane.locator('img');
    const avatarCount = await avatarImgs.count();
    expect(avatarCount).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < avatarCount; i++) {
      const box = await avatarImgs.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1);
      expect(box!.width).toBeGreaterThanOrEqual(38);
    }

    const chatPane = page.locator('aside', { hasText: 'Live Chat' }).first();
    const chatBox = await chatPane.boundingBox();
    expect(chatBox).not.toBeNull();

    for (const needle of [link200.slice(0, 40), msg1000.slice(0, 40)]) {
      const bubble = chatPane.getByText(needle).first();
      await expect(bubble).toBeVisible();
      const metrics = await bubble.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return {
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          right: rect.right,
        };
      });
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
      expect(metrics.right).toBeLessThanOrEqual(chatBox!.x + chatBox!.width + 1);
    }
  });

  test('Pomodoro menu stays inside content area at 1440 and 375; two toasts do not cover title, Leave, or composer', async ({
    page,
  }) => {
    const socket = await installCustomFakeSocket(page, { phase: 'DISCUSSION' });

    // Pomodoro menu bounds at 1440 and 375
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterDefaultRoom(page);
    socket.emit('achievement:unlocked', {
      code: 'FIRST_ROOM',
      name: 'First Room',
      description: 'Joined your first study room.',
      rarity: 'common',
    });
    await expect(page.getByText('First Room')).toBeVisible();

    await page.getByTitle('Start Pomodoro').click();
    const menu1440 = page.getByRole('menu');
    await expect(menu1440).toBeVisible();
    const menuBox1440 = await menu1440.boundingBox();
    expect(menuBox1440!.x).toBeGreaterThanOrEqual(88);
    expect(menuBox1440!.x + menuBox1440!.width).toBeLessThanOrEqual(1440);
    expect(menuBox1440!.y).toBeGreaterThanOrEqual(64);
    expect(menuBox1440!.y + menuBox1440!.height).toBeLessThanOrEqual(900);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 375, height: 812 });
    await waitForPageReady(page);
    await page.getByTitle('Start Pomodoro').click();
    const menu375 = page.getByRole('menu');
    await expect(menu375).toBeVisible();
    const menuBox375 = await menu375.boundingBox();
    expect(menuBox375!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox375!.x + menuBox375!.width).toBeLessThanOrEqual(375);
    expect(menuBox375!.y).toBeGreaterThanOrEqual(0);
    expect(menuBox375!.y + menuBox375!.height).toBeLessThanOrEqual(812);
    await page.keyboard.press('Escape');

    // Trigger second toast by leaving and rejoining
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page).toHaveURL(/\/sessions\/session-1\/summary$/);
    await page.getByRole('button', { name: /Back to rooms/i }).click();
    await expect(page.getByRole('button', { name: 'Join room', exact: true })).toBeVisible();
    await joinFromLobby(page);
    await expect(page.getByText('Live Chat')).toBeVisible();
    socket.emit('achievement:unlocked', {
      code: 'FOCUS_MASTER',
      name: 'Focus Master',
      description: 'Completed a second focus entry.',
      rarity: 'rare',
    });
    await expect(page.getByText('Focus Master')).toBeVisible();
    const toasts = page.locator('[data-sonner-toast]');
    await expect(toasts).toHaveCount(2);

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await waitForPageReady(page);
      if (vp.width < 1024) {
        await page
          .locator('nav[aria-label="Study room views"] button', { hasText: /^Chat$/i })
          .click();
        await expect(page.locator('#room-chat-input')).toBeVisible();
      }

      const titleBox = await page
        .getByRole('heading', { name: fixturePublicRoom.title })
        .first()
        .boundingBox();
      const leaveBox = await page.getByRole('button', { name: /^Leave$/i }).boundingBox();
      const composerBox = await page.locator('#room-chat-input').boundingBox();

      for (let i = 0; i < 2; i++) {
        const tb = await toasts.nth(i).boundingBox();
        expect(tb).not.toBeNull();
        expect(
          boxesOverlap(tb!, titleBox!),
          `${vp.width}: toast ${i} overlaps room title`,
        ).toBe(false);
        expect(
          boxesOverlap(tb!, leaveBox!),
          `${vp.width}: toast ${i} overlaps Leave button`,
        ).toBe(false);
        expect(
          boxesOverlap(tb!, composerBox!),
          `${vp.width}: toast ${i} overlaps chat composer`,
        ).toBe(false);
      }
    }
  });

  test('targets >= 44x44 at 375; reactions >= 32x32 at 1440 and non-overlapping', async ({
    page,
  }) => {
    await installCustomFakeSocket(page, { phase: 'DISCUSSION' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterDefaultRoom(page);

    const chatPane = page.locator('aside', { hasText: 'Live Chat' }).first();
    const reactionButtons = chatPane.locator('button', { hasText: /👍|🤯|❓/ }).filter({
      hasNotText: /understand|Question|Help/i,
    });
    const rCount = await reactionButtons.count();
    expect(rCount).toBeGreaterThanOrEqual(3);

    const rBoxes: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (let i = 0; i < rCount; i++) {
      const b = await reactionButtons.nth(i).boundingBox();
      expect(b).not.toBeNull();
      expect(b!.width, `1440 reaction ${i} width < 32`).toBeGreaterThanOrEqual(31.5);
      expect(b!.height, `1440 reaction ${i} height < 32`).toBeGreaterThanOrEqual(31.5);
      rBoxes.push(b!);
    }
    for (let i = 0; i < rBoxes.length; i++) {
      for (let j = i + 1; j < rBoxes.length; j++) {
        expect(
          boxesOverlap(rBoxes[i], rBoxes[j]),
          `1440 reaction buttons ${i} and ${j} overlap`,
        ).toBe(false);
      }
    }

    // Check 375x812 target sizes across all 3 panes
    await page.setViewportSize({ width: 375, height: 812 });
    await waitForPageReady(page);

    for (const tabName of ['Video', 'People', 'Chat'] as const) {
      await page
        .locator('nav[aria-label="Study room views"] button', {
          hasText: new RegExp(`^${tabName}$`, 'i'),
        })
        .click();
      await waitForPageReady(page);

      const smallTargets = await page.evaluate(() => {
        const bad: string[] = [];
        const els = Array.from(
          document.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select'),
        );
        for (const el of els) {
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            parseFloat(style.opacity) === 0 ||
            rect.width === 0 ||
            rect.height === 0 ||
            el.classList.contains('sr-only')
          ) {
            continue;
          }
          if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') {
            const label = el.closest('label');
            const lr = label ? label.getBoundingClientRect() : rect;
            if (lr.width < 43.5 || lr.height < 43.5) {
              bad.push(`checkbox label ${Math.round(lr.width)}x${Math.round(lr.height)}`);
            }
            continue;
          }
          if (rect.width < 43.5 || rect.height < 43.5) {
            bad.push(
              `${el.tagName} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}" ${Math.round(rect.width)}x${Math.round(rect.height)}`,
            );
          }
        }
        return bad;
      });
      expect(smallTargets, `375 ${tabName} pane targets under 44x44`).toEqual([]);
    }
  });

  test('lobby: single primary button, exact DOM order, and style/overflow checks for new, long, many, join, room', async ({
    page,
  }) => {
    await installCustomFakeSocket(page, { phase: 'DISCUSSION' });

    // Default lobby with continue + public + create + history
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/rooms');
    await expect(page.getByText('Continue where you left off')).toBeVisible();
    await waitForPageReady(page);

    // Exactly one primary button
    const primaryCount = await page.evaluate(() => {
      return Array.from(
        document.querySelectorAll<HTMLElement>('[data-slot="button"][data-variant="default"]'),
      ).filter((el) => {
        const s = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      }).length;
    });
    expect(primaryCount, 'Lobby must have exactly 1 visible primary button').toBe(1);

    // DOM order: continue -> public rooms -> create form -> history
    const domOrderOk = await page.evaluate(() => {
      const findByText = (text: string) => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let n: Node | null = walker.nextNode();
        while (n) {
          if ((n.textContent || '').includes(text)) return n.parentElement;
          n = walker.nextNode();
        }
        return null;
      };
      const cont = findByText('Continue where you left off');
      const pub = findByText('Open study rooms');
      const create = findByText('Create a new room');
      const hist = findByText('Jump back into recent rooms');
      if (!cont || !pub || !create || !hist) return { ok: false, reason: 'missing section' };
      const follows = (a: Element, b: Element) =>
        Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return {
        ok: follows(cont, pub) && follows(pub, create) && follows(create, hist),
        reason: 'order mismatch',
      };
    });
    expect(domOrderOk.ok, domOrderOk.reason).toBe(true);

    // Check lobby new, long, many across widths
    const scenarios = [
      {
        name: 'lobby-new',
        setup: async () => {
          await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
            ok: true,
            publicRooms: [],
            history: [],
          });
          await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, {
            ok: true,
            room: null,
          });
        },
        url: '/rooms',
      },
      {
        name: 'lobby-long',
        setup: async () => {
          const longTitle = 'DistributedConsensusRaftPaxosStudySprintAlgorithms'.repeat(3) + '1234567890';
          await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
            ok: true,
            publicRooms: [{ ...fixturePublicRoom, title: longTitle }],
            history: [{ ...fixtureHistoryRoom, title: longTitle }],
          });
          await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, {
            ok: true,
            room: { ...fixtureLastSession.room, title: longTitle },
          });
        },
        url: '/rooms',
      },
      {
        name: 'lobby-many',
        setup: async () => {
          const publicRooms = Array.from({ length: 30 }, (_, i) => ({
            ...fixturePublicRoom,
            id: `pub-${i + 1}`,
            title: `Public Study Room #${i + 1}`,
          }));
          const history = Array.from({ length: 10 }, (_, i) => ({
            ...fixtureHistoryRoom,
            id: `hist-${i + 1}`,
            title: `Past Study Room #${i + 1}`,
            status: i % 3 === 0 ? 'closed' : 'active',
          }));
          await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
            ok: true,
            publicRooms,
            history,
          });
          await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, fixtureLastSession);
        },
        url: '/rooms',
      },
      {
        name: 'join',
        setup: async () => {},
        url: '/rooms/room-1',
      },
    ];

    for (const sc of scenarios) {
      await sc.setup();
      for (const vp of [
        { width: 1440, height: 900 },
        { width: 768, height: 1024 },
        { width: 375, height: 812 },
      ]) {
        await page.setViewportSize(vp);
        await page.goto(sc.url);
        await waitForPageReady(page);
        await assertNoHorizontalOverflow(page, `${sc.name}@${vp.width}`);
        await assertTypeRadiusGradientsBlur(page, `${sc.name}@${vp.width}`);
      }
    }

    // Room style/overflow checks
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, fixtureLobby);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterDefaultRoom(page);
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await waitForPageReady(page);
      await assertNoHorizontalOverflow(page, `room@${vp.width}`);
      await assertTypeRadiusGradientsBlur(page, `room@${vp.width}`);
    }
  });

  test('axe clean: lobby new & many, join error, room phases, locked chat, running & paused timer, each pane at 375', async ({
    page,
  }) => {
    // 1. Lobby new
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
      ok: true,
      publicRooms: [],
      history: [],
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, {
      ok: true,
      room: null,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/rooms');
    await expect(page.getByText(/No public rooms right now/i)).toBeVisible();
    await assertNoAxeViolations(page, []);

    // 2. Lobby many
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
      ok: true,
      publicRooms: Array.from({ length: 10 }, (_, i) => ({
        ...fixturePublicRoom,
        id: `m-${i}`,
        title: `Study Room ${i + 1}`,
      })),
      history: [fixtureHistoryRoom],
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, fixtureLastSession);
    await page.goto('/rooms');
    await expect(page.getByText('Study Room 1', { exact: true })).toBeVisible();
    await assertNoAxeViolations(page, []);

    // 3. Join with error
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 500, {
      ok: false,
      message: 'Room is currently full.',
    });
    await page.goto('/rooms/room-1');
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await assertNoAxeViolations(page, []);

    // Restore normal join and lobby
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, fixtureJoinResponse);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, fixtureLobby);

    // 4. Room in each phase (PROBLEM = locked chat, DISCUSSION, SOLUTION) + running & paused timer
    for (const cfg of [
      { phase: 'PROBLEM' as const, pomodoroState: null },
      {
        phase: 'DISCUSSION' as const,
        pomodoroState: {
          roomId: 'room-1',
          cycleType: 'focus' as const,
          status: 'running' as const,
          endsAt: Date.now() + 20 * 60 * 1000,
          remainingMs: null,
        },
      },
      {
        phase: 'SOLUTION' as const,
        pomodoroState: {
          roomId: 'room-1',
          cycleType: 'short_break' as const,
          status: 'paused' as const,
          endsAt: null,
          remainingMs: 3 * 60 * 1000,
        },
      },
    ]) {
      await installCustomFakeSocket(page, cfg);
      await page.setViewportSize({ width: 1440, height: 900 });
      await enterDefaultRoom(page);
      await assertNoAxeViolations(page);
    }

    // 5. Each pane at 375
    await page.setViewportSize({ width: 375, height: 812 });
    await waitForPageReady(page);
    for (const tab of ['Video', 'People', 'Chat'] as const) {
      await page
        .locator('nav[aria-label="Study room views"] button', {
          hasText: new RegExp(`^${tab}$`, 'i'),
        })
        .click();
      await assertNoAxeViolations(page);
    }
  });
});
