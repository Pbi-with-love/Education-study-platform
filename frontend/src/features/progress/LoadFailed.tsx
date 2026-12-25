import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardTitle } from '../../components/ui/card';

export interface LoadFailedProps {
  title?: string;
  icon?: ReactNode;
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
}

/** Error fallback card with an accessible alert region and retry action. */
export function LoadFailed({
  title,
  icon,
  message,
  onRetry,
  isRetrying = false,
}: LoadFailedProps) {
  return (
    <Card>
      {title && (
        <CardTitle className="mb-4 flex items-center gap-2">
          {icon}
          {title}
        </CardTitle>
      )}
      <div role="alert" className="mb-4 space-y-1">
        <p className="text-sm font-bold text-fg">Could not load this.</p>
        <p className="text-sm text-fg-muted max-w-prose">{message}</p>
      </div>
      <Button type="button" variant="secondary" onClick={onRetry} disabled={isRetrying}>
        {isRetrying && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
        Try again
      </Button>
    </Card>
  );
}
