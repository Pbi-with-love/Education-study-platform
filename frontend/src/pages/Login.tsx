import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, LoaderCircle, Lock, Mail, Sparkles, User, Zap } from 'lucide-react';
import type { RegisterPayload } from '@nexus/contracts';
import type { AuthMode } from '../types/ui';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';

interface LoginFormState {
  email: string;
  password: string;
  username: string;
  displayName: string;
}

interface LoginProps {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onBack: () => void;
  onSubmit: (form: RegisterPayload) => Promise<void>;
  isSubmitting: boolean;
  errorMessage: string;
}

const initialValues: LoginFormState = {
  email: '',
  password: '',
  username: '',
  displayName: '',
};

const Login: React.FC<LoginProps> = ({
  mode,
  onModeChange,
  onBack,
  onSubmit,
  isSubmitting,
  errorMessage,
}) => {
  const [form, setForm] = useState<LoginFormState>(initialValues);

  const isRegister = mode === 'register';

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await onSubmit(form);
  }

  return (
    <div className="bg-surface text-fg min-h-dvh grid lg:grid-cols-2">
      <section
        data-gradient="field"
        className="hidden lg:flex flex-col justify-between p-12 relative overflow-hidden border-r border-line bg-gradient-to-br from-primary/15 to-transparent"
      >
        <div className="flex items-center gap-3">
          <div
            data-gradient="mark"
            className="size-11 rounded-xl bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center shrink-0"
          >
            <Zap size={20} aria-hidden="true" />
          </div>
          <span className="font-display font-bold text-xl text-fg">NEXUS</span>
        </div>

        <div className="max-w-prose">
          <p className="text-3xl font-display font-bold text-fg mb-4">
            Enter your study orbit
          </p>
          <p className="text-sm text-fg-muted max-w-prose leading-relaxed">
            Sign in to your rooms, your dashboard and your profile.
          </p>
        </div>

        <div className="space-y-3 max-w-prose">
          <div className="flex items-start gap-2 text-sm text-fg-muted">
            <Lock size={16} className="text-fg-muted shrink-0 mt-1" aria-hidden="true" />
            <p>
              <span className="font-bold text-fg">Session security.</span>{' '}
              Access token for services, refresh token in secure cookie.
            </p>
          </div>
          <p className="text-sm text-fg-muted">
            Realtime rooms · Persistent profile · Focused flow
          </p>
        </div>
      </section>

      <main className="flex items-center justify-center p-4 md:p-6 lg:p-12">
        <div className="w-full max-w-md sm:rounded-2xl sm:bg-surface-1 sm:border sm:border-line sm:p-6 md:p-8">
          <Button
            type="button"
            variant="ghost"
            onClick={onBack}
            className="mb-4"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back
          </Button>

          <Tabs
            value={mode}
            onValueChange={(v) => onModeChange(v as AuthMode)}
          >
            <TabsList className="w-full mb-6">
              <TabsTrigger value="login">Login</TabsTrigger>
              <TabsTrigger value="register">Register</TabsTrigger>
            </TabsList>

            <TabsContent value={mode} tabIndex={-1}>
              <div className="mb-6">
                <h1 className="text-2xl md:text-3xl font-display font-bold text-fg mb-2">
                  {isRegister ? 'Create your identity' : 'Welcome back'}
                </h1>
                <p className="text-sm text-fg-muted">
                  {isRegister
                    ? 'Create a focused learner profile and start syncing your study rooms.'
                    : 'Sign in to continue into your rooms, dashboard, and study streaks.'}
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {isRegister && (
                  <>
                    <div>
                      <Label htmlFor="auth-username" className="mb-2">
                        Username
                      </Label>
                      <div className="relative">
                        <User
                          size={18}
                          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg-subtle"
                          aria-hidden="true"
                        />
                        <Input
                          id="auth-username"
                          name="username"
                          value={form.username}
                          onChange={handleChange}
                          placeholder="alexrivera"
                          className="pl-12"
                        />
                      </div>
                    </div>

                    <div>
                      <Label htmlFor="auth-display-name" className="mb-2">
                        Display name
                      </Label>
                      <div className="relative">
                        <Sparkles
                          size={18}
                          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg-subtle"
                          aria-hidden="true"
                        />
                        <Input
                          id="auth-display-name"
                          name="displayName"
                          value={form.displayName}
                          onChange={handleChange}
                          placeholder="Alex Rivera"
                          className="pl-12"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <Label htmlFor="auth-email" className="mb-2">
                    Email
                  </Label>
                  <div className="relative">
                    <Mail
                      size={18}
                      className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg-subtle"
                      aria-hidden="true"
                    />
                    <Input
                      id="auth-email"
                      type="email"
                      name="email"
                      value={form.email}
                      onChange={handleChange}
                      placeholder="you@example.com"
                      className="pl-12"
                      required
                    />
                  </div>
                </div>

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
                      id="auth-password"
                      type="password"
                      name="password"
                      value={form.password}
                      onChange={handleChange}
                      placeholder="Minimum 8 characters"
                      className="pl-12"
                      required
                    />
                  </div>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="bg-danger-tint text-danger rounded-xl p-3 flex items-center gap-2 text-sm"
                  >
                    <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="default"
                  size="lg"
                  disabled={isSubmitting}
                  className="w-full"
                >
                  {isSubmitting && <LoaderCircle size={16} className="animate-spin shrink-0" aria-hidden="true" />}
                  {isSubmitting ? 'Please wait...' : isRegister ? 'Create account' : 'Sign in'}
                  {!isSubmitting && <ArrowRight size={18} aria-hidden="true" />}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
};

export default Login;
