import { useCallback, useState } from 'react';
import { toast } from 'sonner';

function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const source = navigator.platform || navigator.userAgent || '';
  return /Mac|iPhone|iPad|iPod/i.test(source);
}

export function useCopyLink() {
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
        toast('Link copied');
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
    [],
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
