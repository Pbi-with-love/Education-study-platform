import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { TopicsResponse } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select';
import { ROOM_STATE_LABELS } from '../../../lib/roomState';
import { cn } from '../../../lib/utils';
import type { RoomFilters } from '../filters';

const MOBILE_QUERY = '(max-width: 639px)';
const MOBILE_FILTERS_PANEL_ID = 'explore-mobile-filters';

function useIsMobileViewport(onViewportChange?: (nextIsMobile: boolean) => void): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_QUERY).matches
      : false,
  );
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(MOBILE_QUERY);
    setIsMobile(mql.matches);
    const onChange = (event: MediaQueryListEvent) => {
      onViewportChangeRef.current?.(event.matches);
      setIsMobile(event.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    mql.addListener?.(onChange);
    return () => mql.removeListener?.(onChange);
  }, []);

  return isMobile;
}

interface FilterBarProps {
  search: string;
  filters: RoomFilters;
  topics: TopicsResponse['topics'];
  showSort?: boolean;
  onSearchChange: (value: string) => void;
  onFilterChange: (change: Pick<RoomFilters, 'topic' | 'level' | 'state' | 'sort'>) => void;
  onClear?: () => void;
  quickStudy: ReactNode;
  viewSwitch?: ReactNode;
}

const LEVELS = [
  ['beginner', 'Beginner'],
  ['intermediate', 'Intermediate'],
  ['advanced', 'Advanced'],
] as const;

const STATES = ['open', 'focusing', 'break'] as const;

type FilterSelectsProps = Pick<FilterBarProps, 'filters' | 'topics' | 'showSort' | 'onFilterChange'> & {
  topicRef?: React.Ref<HTMLButtonElement>;
};

/** Topic, level, state and sort: the same controls in the list and in the hall's search. */
export const FilterSelects: React.FC<FilterSelectsProps> = ({
  filters,
  topics,
  showSort = false,
  onFilterChange,
  topicRef,
}) => {
  const isUnknownTopic = filters.topic && !topics.some((topic) => topic.slug === filters.topic);
  return (
    <>
        <Select
          value={filters.topic ?? 'all'}
          onValueChange={(value) => onFilterChange({ topic: value === 'all' ? undefined : value })}
        >
          <SelectTrigger
            ref={topicRef}
            aria-label="Topic"
            className="col-span-2 w-full sm:w-44"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-80">
            <SelectItem value="all">All topics</SelectItem>
            {topics.map((topic) => (
              <SelectItem key={topic.slug} value={topic.slug}>
                {topic.name}
              </SelectItem>
            ))}
            {isUnknownTopic && <SelectItem value={filters.topic!}>{filters.topic}</SelectItem>}
          </SelectContent>
        </Select>
        <Select
          value={filters.level ?? 'all'}
          onValueChange={(value) =>
            onFilterChange({ level: LEVELS.find(([level]) => level === value)?.[0] })
          }
        >
          <SelectTrigger aria-label="Level" className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="all">All levels</SelectItem>
            {LEVELS.map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.state ?? 'all'}
          onValueChange={(value) =>
            onFilterChange({ state: STATES.find((state) => state === value) })
          }
        >
          <SelectTrigger aria-label="State" className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="all">Any state</SelectItem>
            {STATES.map((value) => (
              <SelectItem key={value} value={value}>
                {ROOM_STATE_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {showSort && (
          <Select
            value={filters.sort ?? 'for_you'}
            onValueChange={(value) =>
              onFilterChange({ sort: value === 'popular' ? 'popular' : undefined })
            }
          >
            <SelectTrigger aria-label="Sort" className="col-span-2 w-full sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="for_you">For you</SelectItem>
              <SelectItem value="popular">Most people</SelectItem>
            </SelectContent>
          </Select>
        )}
    </>
  );
};

export const FilterBar: React.FC<FilterBarProps> = ({
  search,
  filters,
  topics,
  showSort = false,
  onSearchChange,
  onFilterChange,
  onClear,
  quickStudy,
  viewSwitch,
}) => {
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const filtersPanelRef = useRef<HTMLDivElement>(null);
  const filtersToggleRef = useRef<HTMLButtonElement>(null);
  const topicTriggerRef = useRef<HTMLButtonElement>(null);
  const moveFocusToTopicRef = useRef(false);

  const isMobile = useIsMobileViewport((nextIsMobile) => {
    if (nextIsMobile) {
      if (filtersPanelRef.current?.contains(document.activeElement)) {
        setMobileFiltersOpen(true);
      }
      return;
    }
    if (document.activeElement === filtersToggleRef.current) {
      moveFocusToTopicRef.current = true;
    }
  });

  useLayoutEffect(() => {
    if (!isMobile && moveFocusToTopicRef.current) {
      moveFocusToTopicRef.current = false;
      topicTriggerRef.current?.focus();
    }
  }, [isMobile]);

  const activeSecondaryFilterCount = [filters.topic, filters.level, filters.state].filter(
    Boolean,
  ).length;
  return (
    <div className="grid grid-cols-2 gap-2 mb-3 sm:mb-4 sm:gap-3 sm:flex sm:flex-wrap sm:items-center">
      <div className="col-span-2 flex flex-wrap gap-2 sm:contents">
        <div className="flex-1 sm:flex-none sm:border-r sm:border-line sm:pr-3 sm:shrink-0">
          {quickStudy}
        </div>
        {viewSwitch}
      </div>
      {/* The top bar hides its search on phones; both edit the same q. */}
      {isMobile && (
        <div className="col-span-2 flex items-center gap-2">
          <Input
            className="min-w-0 flex-1"
            aria-label="Search rooms"
            placeholder="Search rooms..."
            maxLength={100}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
          <Button
            ref={filtersToggleRef}
            type="button"
            variant="secondary"
            aria-expanded={mobileFiltersOpen}
            aria-controls={MOBILE_FILTERS_PANEL_ID}
            className="shrink-0"
            onClick={() => setMobileFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={20} aria-hidden="true" />
            <span>Filters</span>
            {activeSecondaryFilterCount > 0 && (
              <Badge variant="primary" className="tabular-nums">
                {activeSecondaryFilterCount}
              </Badge>
            )}
          </Button>
        </div>
      )}
      <div
        ref={filtersPanelRef}
        id={MOBILE_FILTERS_PANEL_ID}
        hidden={isMobile && !mobileFiltersOpen}
        className={cn(
          isMobile && !mobileFiltersOpen ? 'hidden' : 'col-span-2 grid grid-cols-2 gap-3 pt-1',
          'sm:contents',
        )}
      >
        <FilterSelects
          filters={filters}
          topics={topics}
          showSort={showSort}
          onFilterChange={onFilterChange}
          topicRef={topicTriggerRef}
        />
      </div>
      {onClear && (
        <Button type="button" variant="ghost" className="col-span-2 sm:ml-auto" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
};
