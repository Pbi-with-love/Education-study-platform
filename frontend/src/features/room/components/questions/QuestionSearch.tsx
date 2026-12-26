import React, { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { cn } from '../../../../lib/utils';

interface QuestionSearchProps {
  value: string;
  onChange: (value: string) => void;
  resultSummary?: string;
}

export const QuestionSearch: React.FC<QuestionSearchProps> = ({
  value,
  onChange,
  resultSummary,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div>
      <Label htmlFor="room-questions-search" className="mb-2">
        Search loaded questions
      </Label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-fg-subtle">
          <Search size={16} aria-hidden="true" />
        </span>
        <Input
          ref={inputRef}
          id="room-questions-search"
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Search questions or answers..."
          className={cn(
            'h-11 pl-12 rounded-xl text-sm [&::-webkit-search-cancel-button]:hidden',
            value ? 'pr-12' : 'pr-4',
          )}
        />
        {value.length > 0 && (
          <button
            type="button"
            aria-label="Clear search"
            title="Clear search"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
            className="absolute inset-y-0 right-0 my-auto size-11 flex items-center justify-center rounded-xl text-fg-subtle transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] enabled:hover:bg-surface-2-hover enabled:hover:text-fg enabled:active:bg-surface-3"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {resultSummary && (
        <p role="status" aria-live="polite" className="sr-only">
          {resultSummary}
        </p>
      )}
    </div>
  );
};
