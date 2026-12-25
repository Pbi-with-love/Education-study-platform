import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, LoaderCircle, Mail, Sparkles, User } from 'lucide-react';
import type { RegisterPayload } from '@nexus/contracts';
import type { AuthMode } from '../types/ui';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { AuthBrandMark } from '../features/auth/AuthBrandMark';
import { PasswordField } from '../features/auth/PasswordField';
import { StudyRoomIllustration } from '../features/auth/StudyRoomIllustration';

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
    <div className="bg-surface text-fg min-h-dvh flex flex-col lg:grid lg:grid-cols-2">
      {/* Mobile brand header */}
      <header className="lg:hidden border-t-2 border-t-primary border-b border-b-line bg-surface-1 px-4 py-3">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <AuthBrandMark compact />
        </div>
      </header>

      {/* Desktop brand & product stage */}
      <section
        data-gradient="field"
        className="hidden lg:flex flex-col p-12 relative overflow-hidden border-r border-line bg-surface-1 bg-gradient-to-br from-primary/15 to-transparent"
      >
        <div className="w-full max-w-xl mx-auto flex-1 flex flex-col justify-between gap-8">
          <AuthBrandMark />

          <div className="my-auto py-4">
            <StudyRoomIllustration />
          </div>

          <p className="text-xl font-display font-bold text-fg max-w-prose">
            Quiet live rooms with a shared timer and clear goals.
          </p>
        </div>
      </section>

      {/* Main auth form */}
      <main className="flex-1 flex items-start justify-center px-4 pt-6 pb-8 sm:px-6 sm:pt-12 lg:px-12 lg:pt-12 xl:pt-24">
        <div className="w-full max-w-md sm:rounded-2xl sm:bg-surface-1 sm:border sm:border-line sm:border-t-2 sm:border-t-primary sm:p-8">
          <Button
            type="button"
            variant="ghost"
            onClick={onBack}
            className="-ml-4 mb-4"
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
                  {isRegister ? 'Create your account' : 'Welcome back'}
                </h1>
                <p className="text-sm text-fg-muted">
                  {isRegister
                    ? 'Join live study rooms and track your sessions.'
                    : 'Sign in to rejoin your rooms and study sessions.'}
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
                          autoComplete="username"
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
                          autoComplete="name"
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
                      autoComplete="email"
                      value={form.email}
                      onChange={handleChange}
                      placeholder="you@example.com"
                      className="pl-12"
                      required
                    />
                  </div>
                </div>

                <PasswordField
                  value={form.password}
                  onChange={handleChange}
                  isRegister={isRegister}
                />

                <div className="pt-2">
                  <Button
                    type="submit"
                    variant="default"
                    size="lg"
                    disabled={isSubmitting}
                    className="w-full"
                  >
                    {isSubmitting && (
                      <LoaderCircle
                        size={16}
                        className="animate-spin motion-reduce:animate-none shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    {isSubmitting ? 'Please wait...' : isRegister ? 'Create account' : 'Sign in'}
                    {!isSubmitting && <ArrowRight size={18} aria-hidden="true" />}
                  </Button>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="w-full bg-danger-tint text-danger rounded-xl px-3 py-2 flex items-center gap-2 text-sm"
                  >
                    <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                )}
              </form>
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
};

export default Login;
