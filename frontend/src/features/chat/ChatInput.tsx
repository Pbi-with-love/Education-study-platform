import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { cn } from '../../lib/utils';
import { MentionList } from './MentionList';
import { filterCandidates, insert, query, type MentionCandidate } from './mentions';

export interface ChatInputProps {
  id?: string;
  label?: string;
  'aria-label'?: string;
  value: string;
  onChange: (value: string) => void;
  mentionCandidates?: readonly MentionCandidate[];
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  className?: string;
  inputClassName?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  id,
  label,
  'aria-label': ariaLabel,
  value,
  onChange,
  mentionCandidates = [],
  placeholder,
  disabled = false,
  maxLength,
  className,
  inputClassName,
  onKeyDown,
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listboxId = `${inputId}-mention-list`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastInternalValueRef = useRef(value);
  const pendingCaretRef = useRef<number | null>(null);

  const [caret, setCaret] = useState(value.length);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedStart, setDismissedStart] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (value !== lastInternalValueRef.current) {
      lastInternalValueRef.current = value;
      setCaret(value.length);
      setDismissedStart(null);
      setActiveIndex(0);
    }
  }, [value]);

  useLayoutEffect(() => {
    const nextPos = pendingCaretRef.current;
    if (nextPos === null || !inputRef.current) return;
    pendingCaretRef.current = null;
    if (document.activeElement !== inputRef.current) {
      inputRef.current.focus();
    }
    inputRef.current.setSelectionRange(nextPos, nextPos);
  }, [value]);

  const effectiveCaret =
    value === lastInternalValueRef.current ? Math.min(caret, value.length) : value.length;

  const activeQuery = useMemo(
    () => (disabled ? null : query(value, effectiveCaret)),
    [disabled, value, effectiveCaret],
  );

  useEffect(() => {
    if (!activeQuery && dismissedStart !== null) {
      setDismissedStart(null);
    }
  }, [activeQuery, dismissedStart]);

  const filtered = useMemo(() => {
    if (!activeQuery || mentionCandidates.length === 0) return [];
    if (dismissedStart !== null && activeQuery.start === dismissedStart) return [];
    return filterCandidates(mentionCandidates, activeQuery.text);
  }, [activeQuery, dismissedStart, mentionCandidates]);

  const isOpen = focused && filtered.length > 0;
  const clampedIndex = isOpen ? Math.min(activeIndex, filtered.length - 1) : 0;
  const getOptionId = (index: number) => `${listboxId}-option-${index}`;

  function pickCandidate(candidate: MentionCandidate) {
    if (!activeQuery) return;
    const result = insert(value, activeQuery, candidate.username);
    lastInternalValueRef.current = result.text;
    pendingCaretRef.current = result.caret;
    setCaret(result.caret);
    setDismissedStart(activeQuery.start);
    setActiveIndex(0);
    onChange(result.text);
  }

  function syncCaretFromElement(el: HTMLInputElement) {
    const nextCaret = el.selectionStart ?? el.value.length;
    setCaret(nextCaret);
    const nextQuery = query(el.value, nextCaret);
    if (!nextQuery || (dismissedStart !== null && nextQuery.start !== dismissedStart)) {
      setDismissedStart(null);
    }
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;
    const nextCaret = event.target.selectionStart ?? nextValue.length;
    lastInternalValueRef.current = nextValue;
    setCaret(nextCaret);
    setActiveIndex(0);

    const nextQuery = query(nextValue, nextCaret);
    if (!nextQuery || (dismissedStart !== null && nextQuery.start !== dismissedStart)) {
      setDismissedStart(null);
    }

    onChange(nextValue);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (isOpen && activeQuery) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % filtered.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const selected = filtered[clampedIndex];
        if (selected) pickCandidate(selected);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setDismissedStart(activeQuery.start);
        return;
      }
    }

    onKeyDown?.(event);
  }

  return (
    <div className={cn('relative flex-1 min-w-0', className)}>
      {label ? (
        <Label htmlFor={inputId} className="sr-only">
          {label}
        </Label>
      ) : null}
      {isOpen && (
        <MentionList
          id={listboxId}
          candidates={filtered}
          activeIndex={clampedIndex}
          getOptionId={getOptionId}
          onSelect={pickCandidate}
          onHighlight={setActiveIndex}
        />
      )}
      <Input
        ref={inputRef}
        id={inputId}
        aria-label={!label ? ariaLabel : undefined}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={isOpen ? getOptionId(clampedIndex) : undefined}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={(e) => syncCaretFromElement(e.currentTarget)}
        onKeyUp={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
            syncCaretFromElement(e.currentTarget);
          }
        }}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={maxLength}
        className={inputClassName}
      />
    </div>
  );
};
