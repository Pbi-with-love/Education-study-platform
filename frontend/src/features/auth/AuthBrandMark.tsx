import React from 'react';
import { Zap } from 'lucide-react';
import { cn } from '../../lib/utils';

interface AuthBrandMarkProps {
  compact?: boolean;
  className?: string;
}

export const AuthBrandMark: React.FC<AuthBrandMarkProps> = ({
  compact = false,
  className,
}) => (
  <div className={cn('flex items-center gap-3', className)}>
    <div
      data-gradient="mark"
      className={cn(
        'bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center shrink-0',
        compact ? 'size-9 rounded-lg' : 'size-11 rounded-xl',
      )}
    >
      <Zap size={compact ? 18 : 20} aria-hidden="true" />
    </div>
    <span className="font-display font-bold text-xl text-fg">NEXUS</span>
  </div>
);
