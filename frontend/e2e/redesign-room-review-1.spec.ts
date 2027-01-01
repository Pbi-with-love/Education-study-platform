import { E2E_ORIGIN } from './helpers/origin';
import { expect, test, type Page } from '@playwright/test';
import {
  fixtureJoinResponse,
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureSnapshot,
  fixtureUser,
} from '../tests/helpers/fixtures';
import { joinFromLobby, leaveRoomButton } from './helpers/entry';
import { installMockApi } from './helpers/mock-api';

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

function makeMessages(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `msg-r1-${i + 1}`,
    body: `Review message #${i + 1}: checking scroll position.`,
    messageType: 'text' as const,
    createdAt: `2026-12-20T10:${String(i % 60).padStart(2, '0')}:00.000Z`,
    senderUserId: i % 2 === 0 ? fixtureOtherUser.id : fixtureUser.id,
    senderName: i % 2 === 0 ? fixtureOtherUser.displayName : fixtureUser.displayName,
    senderAvatarUrl: i % 2 === 0 ? fixtureOtherUser.avatarUrl : fixtureUser.avatarUrl,
  }));
}

interface SocketControls {
  emit: (event: string, payload: unknown) => void;
}

async function installControlledSocket(
  page: Page,
  opts: {
    phase?: 'PROBLEM' | 'DISCUSSION' | 'SOLUTION';
    pomodoroState?: {
      roomId: string;
      cycleType: 'focus' | 'short_break' | 'long_break';
      status: 'running' | 'paused';
      endsAt: number | null;
      remainingMs: number | null;
    } | null;
  } = {},
): Promise<SocketControls> {
  let activeWs: { send: (data: string) => void } | null = null;

  await page.routeWebSocket(/socket\.io/, (ws) => {
    activeWs = ws;
    ws.send(
      '0{"sid":"e2e-sid-r1","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
    );
    ws.onMessage((raw) => {
      const msg = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (msg === '2') {
        ws.send('3');
        return;
      }
      if (msg.startsWith('40')) {
        ws.send('40{"sid":"e2e-ns-r1"}');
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
      const [event] = parsed as [string, Record<string, unknown>];
      if (event === 'room:join') {
        const snapshot = {
          ...fixtureSnapshot,
          // my entry carries the socket id above, or this tab counts as the older one
          participants: fixtureSnapshot.participants.map((p) =>
            p.userId === fixtureUser.id ? { ...p, socketId: 'e2e-ns-r1' } : p,
          ),
          phase: opts.phase ?? 'DISCUSSION',
          timer: opts.pomodoroState ?? null,
          serverTime: Date.now(),
        };
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true, data: snapshot }])}`);
        }
        return;
      }
      if (ackId) {
        ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
      }
    });
  });

  return {
    emit(event: string, payload: unknown) {
      if (!activeWs) throw new Error('WebSocket not connected');
      activeWs.send(`42${JSON.stringify([event, payload])}`);
    },
  };
}

async function enterRoom(page: Page) {
  await page.goto('/rooms');
  await expect(page.getByRole('button', { name: 'Join room', exact: true })).toBeVisible();
  await joinFromLobby(page);
  await expect(leaveRoomButton(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function assertMessageInsideVisibleList(page: Page, textNeedle: string, label: string) {
  const msg = page.getByText(textNeedle).last();
  await expect(msg, `${label}: message not attached/visible`).toBeVisible();

  await expect
    .poll(
      async () =>
        msg.evaluate((el) => {
          const list = el.closest('.overflow-y-auto');
          if (!list) return { ok: false, reason: 'no scroll container' };
          const lr = list.getBoundingClientRect();
          const mr = el.getBoundingClientRect();
          const ok = lr.height > 0 && mr.top >= lr.top - 1 && mr.bottom <= lr.bottom + 1;
          return {
            ok,
            listTop: Math.round(lr.top),
            listBottom: Math.round(lr.bottom),
            msgTop: Math.round(mr.top),
            msgBottom: Math.round(mr.bottom),
          };
        }),
      { message: `${label}: "${textNeedle}" must lie inside visible chat list bounds` },
    )
    .toMatchObject({ ok: true });
}

test.describe('Spec 031c Review Round 1 fixes', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await authenticateMock(page);
  });

  test('every header button is hittable via elementFromPoint at 375 and 1024 for running/paused focus and short_break', async ({
    page,
  }) => {
    const cases: Array<{
      cycleType: 'focus' | 'short_break';
      status: 'running' | 'paused';
    }> = [
      { cycleType: 'focus', status: 'running' },
      { cycleType: 'focus', status: 'paused' },
      { cycleType: 'short_break', status: 'running' },
      { cycleType: 'short_break', status: 'paused' },
    ];

    for (const tc of cases) {
      await installControlledSocket(page, {
        phase: 'DISCUSSION',
        pomodoroState: {
          roomId: fixturePublicRoom.id,
          cycleType: tc.cycleType,
          status: tc.status,
          endsAt: tc.status === 'running' ? Date.now() + 15 * 60 * 1000 : null,
          remainingMs: tc.status === 'paused' ? 5 * 60 * 1000 : null,
        },
      });

      await page.setViewportSize({ width: 1024, height: 768 });
      await enterRoom(page);
      await expect(page.locator('.font-mono').first()).toBeVisible();

      for (const vp of [
        { width: 1024, height: 768 },
        { width: 375, height: 812 },
      ]) {
        await page.setViewportSize(vp);
        await expect(page.getByRole('button', { name: 'Cancel Pomodoro' })).toBeVisible();

        const roomTitle = page.getByRole('heading', { name: fixturePublicRoom.title, exact: true });
        const header = page.locator('header').filter({ has: roomTitle });
        if (vp.width === 375) {
          await expect(header.getByRole('button', { name: 'Leave room', exact: true })).toBeVisible();
        }
        const failures = await header.evaluate((header) => {
          const main = header.closest('main, [role="main"]');
          if (!main) return ['Room header detached during resize'];
          const controls = Array.from(main.querySelectorAll<HTMLButtonElement>('button'));
          const moreButton = controls.find(
            (button) => button.getAttribute('aria-haspopup') === 'menu' && button.textContent?.trim() === 'More',
          );
          if (!moreButton?.parentElement) return ['Room controls not found'];

          const buttons = new Set([
            ...header.querySelectorAll<HTMLButtonElement>('button'),
            ...moreButton.parentElement.querySelectorAll<HTMLButtonElement>('button'),
            ...controls.filter((button) =>
              ['Pause Pomodoro', 'Resume Pomodoro', 'Cancel Pomodoro'].includes(
                button.getAttribute('aria-label') ?? '',
              ),
            ),
          ]);

          const bad: string[] = [];
          for (const btn of buttons) {
            const r = btn.getBoundingClientRect();
            const style = window.getComputedStyle(btn);
            if (style.display === 'none' || style.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const hit = document.elementFromPoint(cx, cy);
            if (!hit || (hit !== btn && !btn.contains(hit))) {
              const name = btn.getAttribute('aria-label') || btn.textContent?.trim() || 'button';
              const hitDesc = hit
                ? `${hit.tagName}[aria-label="${hit.getAttribute('aria-label') || ''}" text="${(hit.textContent || '').trim().slice(0, 20)}"]`
                : 'null';
              bad.push(`"${name}" at (${Math.round(cx)},${Math.round(cy)}) hit ${hitDesc}`);
            }
          }
          return bad;
        });

        expect(
          failures,
          `${tc.cycleType}/${tc.status} @ ${vp.width}x${vp.height}: obscured header buttons`,
        ).toEqual([]);

        if (vp.width === 375) {
          const videoPane = page.locator('section[aria-label="Room video and insights"]');
          const box = await videoPane.boundingBox();
          expect(
            box!.height,
            `${tc.cycleType}/${tc.status} @ 375x812: pane height < 420`,
          ).toBeGreaterThanOrEqual(420);
        }
      }
    }
  });

  test('chat scrolls to newest message at 1440, 768, 375 on open, on arrival while on Video tab, and on unlock; message area >= 230px at 375', async ({
    page,
  }) => {
    const sock = await installControlledSocket(page, { phase: 'DISCUSSION' });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, {
      ...fixtureJoinResponse,
      messages: makeMessages(100),
    });

    // 1440: newest message (#100) fully inside visible list area on initial load
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterRoom(page);
    await assertMessageInsideVisibleList(page, 'Review message #100:', '1440 initial');

    // 768 and 375: open Chat from Video tab -> #100 inside visible list area; message arrives on Video tab -> visible when Chat opens
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await enterRoom(page);

      const nav = page.locator('nav[aria-label="Study room views"]');
      await nav.getByRole('button', { name: /^Chat$/i }).click();
      await assertMessageInsideVisibleList(page, 'Review message #100:', `${vp.width} open Chat`);

      if (vp.width === 375) {
        const listHeight = await page
          .locator('aside', { hasText: 'Live Chat' })
          .locator('.overflow-y-auto')
          .evaluate((el) => el.getBoundingClientRect().height);
        expect(listHeight, `375x812 chat message area height=${listHeight} < 230`).toBeGreaterThanOrEqual(
          230,
        );
      }

      // Switch to Video tab, push a new message over socket, then open Chat
      await nav.getByRole('button', { name: /^Video$/i }).click();
      await expect(page.locator('section[aria-label="Room video and insights"]')).toBeVisible();

      const liveBody = `Arrived on Video tab at ${vp.width}`;
      sock.emit('chat:new', {
        id: `msg-live-video-${vp.width}`,
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        body: liveBody,
        createdAt: '2026-12-20T10:59:00.000Z',
        senderUserId: fixtureOtherUser.id,
        senderName: fixtureOtherUser.displayName,
        senderAvatarUrl: fixtureOtherUser.avatarUrl,
        messageType: 'text',
      });

      await nav.getByRole('button', { name: /^Chat$/i }).click();
      await assertMessageInsideVisibleList(page, liveBody, `${vp.width} arrived on Video tab`);
    }

    // Lock -> unlock (PROBLEM -> DISCUSSION): newest message stays inside visible list area
    const sockLock = await installControlledSocket(page, { phase: 'PROBLEM' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterRoom(page);
    await expect(page.getByText('Chat opens in the next phase or in a break.').first()).toBeVisible();
    await assertMessageInsideVisibleList(page, 'Review message #100:', '1440 locked');

    sockLock.emit('room:phase:changed', { roomId: fixturePublicRoom.id, phase: 'DISCUSSION' });
    await expect(page.locator('#room-chat-input')).toBeVisible();
    await assertMessageInsideVisibleList(page, 'Review message #100:', '1440 after unlock');
  });

  test('guest phase badge displays "Discussion" with first-letter uppercase on a block-container element', async ({
    page,
  }) => {
    await authenticateMock(page, fixtureOtherUser);
    await installControlledSocket(page, { phase: 'DISCUSSION' });

    await page.setViewportSize({ width: 1440, height: 900 });
    await enterRoom(page);

    const phase = page
      .getByRole('region', { name: 'Room video and insights', exact: true })
      .getByText('DISCUSSION', { exact: true });
    const phaseDisplay = await phase.evaluate((el) => ({
      display: window.getComputedStyle(el).display,
      textTransform: window.getComputedStyle(el).textTransform,
      firstLetterTransform: window.getComputedStyle(el, '::first-letter').textTransform,
    }));

    expect(phaseDisplay).not.toBeNull();
    expect(['block', 'inline-block', 'list-item', 'table-cell', 'table-caption']).toContain(
      phaseDisplay!.display,
    );
    expect(phaseDisplay!.textTransform).toBe('lowercase');
    expect(phaseDisplay!.firstLetterTransform).toBe('uppercase');
  });
});
