import * as React from 'react';

interface SwitchProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
}

export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked, onCheckedChange, label, className = '', disabled, ...props }, ref) => (
    <button
      {...props}
      ref={ref}
      type="button"
      role="switch"
      aria-label={props['aria-label'] ?? label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onCheckedChange(!checked);
      }}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-control bg-surface-3 transition-colors duration-150 ease-interact disabled:cursor-not-allowed ${
        checked ? 'bg-primary-tint' : ''
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`block size-4 rounded-full transition-transform duration-150 ease-interact ${
          checked
            ? 'translate-x-6 bg-primary'
            : 'translate-x-1 bg-fg-muted'
        }`}
      />
    </button>
  ),
);

Switch.displayName = 'Switch';
