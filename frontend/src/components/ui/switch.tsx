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
      className={`inline-flex h-11 w-11 shrink-0 items-center rounded-full text-fg-muted enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:active:bg-surface-3 enabled:active:text-fg disabled:opacity-60 disabled:cursor-not-allowed ${className}`}
    >
      <span
        aria-hidden="true"
        className={`flex h-6 w-11 items-center rounded-full px-px ${
          checked ? 'bg-primary border border-primary' : 'bg-surface-3 border border-control'
        }`}
      >
        <span
          className={`block size-5 rounded-full motion-safe:transition-transform duration-150 ease-interact ${
            checked ? 'translate-x-5 bg-primary-ink' : 'bg-fg-muted'
          }`}
        />
      </span>
    </button>
  ),
);

Switch.displayName = 'Switch';
