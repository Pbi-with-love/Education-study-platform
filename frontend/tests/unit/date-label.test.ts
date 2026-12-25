import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDateLabel } from '../../src/lib/date';
import { formatDateLabel as socialFormatDateLabel } from '../../src/features/social/rules';

describe('shared formatDateLabel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is shared by social/rules and formats valid ISO dates in English', () => {
    expect(socialFormatDateLabel).toBe(formatDateLabel);
    expect(formatDateLabel('2026-12-24T10:00:00.000Z')).toMatch(/24 Dec 2026/);
  });

  it('returns the original string for invalid dates', () => {
    expect(formatDateLabel('not-a-date')).toBe('not-a-date');
    expect(formatDateLabel('')).toBe('');
  });

  it('stays English even when the default browser locale is Vietnamese', () => {
    const orig = Date.prototype.toLocaleDateString;
    vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return orig.call(this, locales ?? 'vi-VN', options);
    });

    const formatted = formatDateLabel('2026-12-24T10:00:00.000Z');
    expect(formatted).toContain('Dec');
    expect(formatted).not.toContain('thg');
  });
});
