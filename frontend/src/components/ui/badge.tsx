import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full h-6 px-2 text-xs font-normal whitespace-nowrap [&>svg]:pointer-events-none',
  {
    variants: {
      variant: {
        neutral: 'bg-surface-3 text-fg-muted',
        primary: 'bg-primary-tint text-primary',
        accent: 'bg-accent-tint text-accent',
        success: 'bg-success-tint text-success',
        warning: 'bg-warning-tint text-warning',
        danger: 'bg-danger-tint text-danger',
        info: 'bg-info-tint text-info',
        secondary: 'bg-surface-3 text-fg-muted',
        outline: 'bg-surface-3 text-fg-muted',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

/** The badge colour of an achievement's rarity. */
export function rarityVariant(rarity: string) {
  if (rarity === 'rare') return 'accent';
  if (rarity === 'epic') return 'primary';
  if (rarity === 'legendary') return 'warning';
  return 'neutral';
}

function Badge({
  className,
  variant = 'neutral',
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export type CategoryBadgeVariant = 'primary' | 'accent' | 'neutral';

export function getCategoryBadgeVariant(category?: string | null): CategoryBadgeVariant {
  if (category === 'programming') return 'primary';
  if (category === 'engineering') return 'accent';
  return 'neutral';
}

export { Badge };
