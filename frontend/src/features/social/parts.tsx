import { AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

/** A router link that looks like a secondary button. */
export const LINK_BUTTON =
  'inline-flex min-h-11 items-center justify-center rounded-xl border border-control bg-surface-2 px-4 text-base font-bold text-fg hover:bg-surface-2-hover active:translate-y-px motion-reduce:active:translate-y-0 active:bg-surface-2-active';

export function RowsSkeleton({ label }: { label: string }) {
  return (
    <Card>
      <span role="status" className="sr-only">{label}</span>
      <div aria-hidden="true" className="space-y-4">
        {['first', 'second', 'third'].map((row) => (
          <div key={row} className="h-12 rounded-xl bg-surface-3" />
        ))}
      </div>
    </Card>
  );
}

export function ActionError({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger">
      <AlertCircle size={16} className="mt-1 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function LoadMore({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <Button type="button" variant="secondary" disabled={busy} onClick={onClick}>
      {busy ? 'Loading...' : 'Load more'}
    </Button>
  );
}
