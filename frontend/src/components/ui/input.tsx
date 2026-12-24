import * as React from 'react';
import { cn } from '../../lib/utils';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-12 w-full min-w-0 rounded-xl bg-surface-2 border border-control px-4 py-2 text-base font-normal text-fg placeholder:text-fg-subtle hover:border-fg-muted transition-colors duration-150 selection:bg-primary selection:text-primary-ink aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
