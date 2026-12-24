import * as React from 'react';
import { cn } from '../../lib/utils';

function Page({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8 pt-6 md:pt-8 pb-24 md:pb-8',
        className,
      )}
      {...props}
    />
  );
}

interface PageHeaderProps extends React.ComponentProps<'header'> {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

function PageHeader({
  title,
  description,
  action,
  className,
  ...props
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'mb-6 md:mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
      {...props}
    >
      <div>
        <h2 className="text-2xl md:text-3xl font-display font-bold text-fg">{title}</h2>
        {description && (
          <p className="mt-2 text-sm text-fg-muted max-w-prose">{description}</p>
        )}
      </div>
      {action}
    </header>
  );
}

export { Page, PageHeader };
