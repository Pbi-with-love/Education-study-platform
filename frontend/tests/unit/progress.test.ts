import type { SkillNode, WeeklyMinutesItem } from '@nexus/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { counted, formatMinutes, topicBars, weekChart } from '../../src/features/progress';

describe('formatMinutes', () => {
  it.each([
    [0, '0 min'],
    [1, '1 min'],
    [45, '45 min'],
    [59, '59 min'],
    [60, '1 h'],
    [120, '2 h'],
    [125, '2 h 5 min'],
  ])('formats %d minutes as %s', (input, expected) => {
    expect(formatMinutes(input)).toBe(expected);
  });
});

describe('counted', () => {
  it('uses singular at 1 and plural at 0 and 2+', () => {
    expect(counted(0, 'session')).toBe('0 sessions');
    expect(counted(1, 'session')).toBe('1 session');
    expect(counted(2, 'session')).toBe('2 sessions');
    expect(counted(1, 'day')).toBe('1 day');
    expect(counted(0, 'room')).toBe('0 rooms');
    expect(counted(1, 'message')).toBe('1 message');
    expect(counted(1, 'achievement')).toBe('1 achievement');
  });
});

describe('weekChart', () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    if (originalTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTz;
    }
  });

  // 2026-01-28 is Wed, 29 Thu, 30 Fri, 31 Sat, 2026-02-01 Sun, 02 Mon, 03 Tue
  const acrossMonthEnd: WeeklyMinutesItem[] = [
    { date: '2026-01-28', minutes: 30 },
    { date: '2026-01-29', minutes: 0 },
    { date: '2026-01-30', minutes: 60 },
    { date: '2026-01-31', minutes: 120 },
    { date: '2026-02-01', minutes: 45 },
    { date: '2026-02-02', minutes: 0 },
    { date: '2026-02-03', minutes: 90 },
  ];

  it.each(['America/Los_Angeles', 'Pacific/Auckland'])(
    'labels days from date text across a month end in %s and marks the last as Today',
    (tz) => {
      process.env.TZ = tz;
      const chart = weekChart(acrossMonthEnd);

      expect(chart.map((d) => d.date)).toEqual(acrossMonthEnd.map((d) => d.date));
      expect(chart.map((d) => d.label)).toEqual(['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Today']);
      expect(chart[3]?.pct).toBe(100);
      expect(chart[2]?.pct).toBe(50);
      expect(chart[1]?.pct).toBe(0);
      expect(chart[5]?.pct).toBe(0);
    },
  );

  it('returns 0 pct for every day when all minutes are 0', () => {
    const zeros: WeeklyMinutesItem[] = [
      { date: '2026-12-14', minutes: 0 },
      { date: '2026-12-15', minutes: 0 },
      { date: '2026-12-16', minutes: 0 },
    ];
    const chart = weekChart(zeros);

    expect(chart.map((d) => d.label)).toEqual(['Mon', 'Tue', 'Today']);
    expect(chart.every((d) => d.pct === 0)).toBe(true);
  });

  it('handles a single day entry', () => {
    expect(weekChart([{ date: '2026-12-20', minutes: 40 }])).toEqual([
      { date: '2026-12-20', label: 'Today', minutes: 40, pct: 100 },
    ]);
    expect(weekChart([{ date: '2026-12-20', minutes: 0 }])).toEqual([
      { date: '2026-12-20', label: 'Today', minutes: 0, pct: 0 },
    ]);
  });

  it('handles an empty list', () => {
    expect(weekChart([])).toEqual([]);
  });
});

describe('topicBars', () => {
  const makeSkill = (name: string, totalMinutes: number): SkillNode => ({
    name,
    category: 'programming',
    slug: name.toLowerCase(),
    proficiencyScore: 0,
    confidenceScore: 0,
    sessionsJoined: 2,
    totalMinutes,
  });

  it('computes pct relative to the largest topic while keeping received order', () => {
    const bars = topicBars([makeSkill('Graphs', 100), makeSkill('DP', 200), makeSkill('Trees', 50)]);
    expect(bars.map((b) => b.name)).toEqual(['Graphs', 'DP', 'Trees']);
    expect(bars.map((b) => b.pct)).toEqual([50, 100, 25]);
  });

  it('returns 0 pct when all topics have 0 minutes', () => {
    const bars = topicBars([makeSkill('Graphs', 0), makeSkill('DP', 0)]);
    expect(bars.map((b) => b.pct)).toEqual([0, 0]);
  });

  it('handles one topic with minutes and one with 0', () => {
    expect(topicBars([makeSkill('Graphs', 45)])[0]?.pct).toBe(100);
    expect(topicBars([makeSkill('Graphs', 0)])[0]?.pct).toBe(0);
    expect(topicBars([])).toEqual([]);
  });
});
