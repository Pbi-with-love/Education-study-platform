import React, { useRef, useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';

interface PasswordFieldProps {
  value: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  isRegister: boolean;
}

const PASSWORD_HINT_ID = 'auth-password-hint';

export const PasswordField: React.FC<PasswordFieldProps> = ({
  value,
  onChange,
  isRegister,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const toggleLabel = showPassword ? 'Hide password' : 'Show password';

  return (
    <div>
      <Label htmlFor="auth-password" className="mb-2">
        Password
      </Label>
      <div className="relative">
        <Lock
          size={18}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg-subtle"
          aria-hidden="true"
        />
        <Input
          ref={inputRef}
          id="auth-password"
          type={showPassword ? 'text' : 'password'}
          name="password"
          value={value}
          onChange={onChange}
          autoComplete={isRegister ? 'new-password' : 'current-password'}
          placeholder={isRegister ? 'Create a password' : 'Enter your password'}
          aria-describedby={isRegister ? PASSWORD_HINT_ID : undefined}
          className="pl-12 pr-12"
          required
        />
        <div className="absolute right-1 inset-y-0 flex items-center">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-pressed={showPassword}
            title={toggleLabel}
            onMouseDown={(event) => {
              if (document.activeElement === inputRef.current) {
                event.preventDefault();
              }
            }}
            onClick={() => setShowPassword((prev) => !prev)}
          >
            <span className="sr-only">{toggleLabel}</span>
            {showPassword ? (
              <EyeOff size={18} aria-hidden="true" />
            ) : (
              <Eye size={18} aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>
      {isRegister && (
        <p id={PASSWORD_HINT_ID} className="mt-1 text-xs text-fg-muted">
          At least 8 characters.
        </p>
      )}
    </div>
  );
};
