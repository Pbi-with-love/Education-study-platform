import { describe, expect, it } from 'vitest';
import { hasFilters, parse, toSearch } from '../../src/features/explore/filters';

const read = (search: string) => parse(new URLSearchParams(search));

describe('explore filters: URL to filters and back (spec 028)', () => {
  it('reads q, topic, level, state and page', () => {
    const filters = read('q=graph&topic=system-design&level=advanced&state=break&page=3');
    expect(filters.q).toBe('graph');
    expect(filters.topic).toBe('system-design');
    expect(filters.level).toBe('advanced');
    expect(filters.state).toBe('break');
    expect(filters.page).toBe(3);
  });

  it.each([
    'level=expert',
    'state=live',
    'page=0',
    'page=101',
    'page=two',
    'page=2.5',
    'topic=Not%20A%20Slug',
  ])('ignores %s', (search) => {
    const filters = read(search);
    expect(filters.level).toBeUndefined();
    expect(filters.state).toBeUndefined();
    expect(filters.topic).toBeUndefined();
    expect(filters.page ?? 1).toBe(1);
    expect(hasFilters(filters)).toBe(false);
  });

  it('keeps a well-formed topic it does not know', () => {
    expect(read('topic=no-such-topic').topic).toBe('no-such-topic');
  });

  it('cuts the search text to what the server takes (100)', () => {
    expect(read(`q=${'a'.repeat(140)}`).q?.length ?? 0).toBeLessThanOrEqual(100);
  });

  it('writes no parameter without filters, also on page 1', () => {
    expect([...new URLSearchParams(toSearch(read('')))]).toEqual([]);
    expect([...new URLSearchParams(toSearch(read('page=1')))]).toEqual([]);
  });

  it('writes what it read', () => {
    const search = 'q=graph+theory&topic=algorithms&level=beginner&state=focusing&page=2';
    const written = new URLSearchParams(toSearch(read(search)));
    expect(Object.fromEntries(written)).toEqual(Object.fromEntries(new URLSearchParams(search)));
  });

  it.each(['q=x', 'topic=algorithms', 'level=beginner', 'state=open'])(
    '%s counts as a filter',
    (search) => {
      expect(hasFilters(read(search))).toBe(true);
    },
  );
});
