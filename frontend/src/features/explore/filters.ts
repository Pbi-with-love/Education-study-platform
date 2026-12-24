import type { RoomState } from '@nexus/contracts';

// Stub for spec 028; the tests in tests/app/filters.test.ts describe it.
export interface RoomFilters {
  q?: string;
  topic?: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
  state?: RoomState;
  page?: number;
}

export function parse(_params: URLSearchParams): RoomFilters {
  throw new Error('not implemented');
}

export function toSearch(_filters: RoomFilters): string {
  throw new Error('not implemented');
}

export function hasFilters(_filters: RoomFilters): boolean {
  throw new Error('not implemented');
}
