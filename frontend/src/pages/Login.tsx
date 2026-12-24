import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Lock, Mail, User, Sparkles } from 'lucide-react';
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
    <div className="min-h-screen bg-[#050505] text-white selection:bg-blue-500/30 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(96,165,250,0.18),_transparent_30%),radial-gradient(circle_at_bottom_right,_rgba(168,85,247,0.14),_transparent_30%)]" />

      <div className="relative min-h-screen grid lg:grid-cols-[1.1fr_0.9fr]">
        <section className="hidden lg:flex flex-col justify-between px-12 py-10 border-r border-white/5">
          <div>
            <Button
              type="button"
              variant="ghost"
              onClick={onBack}
              className="h-auto p-0 font-normal hover:bg-transparent"
            >
              <ArrowLeft size={16} />
              Back to landing
            </Button>
          </div>

          <div className="max-w-xl">
            <span className="px-4 py-1.5 rounded-full border border-white/10 bg-white/5 text-xs font-medium tracking-widest uppercase text-blue-400 inline-block mb-8">
              Secure Access
            </span>
            <h1 className="text-6xl font-display font-bold tracking-tighter leading-[0.92] mb-6">
              Enter your <span className="text-gradient">study orbit</span>
            </h1>
            <p className="text-fg-muted text-lg leading-relaxed">
              Keep the same Nexus visual language: calm dark surfaces, soft gradients, and a focused path into your rooms and personal dashboard.
            </p>
          </div>

          <div className="glass rounded-[32px] p-8 max-w-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-11 h-11 rounded-2xl bg-blue-500/15 flex items-center justify-center">
                <Sparkles size={20} className="text-blue-400" />
              </div>
              <div>
                <p className="text-sm font-semibold">Session security</p>
                <p className="text-xs text-fg-subtle">Access token for services, refresh token in secure cookie.</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              {['Realtime rooms', 'Persistent profile', 'Focused flow'].map((item) => (
                <div key={item} className="rounded-2xl bg-white/5 border border-white/8 px-3 py-4 text-center text-white/65">
                  {item}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="flex items-center justify-center px-4 py-10 sm:px-6 lg:px-12">
          <div className="w-full max-w-md glass rounded-[32px] p-6 sm:p-8 shadow-2xl shadow-blue-500/5">
            <Button
              type="button"
              variant="ghost"
              onClick={onBack}
              className="lg:hidden h-auto p-0 font-normal hover:bg-transparent mb-6"
            >
              <ArrowLeft size={16} />
              Back
            </Button>

            <Tabs
              value={mode}
              onValueChange={(v) => onModeChange(v as AuthMode)}
            >
              <TabsList className="flex w-full h-auto p-1 rounded-full bg-white/5 border border-white/10 mb-8">
                <TabsTrigger
                  value="login"
                  className="flex-1 rounded-full px-4 py-2.5 text-sm font-semibold text-fg-muted hover:text-white data-[state=active]:bg-white data-[state=active]:text-black"
                >
                  Login
                </TabsTrigger>
                <TabsTrigger
                  value="register"
                  className="flex-1 rounded-full px-4 py-2.5 text-sm font-semibold text-fg-muted hover:text-white data-[state=active]:bg-[#B5B5FF] data-[state=active]:text-black"
                >
                  Register
                </TabsTrigger>
              </TabsList>

              <TabsContent value={mode} tabIndex={-1}>
                <div className="mb-8">
                  <h2 className="text-3xl font-display font-bold tracking-tight mb-2">
                    {isRegister ? 'Create your identity' : 'Welcome back'}
                  </h2>
                  <p className="text-sm text-fg-muted">
                    {isRegister
                      ? 'Create a focused learner profile and start syncing your study rooms.'
                      : 'Sign in to continue into your rooms, dashboard, and study streaks.'}
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  {isRegister && (
                    <>
                      <Label className="block text-base normal-case tracking-normal text-fg">
                        <span className="text-xs text-fg-muted uppercase tracking-[0.24em]">Username</span>
                        <div className="mt-2 relative">
                          <User className="absolute left-4 top-1/2 -translate-y-1/2 text-white/35" size={18} />
                          <Input
                            name="username"
                            value={form.username}
                            onChange={handleChange}
                            placeholder="alexrivera"
                            className="rounded-2xl py-3.5 pl-12 pr-4 text-base text-white placeholder:text-white/50 transition-all"
                          />
                        </div>
                      </Label>

                      <Label className="block text-base normal-case tracking-normal text-fg">
                        <span className="text-xs text-fg-muted uppercase tracking-[0.24em]">Display Name</span>
                        <div className="mt-2 relative">
                          <Sparkles className="absolute left-4 top-1/2 -translate-y-1/2 text-white/35" size={18} />
                          <Input
                            name="displayName"
                            value={form.displayName}
                            onChange={handleChange}
                            placeholder="Alex Rivera"
                            className="rounded-2xl py-3.5 pl-12 pr-4 text-base text-white placeholder:text-white/50 transition-all"
                          />
                        </div>
                      </Label>
                    </>
                  )}

                  <Label className="block text-base normal-case tracking-normal text-fg">
                    <span className="text-xs text-fg-muted uppercase tracking-[0.24em]">Email</span>
                    <div className="mt-2 relative">
                      <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-white/35" size={18} />
                      <Input
                        type="email"
                        name="email"
                        value={form.email}
                        onChange={handleChange}
                        placeholder="you@example.com"
                        className="rounded-2xl py-3.5 pl-12 pr-4 text-base text-white placeholder:text-white/50 transition-all"
                        required
                      />
                    </div>
                  </Label>

                  <Label className="block text-base normal-case tracking-normal text-fg">
                    <span className="text-xs text-fg-muted uppercase tracking-[0.24em]">Password</span>
                    <div className="mt-2 relative">
                      <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-white/35" size={18} />
                      <Input
                        type="password"
                        name="password"
                        value={form.password}
                        onChange={handleChange}
                        placeholder="Minimum 8 characters"
                        className="rounded-2xl py-3.5 pl-12 pr-4 text-base text-white placeholder:text-white/50 transition-all"
                        required
                      />
                    </div>
                  </Label>

                  {errorMessage && (
                    <div role="alert" className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                      {errorMessage}
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="default"
                    disabled={isSubmitting}
                    className="w-full h-auto rounded-2xl py-3.5 text-base disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? 'Please wait...' : isRegister ? 'Create account' : 'Sign in'}
                    {!isSubmitting && <ArrowRight size={18} />}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          </div>
        </section>
      </div>
    </div>
  );
};

export default Login;
