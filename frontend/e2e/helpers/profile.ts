import type { CreateSharePayload, DeskResponse, ShareLink, UserAchievement } from '@nexus/contracts';
import type { Page, Route } from '@playwright/test';
import { fixtureUser, fixtureUserAchievements, fixtureUserMetrics, fixtureUserProfile } from '../../tests/helpers/fixtures';
import { deskFixture, emptyDesk, madeFixture, shareList } from '../../tests/helpers/profile';
import { makeSocialProfile, socialMaya } from '../../tests/helpers/social';
import { E2E_ORIGIN } from './origin';

export const profileDeskResponses = { '/api/users/desk': emptyDesk, '/api/users/shares': shareList };
export const PROFILE_API = 'http://127.0.0.1:4999';
export const PROFILE_SIZES = [
  { width: 1440, height: 900 }, { width: 1024, height: 900 }, { width: 375, height: 812 },
];

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    headers: {
      'access-control-allow-origin': E2E_ORIGIN,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
      'access-control-allow-headers': 'Content-Type,Authorization',
    },
    body: status === 204 ? undefined : JSON.stringify(body),
  });
}

export const publicCode = 'shown-link';
const longName = 'Alexandria'.repeat(10);
const longBadges: UserAchievement[] = Array.from({ length: 10 }, (_, index) => ({
  ...fixtureUserAchievements.achievements[0],
  code: `long-${index}`, name: `${longName}${index}`,
}));
const allItems = Array.from({ length: 12 }, (_, index) => ({
  name: `${longName}${index}`, key: `item-${index}`, emoji: '🌍',
}));
const longDesk: DeskResponse = {
  ok: true,
  desk: {
    ...deskFixture.desk,
    slots: allItems.slice(0, 6),
    badgeItems: allItems.slice(0, 6).map(item => ({ ...item, isMine: true, badgesNeeded: 1 })),
    surprises: {
      on: true, oneIn: 3, found: allItems.slice(6).map(item => ({ ...item, foundAt: '2026-12-24T12:00:00' })), left: 0,
    },
  },
};

export function profileState(kind: 'empty' | 'filled' | 'long' = 'filled') {
  const badges = kind === 'long' ? longBadges : kind === 'empty' ? [] : fixtureUserAchievements.achievements;
  const name = kind === 'long' ? longName : fixtureUser.displayName;
  const share = {
    ...madeFixture.share, name: kind === 'empty' ? null : name, badges: badges.map(({ name, description, rarity }) => ({ name, description, rarity })),
  };
  return {
    badges, name,
    desk: structuredClone(kind === 'long' ? longDesk : kind === 'empty' ? emptyDesk : deskFixture),
    links: (kind === 'long' ? Array.from({ length: 10 }, (_, index) => ({
      ...madeFixture, code: index === 0 ? publicCode : `other-${index}`, share,
    })) : []) as ShareLink[],
    publicShare: { ...madeFixture, code: publicCode, share },
    publicMissing: false,
  };
}

export async function installVisitorProfile(page: Page, state: ReturnType<typeof profileState>) {
  await page.route(`${PROFILE_API}/api/shares/*`, route => {
    const code = new URL(route.request().url()).pathname.split('/').at(-1);
    const link = state.links.find(candidate => candidate.code === code) ?? (code === publicCode && !state.publicMissing ? state.publicShare : null);
    return link ? json(route, { ok: true, share: link.share }) : json(route, { code: 'SHARE_NOT_FOUND' }, 404);
  });
}

export async function installStudyProfile(page: Page, state: ReturnType<typeof profileState>) {
  const { installMockApi } = await import('./mock-api');
  await installMockApi(page);
  await installVisitorProfile(page, state);
  await page.route(`${PROFILE_API}/api/auth/refresh`, route => json(route, { ok: true, accessToken: 'profile-token', user: fixtureUser }));
  await page.route(`${PROFILE_API}/api/users/profile`, route => json(route, {
    ...fixtureUserProfile, user: { ...fixtureUserProfile.user, displayName: state.name },
  }));
  await page.route(`${PROFILE_API}/api/users/achievements`, route => json(route, {
    ok: true, achievements: state.badges,
    open: [{ code: 'OPEN', name: 'Room regular', description: 'Study in another room.', rarity: 'rare' }],
  }));
  await page.route(`${PROFILE_API}/api/users/desk`, route => {
    if (route.request().method() === 'OPTIONS') return json(route, null, 204);
    if (route.request().method() === 'PUT') {
      const payload = route.request().postDataJSON();
      const { desk } = state.desk;
      const items = [...desk.badgeItems, ...desk.surprises.found];
      if (payload.slots) desk.slots = payload.slots.map((key: string | null) => {
        const item = items.find(candidate => candidate.key === key);
        return item ? { key: item.key, name: item.name, emoji: item.emoji } : null;
      });
      if (typeof payload.isVisible === 'boolean') desk.isVisible = payload.isVisible;
      if (typeof payload.surprisesOn === 'boolean') desk.surprises.on = payload.surprisesOn;
    }
    return json(route, state.desk);
  });
  await page.route(`${PROFILE_API}/api/users/shares`, route => {
    if (route.request().method() === 'OPTIONS') return json(route, null, 204);
    if (route.request().method() === 'GET') return json(route, { ok: true, shares: state.links });
    if (state.links.length >= 10) return json(route, { code: 'SHARE_LIMIT' }, 409);
    const choice: CreateSharePayload = route.request().postDataJSON();
    const link: ShareLink = {
      ...madeFixture,
      share: {
        name: choice.showName ? state.name : null,
        badges: state.badges.filter(badge => choice.badges.includes(badge.code))
          .map(({ name, description, rarity }) => ({ name, description, rarity })),
        studyMinutes: choice.studyMinutes ? fixtureUserMetrics.totalMinutes : null,
        focusMinutes: choice.focusMinutes ? fixtureUserMetrics.focusMinutes : null,
        streakDays: choice.streakDays ? fixtureUserMetrics.currentStreak : null,
        asOf: new Date().toISOString().slice(0, 10),
      },
    };
    state.links.unshift(link);
    return json(route, { ok: true, link }, 201);
  });
  await page.route(`${PROFILE_API}/api/users/shares/*`, route => {
    if (route.request().method() === 'OPTIONS') return json(route, null, 204);
    const code = new URL(route.request().url()).pathname.split('/').at(-1);
    state.links = state.links.filter(link => link.code !== code);
    return json(route, { ok: true });
  });
  await page.route(`${PROFILE_API}/api/social/people/${socialMaya.userId}`, route => json(route,
    makeSocialProfile({ desk: state.desk.desk.isVisible ? state.desk.desk.slots : null })));
}
