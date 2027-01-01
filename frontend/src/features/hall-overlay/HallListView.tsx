import * as React from 'react';
import { Box, Search } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { cn } from '../../lib/utils';
import { formatListPhaseLabel, formatOccupancy } from './rules';
import type { HallDiscoveryState, HallTableItem } from './types';

interface HallListViewProps {
  tables: readonly HallTableItem[];
  filteredTables: readonly HallTableItem[];
  selectedRoomId: string | null;
  tableQuery: string;
  subjectFilter: string;
  subjects: readonly string[];
  tableDiscovery: HallDiscoveryState;
  onTableQueryChange: (query: string) => void;
  onSubjectFilterChange: (subject: string) => void;
  onClearFilters: () => void;
  onSwitchToHall?: () => void;
  onQuickStudy: () => void;
  onOpenFriends: (trigger: HTMLElement) => void;
  onPreviewTable: (roomId: string, trigger: HTMLElement) => void;
  onRetryTables: () => void;
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
}

export const HallListView: React.FC<HallListViewProps> = ({
  filteredTables,
  selectedRoomId,
  tableQuery,
  subjectFilter,
  subjects,
  tableDiscovery,
  onTableQueryChange,
  onSubjectFilterChange,
  onClearFilters,
  onSwitchToHall,
  onQuickStudy,
  onOpenFriends,
  onPreviewTable,
  onRetryTables,
  headingRef,
}) => {
  const searchId = React.useId();

  return (
    <div className="min-h-dvh bg-surface text-fg">
      <div className="mx-auto max-w-4xl px-4 md:px-6 pt-4 md:pt-8 pb-12">
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl md:text-3xl font-display font-bold text-fg outline-none"
            >
              Explore
            </h1>
            <p className="mt-1 text-sm text-fg-muted">
              The same tables as the 3D hall, as a list.
            </p>
          </div>
          {onSwitchToHall && (
            <Button type="button" variant="secondary" onClick={onSwitchToHall}>
              <Box className="size-4" aria-hidden="true" />
              <span>3D hall</span>
            </Button>
          )}
        </header>

        <div className="mt-4 md:mt-6 flex flex-col gap-3 md:flex-row md:items-end md:gap-4">
          <div className="flex-1 min-w-0">
            <Label htmlFor={searchId} className="mb-2">
              Find a table
            </Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-fg-muted"
                aria-hidden="true"
              />
              <Input
                id={searchId}
                type="search"
                value={tableQuery}
                onChange={(e) => onTableQueryChange(e.target.value)}
                placeholder="Name"
                className="pl-12"
              />
            </div>
          </div>

          <div
            role="group"
            aria-label="Filter by subject"
            className="inline-flex flex-nowrap overflow-x-auto max-w-full items-center gap-1 rounded-full bg-surface-2 p-1 self-start md:self-auto"
          >
            {subjects.map((subject) => {
              const active = subjectFilter.toLowerCase() === subject.toLowerCase();
              return (
                <button
                  key={subject}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSubjectFilterChange(subject)}
                  className={cn(
                    'shrink-0 min-h-11 min-w-11 rounded-full px-4 py-2 text-sm whitespace-nowrap',
                    active
                      ? 'bg-surface-3 font-bold text-fg'
                      : 'font-normal text-fg-muted enabled:hover:text-fg',
                  )}
                >
                  {subject}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button type="button" variant="default" onClick={onQuickStudy}>
              Quick study
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={(e) => onOpenFriends(e.currentTarget)}
            >
              Friends
            </Button>
          </div>
        </div>

        <Card className="mt-4 md:mt-6 p-0 md:p-0 overflow-hidden">
          {tableDiscovery.status === 'pending' ? (
            <div role="status" className="p-6 text-center text-sm text-fg-muted">
              Loading tables…
            </div>
          ) : tableDiscovery.status === 'error' ? (
            <div role="alert" className="bg-danger-tint p-6 flex flex-col items-start gap-3">
              <p className="text-sm font-bold text-danger">
                {tableDiscovery.errorMessage || "Couldn't load tables."}
              </p>
              <Button type="button" variant="secondary" onClick={onRetryTables}>
                Retry
              </Button>
            </div>
          ) : filteredTables.length === 0 ? (
            <div className="p-6 flex flex-col items-start gap-3">
              <p className="text-sm text-fg-muted">No matching tables.</p>
              <Button type="button" variant="secondary" onClick={onClearFilters}>
                Clear filters
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {filteredTables.map((table) => {
                const isSelected = table.roomId === selectedRoomId;
                return (
                  <li
                    key={table.roomId}
                    className={cn(
                      'flex items-center justify-between gap-4 p-4 md:px-6',
                      isSelected && 'bg-surface-2',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p
                          className="text-base font-bold text-fg break-words line-clamp-2"
                          title={table.title}
                        >
                          {table.title}
                        </p>
                        {isSelected && <Badge variant="primary">Selected</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-fg-muted tabular-nums">
                        {table.subject} · {formatOccupancy(table.onlineCount, table.maxCapacity)} ·{' '}
                        {formatListPhaseLabel(table.phase)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="soft"
                      aria-label={`Preview ${table.title}`}
                      onClick={(e) => onPreviewTable(table.roomId, e.currentTarget)}
                    >
                      Preview
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
};
