import React, { useEffect, useId, useRef, useState } from 'react';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';

const DELAY_MS = 300;

interface SearchFieldProps {
  label: string;
  /** The word in the address. */
  value: string;
  maxLength: number;
  onSearch: (word: string) => void;
}

export const SearchField: React.FC<SearchFieldProps> = ({ label, value, maxLength, onSearch }) => {
  const id = useId();
  const [text, setText] = useState(value);
  const sentRef = useRef(value);
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  // Back and Forward change the word from outside.
  useEffect(() => {
    if (value === sentRef.current) return;
    sentRef.current = value;
    setText(value);
  }, [value]);

  useEffect(() => {
    const word = text.trim();
    if (word === sentRef.current) return undefined;
    const timer = window.setTimeout(() => {
      sentRef.current = word;
      onSearchRef.current(word);
    }, DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  return (
    <div className="w-full max-w-md">
      <Label htmlFor={id} className="block mb-2">
        {label}
      </Label>
      <Input
        id={id}
        type="search"
        maxLength={maxLength}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  );
};
