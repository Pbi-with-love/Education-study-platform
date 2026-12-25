import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Input } from './input';

function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const source = navigator.platform || navigator.userAgent || '';
  return /Mac|iPhone|iPad|iPod/i.test(source);
}

export function useCopyLink(copiedText = 'Link copied') {
  const [needsManualCopy, setNeedsManualCopy] = useState<string | null>(null);
  const shortcutText = isApplePlatform() ? 'Press Command+C to copy' : 'Press Ctrl+C to copy';

  const copy = useCallback(
    async (text: string, key: string, inputEl?: HTMLInputElement | null): Promise<boolean> => {
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error('Clipboard unavailable');
        }
        await navigator.clipboard.writeText(text);
        setNeedsManualCopy(null);
        toast(copiedText);
        return true;
      } catch {
        setNeedsManualCopy(key);
        if (inputEl) {
          inputEl.focus();
          inputEl.select();
        }
        return false;
      }
    },
    [copiedText],
  );

  const clearManualCopy = useCallback(() => {
    setNeedsManualCopy(null);
  }, []);

  return {
    copy,
    needsManualCopy,
    shortcutText,
    clearManualCopy,
  };
}

interface CopyLinkFieldProps {
  ref?: (el: HTMLInputElement | null) => void;
  url: string;
  label: string;
  /** The clipboard refused: the field takes focus, selected, with the hint under it. */
  manual: boolean;
  hint: string;
  note: string;
}

export const CopyLinkField: React.FC<CopyLinkFieldProps> = ({ ref, url, label, manual, hint, note }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  // The end of the link holds the code, so that end stays in view.
  useEffect(() => {
    const el = inputRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  });

  useEffect(() => {
    if (!manual) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [manual, url]);

  return (
    <>
      <Input
        ref={(el) => {
          inputRef.current = el;
          ref?.(el);
        }}
        readOnly
        value={url}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="space-y-1">
        {manual && (
          <p aria-live="polite" className="text-xs text-fg-muted">
            {hint}
          </p>
        )}
        <p className="text-xs text-fg-muted">{note}</p>
      </div>
    </>
  );
};
