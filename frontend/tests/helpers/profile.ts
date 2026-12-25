import type { DeskResponse } from '@nexus/contracts';
export const mug = { key: 'mug', name: 'Mug', emoji: '☕' };
export const globe = { key: 'globe', name: 'Globe', emoji: '🌍' };
export const emptyDesk: DeskResponse = {
  ok: true,
  desk: {
    slots: [null, null, null, null, null, null],
    isVisible: false,
    badgeItems: [],
    surprises: { on: true, oneIn: 3, found: [], left: 5 },
  },
};
export const deskFixture: DeskResponse = {
  ok: true,
  desk: {
    ...emptyDesk.desk,
    slots: [mug, null, globe, null, null, null],
    badgeItems: [{ ...mug, badgesNeeded: 1, isMine: true }, { key: 'lamp', name: 'Lamp', emoji: '💡', badgesNeeded: 5, isMine: false }],
    surprises: { on: true, oneIn: 3, found: [{ ...globe, foundAt: '2026-12-24T12:00:00' }], left: 1 },
  },
};
export const profileDeskRoutes = { 'GET /api/users/desk': { body: emptyDesk } };
