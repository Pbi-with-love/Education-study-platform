import type { Page } from '@playwright/test';
import {
  hallFriendsResponseSchema,
  hallPreferencesSchema,
  hallSeatingResponseSchema,
  type AvatarAppearance,
  type HallFriendsResponse,
  type HallPreferences,
  type HallSeatingResponse,
  type HallStamp,
  type Room,
} from '@nexus/contracts';
import { E2E_ORIGIN } from './origin';

export interface MockHallApiOptions {
  epoch?: string;
  tables?: HallSeatingResponse['tables'];
  friends?: HallFriendsResponse['friends'];
  visibility?: 'public' | 'private' | null;
  look?: AvatarAppearance;
  /** The placed rooms of GET /api/rooms/hall-rooms. Without it the route answers 404. */
  hallRooms?: Room[];
}

const DEFAULT_LOOK: AvatarAppearance = {
  skin: 1,
  face: 'A',
  body: 'Regular',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones'],
  shoes: 'shoe_green',
  packColor: 'pack',
  hatColor: 'beanie',
};

function makeStamp(epoch: string, revision: number): HallStamp {
  const now = Date.now();
  return {
    epoch,
    revision,
    serverTime: new Date(now).toISOString(),
    validUntil: new Date(now + 30_000).toISOString(),
  };
}

export async function installMockHallApi(page: Page, options: MockHallApiOptions = {}) {
  const epoch = options.epoch ?? 'e2e-epoch-1';
  const tablesRev = 1;
  const friendsRev = 1;
  let prefsRev = 1;
  let visibilityRev = options.visibility ? 1 : 0;
  let lookRev = 0;
  let visibility: 'public' | 'private' | null = options.visibility ?? null;
  let look: AvatarAppearance = options.look ?? DEFAULT_LOOK;
  const tables: HallSeatingResponse['tables'] = options.tables ?? [];
  const friends: HallFriendsResponse['friends'] = options.friends ?? [];

  const corsHeaders = {
    'Access-Control-Allow-Origin': E2E_ORIGIN,
    'Access-Control-Allow-Credentials': 'true',
  };

  function buildPrefs(): HallPreferences {
    return hallPreferencesSchema.parse({
      ok: true,
      stamp: makeStamp(epoch, prefsRev),
      visibility: { value: visibility, revision: visibilityRev },
      look: { catalogVersion: 1, revision: lookRev, appearance: look },
    });
  }

  await page.route('**/api/rooms/hall-rooms', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    return route.fulfill({
      status: options.hallRooms ? 200 : 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(
        options.hallRooms
          ? { ok: true, rooms: options.hallRooms }
          : { ok: false, code: 'NOT_FOUND', message: 'Not found.' },
      ),
    });
  });

  await page.route('**/api/rooms/hall-seating**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    const url = new URL(req.url());
    const requestedIds = new Set(url.searchParams.getAll('roomId').map((id) => id.toLowerCase()));
    const body = hallSeatingResponseSchema.parse({
      ok: true,
      stamp: makeStamp(epoch, tablesRev),
      mapVersion: 2,
      tables: tables.filter((t) => requestedIds.has(t.roomId.toLowerCase())),
    });
    return route.fulfill({
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  });

  await page.route('**/api/social/friends', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    const body = hallFriendsResponseSchema.parse({
      ok: true,
      stamp: makeStamp(epoch, friendsRev),
      friends,
    });
    return route.fulfill({
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  });

  await page.route('**/api/users/hall-preferences', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    return route.fulfill({
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPrefs()),
    });
  });

  await page.route('**/api/users/hall-visibility', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    const payload = req.postDataJSON() as { value: 'public' | 'private'; expectedRevision: number };
    if (payload.expectedRevision !== visibilityRev) {
      return route.fulfill({
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: false, code: 'INVALID_STATE', message: 'Stale revision.' }),
      });
    }
    if (visibility !== payload.value) {
      visibility = payload.value;
      visibilityRev += 1;
      prefsRev += 1;
    }
    return route.fulfill({
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPrefs()),
    });
  });

  await page.route('**/api/users/hall-appearance', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    const payload = req.postDataJSON() as {
      catalogVersion: number;
      expectedRevision: number;
      appearance: AvatarAppearance;
    };
    if (payload.expectedRevision !== lookRev) {
      return route.fulfill({
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: false, code: 'INVALID_STATE', message: 'Stale revision.' }),
      });
    }
    look = payload.appearance;
    lookRev += 1;
    prefsRev += 1;
    return route.fulfill({
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPrefs()),
    });
  });
}
