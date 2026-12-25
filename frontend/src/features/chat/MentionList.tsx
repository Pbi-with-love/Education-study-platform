import React, { useEffect, useRef } from 'react';
import type { MentionCandidate } from './mentions';

export interface MentionListProps {
  id: string;
  candidates: readonly MentionCandidate[];
  activeIndex: number;
  getOptionId: (index: number) => string;
  onSelect: (candidate: MentionCandidate) => void;
  onHighlight?: (index: number) => void;
}

export const MentionList: React.FC<MentionListProps> = ({
  id,
  candidates,
  activeIndex,
  getOptionId,
  onSelect,
  onHighlight,
}) => {
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const activeEl = optionRefs.current[activeIndex];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, candidates.length]);

  if (candidates.length === 0) return null;

  return (
    <div
      id={id}
      role="listbox"
      aria-label="Mention suggestions"
      className="absolute bottom-full left-0 right-0 z-50 mb-2 max-h-48 overflow-y-auto rounded-2xl bg-surface-1 border border-line p-2"
      style={{ boxShadow: 'var(--shadow-overlay)' }}
    >
      {candidates.map((person, index) => {
        const isSelected = index === activeIndex;
        return (
          <div
            key={person.userId}
            ref={(el) => {
              optionRefs.current[index] = el;
            }}
            id={getOptionId(index)}
            role="option"
            aria-selected={isSelected}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(person);
            }}
            onMouseEnter={() => onHighlight?.(index)}
            className={`min-h-11 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ${
              isSelected ? 'bg-primary-tint text-fg' : 'text-fg hover:bg-surface-2'
            }`}
          >
            <span className="truncate font-bold text-fg" title={person.displayName}>
              {person.displayName}
            </span>
            <span className="truncate text-xs text-fg-muted shrink-0" title={`@${person.username}`}>
              @{person.username}
            </span>
          </div>
        );
      })}
    </div>
  );
};
