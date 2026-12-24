import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-xl text-base font-bold whitespace-nowrap disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-ink enabled:hover:bg-primary-hover enabled:active:bg-primary-active',
        soft: 'bg-primary-tint text-primary enabled:hover:bg-primary-tint-hover enabled:active:bg-primary-tint-active',
        secondary: 'bg-surface-2 border border-control text-fg enabled:hover:bg-surface-2-hover enabled:hover:border-fg-muted enabled:active:bg-surface-2-active',
        ghost: 'text-fg-muted enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:active:bg-surface-3 enabled:active:text-fg',
        destructive: 'bg-danger-tint text-danger enabled:hover:bg-danger enabled:hover:text-primary-ink enabled:active:bg-danger-active enabled:active:text-primary-ink',
      },
      size: {
        default: 'min-h-11 px-4 py-2',
        lg: 'min-h-12 px-6 py-3',
        icon: 'size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants>) {
  return (
    <button
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button };
