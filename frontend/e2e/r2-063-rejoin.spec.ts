import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import {
  fixtureOtherLiveParticipant,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../tests/helpers/fixtures';
import { joinFromLobby } from './helpers/entry';
import { installMockApi } from './helpers/mock-api';

type StudyAvailability = 'focusing' | 'available' | 'need_help' | 'break' | 'away';
interface StudyPresence {
  availability: StudyAvailability;
  activity?: string;
}

interface LiveSocketEntry {
  ws: WebSocketRoute;
  tabId: string;
  nsSid: string;
  roomId: string | null;
  status: 'coding' | 'reading' | 'stuck';
  studyPresence?: StudyPresence;
}

/**
 * Shared mock socket hub enforcing agreed 062 + BE 067 semantics:
 * - When another ready member socket exists for the same room+user, that live entry
 *   takes precedence over both incoming `status` and incoming `studyPresence` (including
 *   absent `studyPresence` after a legacy status-only clear).
 * - When no other live tab exists (solo reconnect), existing 062 behaviour applies:
 *   supplying `studyPresence` restores it in full.
 */
function createShared067Hub() {
  let seq = 0;
  const droppedTabs = new Set<string>();
  const sockets = new Map<WebSocketRoute, LiveSocketEntry>();
  const joinEvents: Array<{ tabId: string; payload: Record<string, unknown> }> = [];

  function liveUserSocketsInRoom(roomId: string): LiveSocketEntry[] {
    return Array.from(sockets.values()).filter(
      (entry) => entry.roomId === roomId && !droppedTabs.has(entry.tabId),
    );
  }

  function buildSelfParticipant(roomId: string, newestSocketId: string): Record<string, unknown> {
    const live = liveUserSocketsInRoom(roomId);
    const latest = live[live.length - 1];
    return {
      ...fixtureSelfLiveParticipant,
      socketId: newestSocketId,
      connected: true,
      status: latest?.status ?? 'reading',
      ...(latest?.studyPresence ? { studyPresence: { ...latest.studyPresence } } : {}),
    };
  }

  function broadcast(roomId: string, event: string, payload: unknown, exclude?: WebSocketRoute) {
    const frame = `42${JSON.stringify([event, payload])}`;
    for (const entry of sockets.values()) {
      if (entry.ws === exclude) continue;
      if (entry.roomId !== roomId || droppedTabs.has(entry.tabId)) continue;
      try {
        entry.ws.send(frame);
      } catch {
        sockets.delete(entry.ws);
      }
    }
  }

  async function attachTab(page: Page, tabId: string) {
    await installMockApi(page);
    await page.routeWebSocket(/socket\.io/, (ws) => {
      if (droppedTabs.has(tabId)) {
        ws.close();
        return;
      }
      seq += 1;
      const nsSid = `tab-${tabId}-ns-${seq}`;
      const entry: LiveSocketEntry = {
        ws,
        tabId,
        nsSid,
        roomId: null,
        status: 'reading',
      };
      sockets.set(ws, entry);
      ws.onClose(() => {
        sockets.delete(ws);
      });
      ws.send(
        `0{"sid":"sid-${seq}","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}`,
      );

      ws.onMessage((raw) => {
        if (droppedTabs.has(tabId)) return;
        const msg = typeof raw === 'string' ? raw : raw.toString('utf8');
        if (msg === '2') {
          ws.send('3');
          return;
        }
        if (msg.startsWith('40')) {
          ws.send(`40{"sid":"${nsSid}"}`);
          return;
        }
        const match = /^42(\d*)(\[[\s\S]*\])$/.exec(msg);
        if (!match) return;
        const [, ackId, jsonStr] = match;
        const [event, payload = {}] = JSON.parse(jsonStr) as [string, Record<string, unknown>];

        if (event === 'room:join') {
          const roomId = String(payload.roomId || fixtureSnapshot.roomId);
          const existingLive = liveUserSocketsInRoom(roomId).filter((s) => s.ws !== ws);
          entry.roomId = roomId;

          if (existingLive.length > 0) {
            // Agreed BE 067 precedence: another ready member socket for the same room+user
            // wins over both incoming `status` and incoming `studyPresence` (including absent studyPresence).
            const donor = existingLive[existingLive.length - 1];
            entry.status = donor.status;
            entry.studyPresence = donor.studyPresence ? { ...donor.studyPresence } : undefined;
          } else if (payload.studyPresence !== undefined) {
            // Solo reconnect/join with 062 semantics: restore incoming studyPresence in full.
            entry.studyPresence = { ...(payload.studyPresence as StudyPresence) };
            entry.status = (payload.status as LiveSocketEntry['status']) ?? 'reading';
          } else {
            entry.status = (payload.status as LiveSocketEntry['status']) ?? 'reading';
            entry.studyPresence = undefined;
          }

          joinEvents.push({ tabId, payload });

          const selfParticipant = buildSelfParticipant(roomId, nsSid);
          const snapshot = {
            ...fixtureSnapshot,
            roomId,
            participants: [selfParticipant, { ...fixtureOtherLiveParticipant }],
            serverTime: Date.now(),
          };
          if (ackId) {
            ws.send(`43${ackId}${JSON.stringify([{ ok: true, data: snapshot }])}`);
          }
          broadcast(roomId, 'participant:updated', { roomId, participant: selfParticipant }, ws);
          return;
        }

        if (event === 'participant:status') {
          const roomId = String(payload.roomId || entry.roomId || fixtureSnapshot.roomId);
          const nextStatus = (payload.status as LiveSocketEntry['status']) ?? 'reading';
          const nextPresence =
            payload.studyPresence !== undefined
              ? { ...(payload.studyPresence as StudyPresence) }
              : undefined;
          for (const live of liveUserSocketsInRoom(roomId)) {
            live.status = nextStatus;
            live.studyPresence = nextPresence ? { ...nextPresence } : undefined;
          }
          if (ackId) {
            ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
          }
          const newest = liveUserSocketsInRoom(roomId).at(-1);
          const selfParticipant = buildSelfParticipant(roomId, newest?.nsSid ?? nsSid);
          broadcast(roomId, 'participant:updated', { roomId, participant: selfParticipant });
          return;
        }

        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
        }
      });
    });
  }

  return {
    attachTab,
    dropTab(tabId: string) {
      droppedTabs.add(tabId);
      for (const [ws, entry] of [...sockets.entries()]) {
        if (entry.tabId === tabId) {
          sockets.delete(ws);
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      }
    },
    restoreTab(tabId: string) {
      droppedTabs.delete(tabId);
    },
    applyLegacyClear(roomId: string, status: 'coding' | 'reading' | 'stuck') {
      const live = liveUserSocketsInRoom(roomId);
      for (const entry of live) {
        entry.status = status;
        entry.studyPresence = undefined;
      }
      const newest = live.at(-1);
      if (newest) {
        const selfParticipant = buildSelfParticipant(roomId, newest.nsSid);
        broadcast(roomId, 'participant:updated', { roomId, participant: selfParticipant });
      }
    },
    getJoinCount(tabId: string) {
      return joinEvents.filter((e) => e.tabId === tabId).length;
    },
  };
}

async function loginAndJoinRoom(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill(fixtureUser.email);
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
  await page.getByRole('button', { name: /Study Room/i }).first().click();
  await expect(page.getByText('Open study rooms')).toBeVisible();
  await joinFromLobby(page);
  await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
}

test.describe('Spec 063: two-tab rejoin presence & solo recovery regression', () => {
  test('two tabs: Tab B clears activity while Tab A is offline -> newer snapshot wins on rejoin without restoring stale activity (including legacy clear)', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const hub = createShared067Hub();

    const pageA = await context.newPage();
    const pageB = await context.newPage();
    await hub.attachTab(pageA, 'A');
    await hub.attachTab(pageB, 'B');

    // 1. Both tabs join the same room
    await loginAndJoinRoom(pageA);
    await loginAndJoinRoom(pageB);
    expect(hub.getJoinCount('A')).toBe(1);
    expect(hub.getJoinCount('B')).toBe(1);

    // 2. Tab A sets availability Available + custom activity 'Anatomy flashcards'
    await pageA.getByRole('button', { name: /^Available$/i }).click();
    await expect(pageA.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await pageA.getByRole('button', { name: /Add activity/i }).click();
    await pageA.getByLabel(/Custom activity/i).fill('Anatomy flashcards');
    await pageA.getByRole('button', { name: /^Share$/i }).click();

    await expect(pageA.getByText('Anatomy flashcards').first()).toBeVisible();
    await expect(pageB.getByText('Anatomy flashcards').first()).toBeVisible();
    await expect(pageB.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // 3. Tab A goes offline while Tab B clears activity
    const joinsBeforeDrop1 = hub.getJoinCount('A');
    hub.dropTab('A');
    await expect(pageA.getByText(/Reconnecting/i).first()).toBeVisible();

    await pageB.getByRole('button', { name: /^Clear$/i }).click();
    await expect(pageB.getByText('Anatomy flashcards')).toHaveCount(0);
    await expect(pageB.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // 4. Tab A reconnects -> wait for actual new room:join + ack + live state
    hub.restoreTab('A');
    await expect.poll(() => hub.getJoinCount('A')).toBeGreaterThan(joinsBeforeDrop1);
    await expect(pageA.getByText(/Reconnecting/i)).toHaveCount(0);

    // Newer live snapshot wins on both tabs; no stale activity restored
    await expect(pageA.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(pageA.getByText('Anatomy flashcards')).toHaveCount(0);
    await expect(pageB.getByText('Anatomy flashcards')).toHaveCount(0);
    await expect(pageB.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // 5. Legacy status-only clear while Tab A is offline -> absent studyPresence wins on rejoin
    const joinsBeforeDrop2 = hub.getJoinCount('A');
    hub.dropTab('A');
    await expect(pageA.getByText(/Reconnecting/i).first()).toBeVisible();

    hub.applyLegacyClear(fixtureSnapshot.roomId, 'reading');
    await expect(pageB.getByRole('button', { name: /^Focusing$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    hub.restoreTab('A');
    await expect.poll(() => hub.getJoinCount('A')).toBeGreaterThan(joinsBeforeDrop2);
    await expect(pageA.getByText(/Reconnecting/i)).toHaveCount(0);
    await expect(pageA.getByRole('button', { name: /^Focusing$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(pageB.getByRole('button', { name: /^Focusing$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await context.close();
  });

  test('solo reconnect: with no other live tab, confirmed availability and activity are recovered after rejoin', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const hub = createShared067Hub();

    const pageA = await context.newPage();
    await hub.attachTab(pageA, 'A');
    await loginAndJoinRoom(pageA);

    await pageA.getByRole('button', { name: /^Taking a break$/i }).click();
    await expect(pageA.getByRole('button', { name: /^Taking a break$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await pageA.getByRole('button', { name: /Add activity/i }).click();
    await pageA.getByLabel(/Custom activity/i).fill('Chapter 4 review');
    await pageA.getByRole('button', { name: /^Share$/i }).click();
    await expect(pageA.getByText('Chapter 4 review').first()).toBeVisible();

    const joinsBeforeSoloDrop = hub.getJoinCount('A');
    hub.dropTab('A');
    await expect(pageA.getByText(/Reconnecting/i).first()).toBeVisible();

    hub.restoreTab('A');
    await expect.poll(() => hub.getJoinCount('A')).toBeGreaterThan(joinsBeforeSoloDrop);
    await expect(pageA.getByText(/Reconnecting/i)).toHaveCount(0);

    await expect(pageA.getByRole('button', { name: /^Taking a break$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(pageA.getByText('Chapter 4 review').first()).toBeVisible();

    await context.close();
  });
});
