import type { RoomState } from '@nexus/contracts';

export interface RoomFilters {
  q?: string;
  topic?: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
  state?: RoomState;
  sort?: 'popular';
  page?: number;
}

export function parse(params: URLSearchParams): RoomFilters {
  const filters: RoomFilters = {};
  const q = (params.get('q') ?? '').trim().slice(0, 100);
  if (q) filters.q = q;

  const topic = params.get('topic');
  if (topic && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(topic)) filters.topic = topic;

  const level = params.get('level');
  if (level === 'beginner' || level === 'intermediate' || level === 'advanced') {
    filters.level = level;
  }

  const state = params.get('state');
  if (state === 'open' || state === 'focusing' || state === 'break') {
    filters.state = state;
  }

  if (params.get('sort') === 'popular') {
    filters.sort = 'popular';
  }

  const pageText = params.get('page');
  if (pageText) {
    if (/^\d+$/.test(pageText)) {
      const page = Number(pageText);
      if (Number.isSafeInteger(page) && page >= 1 && page <= 100) filters.page = page;
    }
  }
  return filters;
}

export function toSearch(filters: RoomFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.topic) params.set('topic', filters.topic);
  if (filters.level) params.set('level', filters.level);
  if (filters.state) params.set('state', filters.state);
  if (filters.sort === 'popular') params.set('sort', 'popular');
  if (filters.page && filters.page !== 1) params.set('page', String(filters.page));
  return params.toString();
}

export function hasFilters(filters: RoomFilters): boolean {
  return Boolean(filters.q || filters.topic || filters.level || filters.state || (filters.page && filters.page !== 1));
}
