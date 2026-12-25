import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Login from '../../src/pages/Login';
import type { AuthMode } from '../../src/types/ui';

function AuthHarness({
  initialMode = 'login',
  isSubmitting = false,
  errorMessage = '',
  onSubmit = vi.fn().mockResolvedValue(undefined),
  onBack = vi.fn(),
}: {
  initialMode?: AuthMode;
  isSubmitting?: boolean;
  errorMessage?: string;
  onSubmit?: () => Promise<void>;
  onBack?: () => void;
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  return (
    <Login
      mode={mode}
      onModeChange={setMode}
      onBack={onBack}
      onSubmit={onSubmit}
      isSubmitting={isSubmitting}
      errorMessage={errorMessage}
    />
  );
}

describe('Auth page redesign (Spec 057)', () => {
  it('toggles password visibility with aria-pressed, 44px icon button, and keeps focus', async () => {
    const user = userEvent.setup();
    render(<AuthHarness initialMode="login" />);

    const passwordInput = screen.getByLabelText('Password');
    expect(passwordInput).toHaveAttribute('type', 'password');

    const toggleButton = screen.getByRole('button', { name: /Show password/i });
    expect(toggleButton).toHaveAttribute('aria-pressed', 'false');
    expect(toggleButton).toHaveAttribute('data-size', 'icon');

    // Focusing input and clicking toggle keeps focus on the input
    await user.click(passwordInput);
    expect(passwordInput).toHaveFocus();
    await user.click(toggleButton);

    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(toggleButton).toHaveAttribute('aria-pressed', 'true');
    expect(toggleButton).toHaveAccessibleName(/Hide password/i);
    expect(passwordInput).toHaveFocus();

    // Activating via keyboard keeps focus on the toggle button
    toggleButton.focus();
    await user.keyboard('{Enter}');
    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(toggleButton).toHaveAttribute('aria-pressed', 'false');
    expect(toggleButton).toHaveFocus();
  });

  it('sets proper autocomplete attributes on login and register fields', async () => {
    const user = userEvent.setup();
    render(<AuthHarness initialMode="login" />);

    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');

    await user.click(screen.getByRole('tab', { name: /^Register$/i }));

    expect(screen.getByLabelText('Username')).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText('Display name')).toHaveAttribute('autocomplete', 'name');
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'new-password');
  });

  it('shows the password hint tied to the field only on register, never on login', async () => {
    const user = userEvent.setup();
    render(<AuthHarness initialMode="login" />);

    const loginPassword = screen.getByLabelText('Password');
    expect(loginPassword).not.toHaveAttribute('placeholder', 'Minimum 8 characters');
    expect(loginPassword).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(/At least 8 characters/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^Register$/i }));

    const registerPassword = screen.getByLabelText('Password');
    const hint = screen.getByText(/At least 8 characters/i);
    expect(hint).toBeInTheDocument();
    expect(hint.id).toBeTruthy();
    expect(registerPassword).toHaveAttribute('aria-describedby', hint.id);
    expect(registerPassword).toHaveAccessibleDescription(/At least 8 characters/i);
  });

  it('keeps typed values when switching between Login and Register tabs', async () => {
    const user = userEvent.setup();
    render(<AuthHarness initialMode="login" />);

    await user.type(screen.getByLabelText('Email'), 'learner@example.com');
    await user.type(screen.getByLabelText('Password'), 'secret123');

    await user.click(screen.getByRole('tab', { name: /^Register$/i }));
    expect(screen.getByLabelText('Email')).toHaveValue('learner@example.com');
    expect(screen.getByLabelText('Password')).toHaveValue('secret123');

    await user.type(screen.getByLabelText('Username'), 'learner1');
    await user.type(screen.getByLabelText('Display name'), 'Learner One');

    await user.click(screen.getByRole('tab', { name: /^Login$/i }));
    expect(screen.getByLabelText('Email')).toHaveValue('learner@example.com');
    expect(screen.getByLabelText('Password')).toHaveValue('secret123');

    await user.click(screen.getByRole('tab', { name: /^Register$/i }));
    expect(screen.getByLabelText('Username')).toHaveValue('learner1');
    expect(screen.getByLabelText('Display name')).toHaveValue('Learner One');
  });

  it('announces errors once with role="alert" and renders no alert when empty', () => {
    const { rerender } = render(
      <Login
        mode="login"
        onModeChange={vi.fn()}
        onBack={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
        isSubmitting={false}
        errorMessage=""
      />,
    );

    expect(screen.queryAllByRole('alert')).toHaveLength(0);

    rerender(
      <Login
        mode="login"
        onModeChange={vi.fn()}
        onBack={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
        isSubmitting={false}
        errorMessage="Invalid credentials."
      />,
    );

    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent('Invalid credentials.');
  });

  it('disables submit button and shows Please wait... while submitting', () => {
    render(<AuthHarness initialMode="login" isSubmitting />);

    const submitButton = screen.getByRole('button', { name: /Please wait\.\.\./i });
    expect(submitButton).toBeDisabled();
  });

  it('renders exactly one h1 on both Login and Register and marks the illustration aria-hidden', async () => {
    const user = userEvent.setup();
    const { container } = render(<AuthHarness initialMode="login" />);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const illustration = container.querySelector('[data-testid="auth-room-illustration"]');
    expect(illustration).not.toBeNull();
    expect(illustration).toHaveAttribute('aria-hidden', 'true');

    await user.click(screen.getByRole('tab', { name: /^Register$/i }));
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
