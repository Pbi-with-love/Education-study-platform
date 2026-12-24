import * as React from 'react';
import { cn } from '../../lib/utils';

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex min-h-24 w-full rounded-xl bg-surface-2 border border-control px-4 py-3 text-base font-normal text-fg placeholder:text-fg-subtle enabled:hover:border-fg-muted transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] aria-invalid:border-danger disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
