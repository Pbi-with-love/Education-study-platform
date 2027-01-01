import type { HallPlaces } from './types';

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const numbers = (value: unknown, length?: number): value is number[] =>
  Array.isArray(value) && (length === undefined || value.length === length) &&
  value.every((item) => typeof item === 'number' && Number.isFinite(item));
const tuples = (value: unknown, length: number): boolean =>
  Array.isArray(value) && value.every((item) => numbers(item, length));
const view = (value: unknown): boolean =>
  record(value) && numbers(value.eye, 3) && numbers(value.look, 3) &&
  typeof value.fov === 'number' && value.fov > 0 && value.fov < 180;

export function parseHallPlaces(value: unknown): HallPlaces {
  function requireField(condition: unknown, field: string): asserts condition {
    if (!condition) throw new Error(`Invalid or missing hall probes field: ${field}.`);
  }

  requireField(record(value), 'probes');
  for (const [key, size] of Object.entries({ lamps: 3, sign: 4, plants: 2, rooms: 4 })) {
    requireField(tuples(value[key], size), key);
  }
  for (const key of ['solids', 'tall']) {
    const field = value[key];
    requireField(Array.isArray(field) && field.every((item) => numbers(item, 3) || numbers(item, 4)), key);
  }
  for (const [key, size] of Object.entries({ props: 4, tables: 3, signs: 3 })) {
    const field = value[key];
    requireField(record(field) && Object.values(field).every((item) => numbers(item, size)), key);
  }
  const { floor, spawn, views, light, farAt, casts, signs, signBoard, seats, tables, grid, v } = value;
  requireField(numbers(floor, 4) && floor[0] < floor[2] && floor[1] < floor[3], 'floor');
  requireField(numbers(spawn, 3), 'spawn');
  requireField(record(views) && view(views.hero) && view(views.hero_phone), 'views');
  requireField(record(light), 'light');
  for (const key of ['sun', 'lmScale', 'garden', 'sat', 'exposure', 'sheen']) {
    requireField(numbers([light[key]], 1), `light.${key}`);
  }
  for (const [key, size] of Object.entries({ sunColor: 3, dir: 3, amb: 3, glow: 3, target: 3, shadow: 4 })) {
    requireField(numbers(light[key], size), `light.${key}`);
  }
  requireField(typeof light.sign === 'string', 'light.sign');
  requireField(record(farAt) && numbers(Object.values(farAt)), 'farAt');
  requireField(typeof casts === 'string', 'casts');
  requireField(numbers(signBoard) && signBoard.length >= 3 && signBoard.length <= 5 && signBoard[0] > 0 && signBoard[1] > 0, 'signBoard');
  requireField(record(seats) && Object.values(seats).every((item) => tuples(item, 3)), 'seats');
  requireField(record(tables) && record(signs) && Object.keys(tables).every((key) =>
    Object.hasOwn(seats, key) && Object.hasOwn(signs, key)), 'table seats and signs');
  if (value.crowd === true) {
    const { tinyAt, seatViews } = value;
    requireField(record(tinyAt) && numbers(Object.values(tinyAt)), 'tinyAt');
    requireField(record(seatViews) && Object.keys(tables).every((key) => {
      const presets = seatViews[key];
      return record(presets) && ['desktop', 'phone'].every((side) => {
        const cameras = presets[side];
        return Array.isArray(cameras) && cameras.length === 10 && tuples(cameras, 4);
      });
    }), 'seatViews');
  }
  requireField(numbers(grid, 6) && numbers(v), 'grid / v');
  return value as unknown as HallPlaces;
}
