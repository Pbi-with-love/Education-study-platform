import React, { useState } from 'react';
import { Button } from '../../components/ui/button';
import { isLongText } from './rules';

export const FoldedText: React.FC<{ text: string }> = ({ text }) => {
  const [open, setOpen] = useState(false);
  const long = isLongText(text);
  return (
    <>
      <div className="rounded-xl bg-surface-2 p-3 text-sm text-fg">
        <p className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${long && !open ? 'line-clamp-6' : ''}`}>
          {text}
        </p>
      </div>
      {long && (
        <Button type="button" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show more'}
        </Button>
      )}
    </>
  );
};
