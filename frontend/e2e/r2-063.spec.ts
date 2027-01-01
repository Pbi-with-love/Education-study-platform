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

interface PresenceParticipant {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  headline: string | null;
  level: number;
  role: 'host' | 'moderator' | 'member';
  connected: boolean;
  socketId: string | null;
  isMicOn: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  status: 'coding' | 'reading' | 'stuck';
  studyPresence?: StudyPresence;
}

async function installPresenceSocket(page: Page) {
  let dropped = false;
  let failNextStatus = false;
  let socketSeq = 0;
  const activeSockets = new Set<WebSocketRoute>();
  const lastJoinPayloads: Array<Record<string, unknown>> = [];
  const statusPayloads: Array<Record<string, unknown>> = [];

  const participants: PresenceParticipant[] = [
    { ...fixtureSelfLiveParticipant, status: 'reading' },
    { ...fixtureOtherLiveParticipant, status: 'coding' },
  ];

  function broadcast(event: string, payload: unknown) {
    if (dropped) return;
    const frame = `42${JSON.stringify([event, payload])}`;
    for (const ws of activeSockets) {
      try {
        ws.send(frame);
      } catch {
        activeSockets.delete(ws);
      }
    }
  }

  await page.routeWebSocket(/socket\.io/, (ws) => {
    if (dropped) {
      ws.close();
      return;
    }
    socketSeq += 1;
    const nsSid = `e2e-063-${socketSeq}`;
    activeSockets.add(ws);
    ws.onClose(() => activeSockets.delete(ws));
    ws.send(
      `0{"sid":"sid-${socketSeq}","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}`,
    );

    ws.onMessage((raw) => {
      if (dropped) return;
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
        lastJoinPayloads.push(payload);
        const self = participants.find((p) => p.userId === fixtureUser.id);
        if (self && payload.studyPresence) {
          self.studyPresence = payload.studyPresence as StudyPresence;
        }
        const snapshot = {
          ...fixtureSnapshot,
          participants: participants.map((p) =>
            p.userId === fixtureUser.id ? { ...p, socketId: nsSid } : { ...p },
          ),
          serverTime: Date.now(),
        };
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true, data: snapshot }])}`);
        }
        return;
      }

      if (event === 'participant:status') {
        statusPayloads.push(payload);
        if (failNextStatus) {
          failNextStatus = false;
          if (ackId) {
            ws.send(
              `43${ackId}${JSON.stringify([
                { ok: false, code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' },
              ])}`,
            );
          }
          return;
        }
        const self = participants.find((p) => p.userId === fixtureUser.id);
        if (self) {
          self.status = payload.status as PresenceParticipant['status'];
          if (payload.studyPresence) {
            self.studyPresence = payload.studyPresence as StudyPresence;
          } else {
            delete self.studyPresence;
          }
        }
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
        }
        if (self) {
          broadcast('participant:updated', { roomId: payload.roomId, participant: { ...self } });
        }
        return;
      }

      if (ackId) {
        ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
      }
    });
  });

  return {
    setFailNextStatus(value: boolean) {
      failNextStatus = value;
    },
    emitRemoteUpdate(participant: PresenceParticipant) {
      const idx = participants.findIndex((p) => p.userId === participant.userId);
      if (idx >= 0) participants[idx] = { ...participant };
      else participants.push({ ...participant });
      broadcast('participant:updated', { roomId: fixtureSnapshot.roomId, participant });
    },
    drop() {
      dropped = true;
      for (const ws of [...activeSockets]) {
        activeSockets.delete(ws);
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    },
    restore() {
      dropped = false;
    },
    getJoinPayloads: () => [...lastJoinPayloads],
    getStatusPayloads: () => [...statusPayloads],
  };
}

test.describe('Spec 063: study presence E2E', () => {
  test('legacy join, availability & activity updates, remote update, clear, failure, rejoin, and mobile controls', async ({
    page,
  }) => {
    await installMockApi(page);
    const socket = await installPresenceSocket(page);

    // 1. Login and join room with legacy snapshot (no studyPresence)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    await page.getByRole('button', { name: /Study Room/i }).first().click();
    await expect(page.getByText('Open study rooms')).toBeVisible();
    await joinFromLobby(page);
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();

    // No forced prompt; legacy status falls back to Focusing with no inferred Coding activity
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Focusing$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByText('1 Focusing')).toBeVisible();

    // 2. Change availability to Available and set custom activity
    await page.getByRole('button', { name: /^Available$/i }).click();
    await expect(page.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await page.getByRole('button', { name: /Add activity|Change activity|Activity/i }).click();
    await expect(page.getByText(/visible to everyone in this room/i)).toBeVisible();
    await page.getByLabel(/Custom activity/i).fill('Anatomy flashcards');
    await page.getByRole('button', { name: /^Share$/i }).click();
    await expect(page.getByText('Anatomy flashcards').first()).toBeVisible();

    // 3. Remote peer update renders in list and tile
    socket.emitRemoteUpdate({
      ...fixtureOtherLiveParticipant,
      status: 'stuck',
      studyPresence: { availability: 'need_help', activity: 'Essay citations' },
    });
    await expect(page.getByText('Essay citations').first()).toBeVisible();
    await expect(page.getByText('1 Need help')).toBeVisible();

    // 4. Simulate failure -> shows alert, keeps confirmed availability Available
    socket.setFailNextStatus(true);
    await page.getByRole('button', { name: /^Away$/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // 5. Clear activity
    await page.getByRole('button', { name: /^Clear$/i }).click();
    await expect(page.getByText('Anatomy flashcards')).toHaveCount(0);

    // 6. Drop and rejoin preserves confirmed availability
    socket.drop();
    await expect(page.getByText(/Reconnecting/i).first()).toBeVisible();
    socket.restore();
    await expect(page.getByRole('button', { name: /^Available$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // 7. Mobile viewport controls and tiles
    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator('nav[aria-label="Study room views"]').getByRole('button', { name: /^People$/i }).click();
    await expect(page.getByRole('button', { name: /^Available$/i })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});
