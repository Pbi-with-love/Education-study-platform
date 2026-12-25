import type { ReactNode } from 'react';

interface RadioOption {
  value: string;
  label: ReactNode;
  help?: ReactNode;
}

interface RadioRowsProps {
  name: string;
  value: string;
  options: RadioOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function RadioRows({
  name,
  value,
  options,
  onChange,
  disabled = false,
}: RadioRowsProps) {
  return (
    <div className="space-y-1">
      {options.map((option) => (
        <label
          key={option.value}
          className={`min-h-11 flex ${
            option.help ? 'items-start' : 'items-center'
          } gap-2 px-3 py-2 rounded-xl text-fg transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] has-[:checked]:bg-surface-2 has-[input:enabled]:hover:bg-surface-2-hover`}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={disabled}
            onChange={() => onChange(option.value)}
            className={option.help ? 'accent-primary mt-1 shrink-0' : 'accent-primary shrink-0'}
          />
          <span className="min-w-0">
            <span className="block text-sm font-bold">{option.label}</span>
            {option.help && <span className="block text-xs text-fg-muted">{option.help}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}
