import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { fixtureOtherLiveParticipant, fixtureUser } from '../helpers/fixtures';
import { seatingAt } from '../fixtures/088D3A/sampleData';
import probes from '../fixtures/096/probes.json';
import { parseHallPlaces } from '../../src/features/hall/places';
import { createHallNavigation } from '../../src/features/hall/navigation';
import { rankSeatedDraws } from '../../src/features/hall/drawnSeats';
import { tableApproaches, tableSolids } from '../../src/features/hall/tableGeometry';
import { tableSignEntries } from '../../src/features/hall/signs';
import { occupantsAtChairs } from '../../src/features/hall/table/tableState';
import { HallOverlay, type HallOverlayProps } from '../../src/features/hall-overlay';

afterEach(cleanup);

it('loads the asset geometry, camera presets and lighting from one file', () => {
  const raw = { ...probes, spawn: [0, -6, 90], light: { ...probes.light, exposure: 0.81 } };
  const places = parseHallPlaces(raw);
  expect(places.spawn).toEqual(raw.spawn);
  expect(places.views).toEqual(probes.views);
  expect(places.light.exposure).toBe(0.81);
  expect(Object.keys(places.tables)).toHaveLength(10);
  expect(Object.values(places.seats).every((chairs) => chairs.length === 10)).toBe(true);
});

it.each(['rooms', 'solids', 'tall', 'floor', 'spawn', 'views', 'light', 'farAt', 'casts', 'signs', 'signBoard'])(
  'rejects probes missing %s', (key) => {
    expect(() => parseHallPlaces({ ...probes, [key]: undefined })).toThrow();
  },
);

it('walks from the spawn to every table and keeps camera and walker obstacles distinct', () => {
  const places = parseHallPlaces(probes);
  const nav = createHallNavigation(places);
  const [x, y] = places.spawn;
  for (const [anchor, [tx, ty]] of Object.entries(places.tables)) {
    expect(nav.free(tx, ty)).toBe(false);
    expect(nav.isCameraClear(tx, ty)).toBe(true);
    const stand = tableApproaches(tableSolids(places, anchor)).find(([sx, sy]) =>
      nav.free(sx, sy) && nav.path([x, y], [sx, sy]).length > 0,
    );
    expect(stand, anchor).toBeDefined();
  }
  expect(nav.isCameraClear(5, 0)).toBe(false);
});

it('paints facing-out text on both sides of the asset sign', () => {
  const faces = tableSignEntries(parseHallPlaces(probes), { L1: 'Language lab' });
  expect(faces.map(({ text }) => text)).toEqual(['Language lab', 'Language lab']);
  expect(faces[0].matrix.elements[8]).toBeCloseTo(-faces[1].matrix.elements[8]);
  expect(faces[0].matrix.elements.slice(12, 15)).not.toEqual(faces[1].matrix.elements.slice(12, 15));
});

it('uses the tenth chair and never wraps the next or last seat', () => {
  const places = parseHallPlaces(probes);
  const seats = seatingAt(1, [10, 11, 20]);
  expect([...occupantsAtChairs(seats, places.seats.L1).values()].map(({ chair }) => chair))
    .toEqual([places.seats.L1[9]]);
});

it.each([
  [1440, 'hall', 5, 8],
  [599, 'hall', 3, 2],
  [600, 'hall', 5, 8],
  [1440, 'seated', 10, 8],
  [375, 'seated', 8, 2],
] as const)('ranks 100 people at width %d in %s', (width, mode, detailed, simple) => {
  const people = Array.from({ length: 100 }, (_, i) => ({
    key: String(i), distance: i === 99 ? 1 : i < 20 ? i / 2 : 18, visible: i !== 99,
  })).reverse();
  const drawn = rankSeatedDraws(people, width, mode);
  expect(drawn.detailed).toEqual(people.slice().reverse().slice(0, detailed).map(({ key }) => key));
  expect(drawn.simple).toHaveLength(simple);
  expect(drawn.crowd).toHaveLength(99 - detailed - simple);
  expect(Object.values(drawn).flat()).not.toContain('99');
});

it('uses crowd for visible people outside the detailed and simple distance limits', () => {
  const people = [9.01, 12.01, 16.01].map((distance) => ({ key: String(distance), distance, visible: true }));
  expect(rankSeatedDraws(people, 375, 'hall')).toEqual({ detailed: [], simple: ['9.01'], crowd: ['12.01', '16.01'] });
  expect(rankSeatedDraws(people, 1440, 'hall')).toEqual({ detailed: [], simple: ['9.01', '12.01'], crowd: ['16.01'] });
});

const title = 'Language lab';
const roomId = fixtureOtherLiveParticipant.userId;
const seats = [{ seatId: 's10', name: fixtureUser.displayName }, { seatId: 's11', name: null }, { seatId: 's20', name: null }];
const tag = {
  view: 'hall', layout: 'desktop', sceneSlot: null, activePanel: null, selectedRoomId: roomId,
  selfLabel: fixtureUser.displayName,
  selectedTableSeats: seats, friends: [],
  tables: [{ roomId, title, subject: '', onlineCount: 3, maxCapacity: 20, visibility: 'public', phase: 'open' }],
  preview: { status: 'idle' }, actionState: { status: 'idle' }, onViewChange: vi.fn(),
} as unknown as HallOverlayProps;

it('shows accessible overflow on the tag only while the projection is fresh', () => {
  const view = render(<HallOverlay {...tag} />);
  expect(screen.getByText('+2')).toBeVisible();
  expect(screen.getByText('2 more people')).toBeInTheDocument();
  view.rerender(<HallOverlay {...tag} selectedTableSeats={null} />);
  expect(screen.queryByText('+2')).not.toBeInTheDocument();
});
