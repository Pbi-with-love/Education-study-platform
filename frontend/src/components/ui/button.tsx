import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-xl text-base font-bold whitespace-nowrap transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-ink hover:bg-primary-hover active:bg-primary-active',
        soft: 'bg-primary-tint text-primary hover:bg-primary-tint-hover active:bg-surface-3',
        secondary: 'bg-surface-2 border border-control text-fg hover:bg-surface-3 active:bg-surface-3',
        light: 'bg-surface-2 border border-control text-fg hover:bg-surface-3 active:bg-surface-3',
        ghost: 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-3',
        destructive: 'bg-danger-tint text-danger hover:bg-danger hover:text-primary-ink',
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
