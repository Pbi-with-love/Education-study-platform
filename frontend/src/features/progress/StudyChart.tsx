import type { CSSProperties } from 'react';
import type { WeeklyMinutesItem } from '@nexus/contracts';
import { formatMinutes, weekChart } from './progress';

export interface StudyChartProps {
  days: readonly WeeklyMinutesItem[] | null;
}

/** Responsive 7-day study chart: horizontal rows on small screens, vertical columns from sm up. */
export function StudyChart({ days }: StudyChartProps) {
  if (days === null) {
    return (
      <div
        aria-hidden="true"
        className="flex flex-col gap-3 sm:h-48 sm:flex-row sm:items-end sm:gap-4"
      >
        {Array.from({ length: 7 }, (_, i) => (
          <div
            key={i}
            className="flex items-center gap-3 sm:h-full sm:flex-1 sm:flex-col sm:justify-end sm:gap-2"
          >
            <div className="h-3 w-12 rounded-full bg-surface-3 sm:hidden" />
            <div className="h-2 flex-1 rounded-full bg-surface-3 sm:flex-none sm:w-full sm:h-24 sm:rounded-t-xl sm:rounded-b-none" />
            <div className="h-3 w-16 rounded-full bg-surface-3 sm:w-8" />
          </div>
        ))}
      </div>
    );
  }

  const points = weekChart(days);

  return (
    <ol className="flex flex-col gap-3 sm:h-48 sm:flex-row sm:items-stretch sm:gap-4">
      {points.map((item) => (
        <li
          key={item.date}
          className="flex items-center gap-3 sm:flex-1 sm:flex-col sm:items-center sm:gap-2"
        >
          <span className="order-1 w-12 shrink-0 text-xs text-fg-muted sm:order-3 sm:w-auto sm:text-center">
            {item.label}
          </span>
          <div
            aria-hidden="true"
            className="order-2 flex h-2 min-w-0 flex-1 items-center sm:h-auto sm:min-h-0 sm:w-full sm:items-end"
          >
            {item.minutes > 0 && (
              <div
                data-gradient="chart"
                style={{ '--bar': `${item.pct}%` } as CSSProperties}
                className="h-2 w-(--bar) min-w-1 rounded-full bg-gradient-to-r from-primary-tint to-primary sm:h-(--bar) sm:min-h-1 sm:w-full sm:min-w-0 sm:rounded-t-xl sm:rounded-b-none sm:bg-gradient-to-t"
              />
            )}
          </div>
          <span className="order-3 w-20 shrink-0 text-right text-xs leading-4 text-fg tabular-nums sm:order-1 sm:h-8 sm:w-auto sm:flex sm:items-end sm:justify-center sm:text-center">
            {formatMinutes(item.minutes)}
          </span>
        </li>
      ))}
    </ol>
  );
}
