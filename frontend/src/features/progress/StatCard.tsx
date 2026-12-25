import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';

export interface StatCardProps {
  label: string;
  icon: ReactNode;
  hint?: string;
  state: 'loading' | 'failed' | 'ready';
  value?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
}

/** Single stat cell intended to live inside a shared Card grid (no nested Card). */
export function StatCard({
  label,
  icon,
  hint,
  state,
  value,
  onRetry,
  isRetrying = false,
}: StatCardProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm text-fg-muted">
        <span aria-hidden="true" className="shrink-0">
          {icon}
        </span>
        <span>{label}</span>
      </div>

      {state === 'loading' && (
        <div aria-hidden="true" className="h-8 w-24 rounded-full bg-surface-3" />
      )}

      {state === 'failed' && (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">Not loaded</p>
          {onRetry && (
            <div>
              <Button type="button" variant="ghost" onClick={onRetry} disabled={isRetrying}>
                {isRetrying && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                Try again
              </Button>
            </div>
          )}
        </div>
      )}

      {state === 'ready' && (
        <p className="text-2xl font-display font-bold text-fg tabular-nums">{value}</p>
      )}

      {hint && <p className="text-xs text-fg-muted">{hint}</p>}
    </div>
  );
}
