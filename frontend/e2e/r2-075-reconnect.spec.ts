import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import type { Question, RoomSnapshot } from '@nexus/contracts';
import { joinFromLobby } from './helpers/entry';
import { installMockApi } from './helpers/mock-api';
import {
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../tests/helpers/fixtures';

const PACKET_RE = /^42(\d*)(\[[\s\S]*\])$/;

interface ReconnectSocketController {
  dropRoom: () => void;
  restoreRoom: (nextSessionId: string, nextQuestions: Question[]) => void;
  getRoomJoinCount: () => number;
}

async function installReconnectSocketIo(
  page: Page,
  initialSessionId: string,
  initialQuestions: Question[],
): Promise<ReconnectSocketController> {
  let droppedRoom = false;
  let roomJoinCount = 0;
  let socketSeq = 0;
  let currentSessionId = initialSessionId;
  let currentQuestions = initialQuestions.map((q) => ({ ...q }));

  const activeSockets = new Set<WebSocketRoute>();
  const socketKinds = new Map<WebSocketRoute, 'live' | 'room'>();
  const socketNsSids = new Map<WebSocketRoute, string>();

  await page.routeWebSocket(/socket\.io/, (ws) => {
    const hasOpenLive = Array.from(socketKinds.values()).includes('live');
    if (hasOpenLive && droppedRoom) {
      ws.close();
      return;
    }

    socketSeq += 1;
    const mySeq = socketSeq;
    const nsSid = `e2e-reconnect-ns-${mySeq}`;
    const initialKind: 'live' | 'room' = hasOpenLive ? 'room' : 'live';

    activeSockets.add(ws);
    socketKinds.set(ws, initialKind);
    socketNsSids.set(ws, nsSid);

    ws.onClose(() => {
      activeSockets.delete(ws);
      socketKinds.delete(ws);
      socketNsSids.delete(ws);
    });

    ws.send(
      `0{"sid":"e2e-reconnect-sid-${mySeq}","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}`,
    );

    ws.onMessage((raw) => {
      if (socketKinds.get(ws) === 'room' && droppedRoom) return;
      const msg = typeof raw === 'string' ? raw : raw.toString('utf8');

      if (msg === '2') {
        ws.send('3');
        return;
      }
      if (msg.startsWith('40')) {
        ws.send(`40{"sid":"${nsSid}"}`);
        return;
      }

      const match = PACKET_RE.exec(msg);
      if (!match) return;
      const [, ackId, jsonStr] = match;

      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonStr);
      } catch {
        return;
      }
      if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') return;
      const [event, payload = {}] = parsed as [string, Record<string, unknown>];

      if (event === 'room:join') {
        socketKinds.set(ws, 'room');
        roomJoinCount += 1;
        const snapshot: RoomSnapshot = {
          roomId: (payload.roomId as string) || fixtureSnapshot.roomId,
          sessionId: currentSessionId,
          isLurker: false,
          phase: 'DISCUSSION',
          timer: null,
          groupId: null,
          controllerUserId: fixtureUser.id,
          viewerCount: 0,
          previewEnabled: true,
          previewRevision: 0,
          previewPending: false,
          goals: [],
          questions: currentQuestions.map((q) => ({ ...q })),
          myQuestions: { askedIds: [], votedIds: [] },
          serverTime: Date.now(),
          participants: fixtureSnapshot.participants.map((p) =>
            p.socketId === fixtureSelfLiveParticipant.socketId
              ? { ...p, socketId: nsSid }
              : { ...p },
          ),
          messages: [],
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
    dropRoom() {
      droppedRoom = true;
      for (const ws of [...activeSockets]) {
        if (socketKinds.get(ws) !== 'room') continue;
        activeSockets.delete(ws);
        socketKinds.delete(ws);
        socketNsSids.delete(ws);
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    },
    restoreRoom(nextSessionId: string, nextQuestions: Question[]) {
      currentSessionId = nextSessionId;
      currentQuestions = nextQuestions.map((q) => ({ ...q }));
      droppedRoom = false;
    },
    getRoomJoinCount() {
      return roomJoinCount;
    },
  };
}

function makeQuestion(id: string, body: string): Question {
  return {
    id,
    body,
    isAnonymous: false,
    author: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: fixtureOtherUser.avatarUrl,
    },
    createdAt: '2026-12-20T10:05:00.000Z',
    voteCount: 2,
    answerCount: 0,
    acceptedAnswer: null,
  };
}

test.describe('Spec 075: Reconnect session scoping via ActiveRoomView', () => {
  test('mobile 375x812: preserves bookmarks on same-session reconnect, clears bookmarks and filter on new session even with reused question ID', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);

    const session1Questions: Question[] = [
      makeQuestion('q-reused-id', 'Session 1 question with reused ID'),
      makeQuestion('q-other-1', 'Session 1 second question'),
    ];
    const session2Questions: Question[] = [
      makeQuestion('q-reused-id', 'Session 2 fresh question with same reused ID'),
      makeQuestion('q-other-2', 'Session 2 second question'),
    ];

    const socket = await installReconnectSocketIo(page, 'session-1', session1Questions);

    // Login and enter room via real ActiveRoomView
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    await page.goto('/rooms');
    await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
    await joinFromLobby(page);
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    expect(socket.getRoomJoinCount()).toBe(1);

    // Open mobile Questions view
    const mobileNav = page.getByRole('navigation', { name: 'Study room views' });
    await mobileNav.getByRole('button', { name: /Questions/i }).click();
    const qSection = page.getByRole('region', { name: 'Questions' });

    // Save ask draft + search state, bookmark q-reused-id, and turn on Bookmarked filter
    const askInput = qSection.getByLabel(/Ask a question/i);
    await askInput.fill('Draft kept across reconnect');
    const reusedCard = qSection.locator('[data-question-id="q-reused-id"]');
    await reusedCard.getByRole('button', { name: /^Bookmark question$/i }).click();

    const bookmarkedToggle = qSection.getByRole('button', { name: /^Bookmarked\b.*1$/i });
    await bookmarkedToggle.click();
    await expect(bookmarkedToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(reusedCard).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-other-1"]')).toBeHidden();

    // 1) Ordinary same-session reconnect: drop and restore with SAME sessionId ('session-1')
    socket.dropRoom();
    await expect(page.getByText('Connection lost. Reconnecting...')).toBeVisible();
    socket.restoreRoom('session-1', session1Questions);

    await expect.poll(() => socket.getRoomJoinCount()).toBe(2);
    await expect(page.getByText('Connection lost. Reconnecting...')).toBeHidden();

    // Bookmarks, pressed filter, and ask draft are preserved without remounting
    const sameSessionToggle = qSection.getByRole('button', { name: /^Bookmarked\b.*1$/i });
    await expect(sameSessionToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(
      reusedCard.getByRole('button', { name: /^Remove bookmark for question$/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(qSection.locator('[data-question-id="q-other-1"]')).toBeHidden();
    await expect(askInput).toHaveValue('Draft kept across reconnect');

    // Tab change and back still preserves same-session bookmark
    await mobileNav.getByRole('button', { name: /^Chat$/i }).click();
    await mobileNav.getByRole('button', { name: /Questions/i }).click();
    await expect(sameSessionToggle).toHaveAttribute('aria-pressed', 'true');

    // 2) Changed-session reconnect: drop and restore with NEW sessionId ('session-2') and reused question ID
    socket.dropRoom();
    await expect(page.getByText('Connection lost. Reconnecting...')).toBeVisible();
    socket.restoreRoom('session-2', session2Questions);

    await expect.poll(() => socket.getRoomJoinCount()).toBe(3);
    await expect(
      page.getByText('The last session ended while you were away. You are in a new one.'),
    ).toBeVisible();

    // Bookmarks and bookmarked-only filter reset on new session even though q-reused-id exists
    const resetToggle = qSection.getByRole('button', { name: /^Bookmarked\b.*0$/i });
    await expect(resetToggle).toBeVisible();
    await expect(resetToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(reusedCard).toBeVisible();
    await expect(qSection.locator('[data-question-id="q-other-2"]')).toBeVisible();
    await expect(
      reusedCard.getByRole('button', { name: /^Bookmark question$/i }),
    ).toHaveAttribute('aria-pressed', 'false');
    // Panel was not remounted: ask draft stays intact
    await expect(askInput).toHaveValue('Draft kept across reconnect');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
