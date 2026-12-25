import { useState, type ReactNode } from 'react';
import { Button } from './button';

/** Keeps content out of the page until the reader asks for it. */
export function Cover({
  text,
  buttonLabel,
  children,
  onShow,
}: {
  text: string;
  buttonLabel: string;
  children: ReactNode;
  onShow?: () => void;
}) {
  const [shown, setShown] = useState(false);
  if (shown) return children;
  return (
    <div className="space-y-3 rounded-xl bg-surface-2 p-4">
      <p className="text-sm text-fg-muted">{text}</p>
      <Button type="button" variant="secondary" onClick={() => {
        setShown(true);
        onShow?.();
      }}>
        {buttonLabel}
      </Button>
    </div>
  );
}
