import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { CardTitle } from '../../components/ui/card';

/** How a part's own query stands: a number is shown only when it is `loaded`. */
export type PartStatus = 'loading' | 'loaded' | 'failed';

export const BlockTitle: React.FC<{
  icon: LucideIcon;
  children: React.ReactNode;
  ref?: React.Ref<HTMLHeadingElement>;
}> = ({ icon: Icon, children, ref }) => (
  <CardTitle ref={ref} tabIndex={-1} className="flex items-center gap-2">
    <Icon size={20} className="shrink-0 text-accent" aria-hidden="true" />
    {children}
  </CardTitle>
);

export const PartFailed: React.FC<{ onRetry: () => void; message?: string }> = ({
  onRetry,
  message = 'Could not load this.',
}) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
    <p role="alert" className="text-sm text-fg-muted">
      {message}
    </p>
    <Button type="button" variant="ghost" onClick={onRetry}>
      Try again
    </Button>
  </div>
);

export const GreyLine: React.FC<{ className?: string }> = ({ className = 'w-48' }) => (
  <div aria-hidden="true" className={`h-4 max-w-full rounded-lg bg-surface-3 ${className}`} />
);
