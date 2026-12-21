import type { Page } from '@playwright/test';
import { fixtureRoomJoinedPayload, fixtureUser } from '../../tests/helpers/fixtures';

export async function installFakeSocketIo(page: Page) {
  await page.routeWebSocket(/socket\.io/, (ws) => {
    // Engine.IO v4 open packet
    ws.send(
      '0{"sid":"e2e-sid-1","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
    );

    ws.onMessage((raw) => {
      const msg = typeof raw === 'string' ? raw : raw.toString('utf8');

      // Engine.IO ping -> pong
      if (msg === '2') {
        ws.send('3');
        return;
      }

      // Socket.IO namespace connect
      if (msg.startsWith('40')) {
        ws.send('40{"sid":"e2e-ns-1"}');
        return;
      }

      // Socket.IO event packet: 42["event", payload]
      if (msg.startsWith('42')) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(msg.slice(2));
        } catch {
          return;
        }
        if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') return;
        const [event, payload] = parsed as [string, Record<string, unknown>];

        if (event === 'room:join') {
          ws.send(`42${JSON.stringify(['room:joined', fixtureRoomJoinedPayload])}`);
          return;
        }

        if (event === 'chat:send') {
          ws.send(
            `42${JSON.stringify([
              'chat:new',
              {
                id: 'msg-e2e-1',
                roomId: payload.roomId,
                sessionId: payload.sessionId,
                body: payload.body,
                createdAt: '2026-12-20T10:20:00.000Z',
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
      }
    });
  });
}
