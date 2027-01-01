import { PerspectiveCamera, Vector3 } from 'three';
import probes from '../public/hall/probes.json' with { type: 'json' };
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import {
  fixtureJoinResponse,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixturePreview,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';

test.use({ launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } });

const room = { ...fixturePublicRoom, id: '11111111-1111-4111-8111-111111111111' };
const sessionId = '22222222-2222-4222-8222-222222222222';
const api = 'http://127.0.0.1:4999/api';
const sizes = [[1440, 900], [375, 812]] as const;
const anchors = Object.keys(probes.tables) as Array<keyof typeof probes.tables>;
const rooms = anchors.map((anchor, i) => anchor === 'L3' ? room : ({
  ...room,
  id: `44444444-4444-4444-8444-4444444444${String(i).padStart(2, '0')}`,
  title: `Reading group ${i + 1}`,
  slug: `reading-group-${i + 1}`,
}));

const appearance = {
  skin: 3, face: 'A', hair: 'Bob', hairColor: 'hair_chest', top: 'Sweater',
  topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Glasses'],
};
const seating = {
  roomId: room.id,
  sessionId,
  seatRevision: 1,
  seats: Array.from({ length: 14 }, (_, i) => ({
    seatId: `s${String(i + 1).padStart(2, '0')}`,
    userId: i === 0 ? fixtureUser.id : `33333333-3333-4333-8333-3333333333${String(i).padStart(2, '0')}`,
    connected: true,
    look: { catalogVersion: 1, revision: 1, appearance },
  })),
};

/** Both sockets. Only this spec needs seating, so the shared fake stays as it is. */
async function installSeatedSocket(page: Page, cycleType: 'focus' | 'short_break') {
  const sockets = new Set<WebSocketRoute>();
  const joins = { count: 0 };
  let down = false;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    if (down) return void ws.close();
    sockets.add(ws);
    ws.onClose(() => sockets.delete(ws));
    ws.send('0{"sid":"e2e","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
    ws.onMessage((raw) => {
      const msg = String(raw);
      if (msg === '2') return ws.send('3');
      if (msg.startsWith('40')) return ws.send('40{"sid":"e2e-ns"}');
      const [, ack, json] = /^42(\d*)(\[[\s\S]*\])$/.exec(msg) ?? [];
      if (!ack) return;
      const [event, payload] = JSON.parse(json) as [string, { lurk?: boolean; requestId?: string }];
      const answer = (data: unknown) => ws.send(`43${ack}${JSON.stringify([{ ok: true, data }])}`);
      if (event === 'hall:sync') answer({ epoch: 'e2e-epoch-1', revisions: { tables: 1, friends: 1, preferences: 1 } });
      if (event !== 'room:join') return answer({});
      joins.count += 1;
      answer({
        ...fixtureSnapshot,
        entryRequestId: payload.requestId,
        roomId: room.id,
        sessionId,
        serverTime: Date.now(),
        isLurker: Boolean(payload.lurk),
        seating: payload.lurk ? null : seating,
        timer: { status: 'running', cycleType, roomId: room.id, endsAt: Date.now() + 1_500_000, remainingMs: 1_500_000 },
        participants: [
          { ...fixtureSelfLiveParticipant, socketId: 'e2e-ns' },
          fixtureOtherLiveParticipant,
        ],
        messages: [],
      });
    });
  });
  return {
    joins,
    disconnect() {
      down = true;
      for (const ws of sockets) void ws.close();
    },
  };
}

async function setup(page: Page, cycleType: 'focus' | 'short_break' = 'short_break') {
  await installMockApi(page);
  await installMockHallApi(page, {
    hallRooms: rooms,
    tables: rooms.map(({ id }, index) => ({
      roomId: id,
      anchorId: anchors[index],
      seats: seating.seats.slice(0, id === room.id ? 14 : 10).map(({ seatId }) => ({
        seatId: seatId as import('@nexus/contracts').SeatId,
        displayName: null,
        look: null,
      })),
    })),
  });
  const socket = await installSeatedSocket(page, cycleType);
  const reply = (body: unknown) => ({
    json: body,
    headers: { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' },
  });
  await page.route(`${api}/auth/refresh`, (route) => route.fulfill(reply({ ok: true, accessToken: 'e2e-088d3', user: fixtureUser })));
  await page.route(`${api}/auth/me`, (route) => route.fulfill(reply({ ok: true, user: fixtureUser })));
  await page.route(/\/api\/rooms(\?.*)?$/, (route) => route.fulfill(reply({ ...fixtureLobby, publicRooms: rooms })));
  for (const key of [room.id, room.slug]) {
    await page.route(`${api}/rooms/${key}/preview`, (route) => route.fulfill(reply(fixturePreview({
      roomId: room.id, preview: { previewEnabled: true },
    }))));
  }
  await page.route(`${api}/rooms/${room.id}/join`, (route) =>
    route.fulfill(reply({ ...fixtureJoinResponse, room, sessionId })));
  await page.route(`${api}/rooms/${room.id}/leave`, (route) => route.fulfill(reply({ ok: true, message: 'Left.' })));
  return socket;
}

function projectTable(width: number, height: number) {
  const view = probes.views.hero;
  const camera = new PerspectiveCamera(view.fov, width / height, 0.1, 120);
  camera.position.set(view.eye[0], view.eye[2], -view.eye[1]);
  camera.lookAt(view.look[0], view.look[2], -view.look[1]);
  camera.updateMatrixWorld();
  const [x, y] = probes.tables.L3;
  const ndc = new Vector3(x, 0.75, -y).project(camera);
  return { x: (ndc.x + 1) * width / 2, y: (1 - ndc.y) * height / 2 };
}

for (const [width, height] of sizes) {
  test(`production library walks, previews, seats and leaves at ${width}×${height}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height });
    const assetRequests: string[] = [];
    const errors: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/hall/')) assetRequests.push(path);
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await setup(page);
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    expect(assetRequests).toEqual([]);

    await page.getByRole('button', { name: '3D hall' }).click();
    const hall = page.getByRole('application', { name: /3D reading hall/ });
    await expect(hall).toHaveAttribute('tabindex', '0');
    await expect.poll(() => assetRequests).toContain('/hall/crowd.glb');
    await expect.poll(() => assetRequests).toContain('/hall/probes.json');
    await waitForFiniteAnimations(page);
    await page.screenshot({ path: test.info().outputPath(`hall-${width}x${height}.png`) });

    if (width < 600) {
      const stick = page.getByRole('application', { name: /Movement joystick/ });
      const center = await stick.boundingBox();
      if (!center) throw new Error('Movement joystick is unavailable.');
      const x = center.x + center.width / 2;
      const y = center.y + center.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y - 25);
      await expect(stick.locator('span')).not.toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
      await page.mouse.up();
      await page.getByRole('searchbox', { name: 'Find a table or friend' }).fill(room.title);
      await page.getByRole('button', { name: new RegExp(`^${room.title}`) }).click();
    } else {
      const canvas = hall.locator('canvas');
      const box = await canvas.boundingBox();
      if (!box) throw new Error('Hall canvas is unavailable.');
      await canvas.click({ position: projectTable(box.width, box.height) });
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }

    const preview = page.getByRole('dialog');
    await expect(preview.getByText(room.title, { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(preview.getByText('+4', { exact: true })).toBeVisible();
    await waitForFiniteAnimations(page);
    await page.screenshot({ path: test.info().outputPath(`preview-${width}x${height}.png`) });
    await preview.getByRole('button', { name: 'Sit down' }).click();
    const stage = page.getByRole('img', { name: 'Your table in 3D' });
    await expect(stage).toHaveAttribute('data-phase', 'ready');
    await expect(page.getByText('+4', { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`seated-${width}x${height}.png`) });
    await page.getByRole('button', { name: 'Leave room' }).click();
    await expect(stage).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
