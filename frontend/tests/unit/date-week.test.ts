import { describe, expect, it, vi } from 'vitest';
import { formatWeek, msUntil } from '../../src/lib/date';

describe('week dates', () => {
  it('uses the answer zone and excludes the ending instant', () => {
    const start = '2026-12-20T17:00:00Z';
    const end = '2026-12-27T17:00:00Z';
    expect(formatWeek(start, end, 'Asia/Ho_Chi_Minh')).toBe('Mon 21 Dec to Sun 27 Dec');
    expect(formatWeek(start, end, 'UTC')).toBe('Sun 20 Dec to Sun 27 Dec');
    expect(formatWeek('2026-12-28T00:00:00Z', '2027-01-04T00:00:00Z', 'UTC')).toBe('Mon 28 Dec to Sun 3 Jan');
    expect(formatWeek('2026-03-23T00:00:00Z', '2026-03-29T23:00:00Z', 'Europe/London')).toBe('Mon 23 Mar to Sun 29 Mar');
  });

  it('backs off when the server date is past', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-25T10:00:00Z'));
      expect(msUntil('2026-12-25T09:00:00Z')).toBe(60_000);
      expect(msUntil('2026-12-25T10:02:00Z')).toBe(120_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
