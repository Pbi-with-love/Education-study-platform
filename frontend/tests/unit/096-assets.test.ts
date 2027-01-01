import { expect, it } from 'vitest';
import probes from '../../public/hall/probes.json';
import { parseHallPlaces } from '../../src/features/hall/places';
import { createHallNavigation } from '../../src/features/hall/navigation';
import { tableApproaches, tableSolids } from '../../src/features/hall/tableGeometry';
import { rankSeatedDraws } from '../../src/features/hall/drawnSeats';
import { tableCamera } from '../../src/features/hall/table/tableState';

it('loads the shipped library and walks to each of its ten tables', () => {
  const places = parseHallPlaces(probes);
  const nav = createHallNavigation(places);
  const [x, y] = places.spawn;
  expect(Object.keys(places.tables)).toHaveLength(10);
  for (const id of Object.keys(places.tables)) {
    expect(places.seats[id]).toHaveLength(10);
    expect(tableApproaches(tableSolids(places, id)).some(([sx, sy]) =>
      nav.free(sx, sy) && nav.path([x, y], [sx, sy]).length > 0,
    ), id).toBe(true);
  }
});

it('uses the baked camera belonging to the actual seat index and fits narrower frames', () => {
  const places = parseHallPlaces(probes);
  const [x, y, z, fov] = probes.seatViews.L1.phone[9];
  expect(tableCamera(places.tables.L1, tableSolids(places, 'L1'), 375 / 812, places.seatViews?.L1, 'phone', 9))
    .toEqual({ pos: [x, z, -y], look: [-3.75, 0.84, 7.2], fov });
  expect(tableCamera(places.tables.L1, tableSolids(places, 'L1'), 320 / 812, places.seatViews?.L1, 'phone', 9).fov)
    .toBeGreaterThan(fov);
});

it.each([
  [1440, 'hall', 9, 12], [375, 'hall', 5, 4], [1440, 'seated', 10, 12], [375, 'seated', 6, 4],
] as const)('uses the shipped crowd budgets at width %d in %s', (width, mode, detail, simple) => {
  const people = Array.from({ length: 100 }, (_, i) => ({ key: String(i), distance: 4 + i / 30, visible: i !== 99 }));
  const drawn = rankSeatedDraws(people, width, mode, true);
  expect([drawn.detailed.length, drawn.simple.length, drawn.crowd.length]).toEqual([detail, simple, 99 - detail - simple]);
});
