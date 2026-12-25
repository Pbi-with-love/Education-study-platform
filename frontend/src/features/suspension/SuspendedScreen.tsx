import React, { useEffect, useRef, useState } from 'react';
import { Zap } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { getTimeZone } from '../../lib/timeZone';

export type RetryResult = 'in' | 'still' | 'failed';

interface SuspendedScreenProps {
  until: string | null;
  onRetry: () => Promise<RetryResult>;
  onLogout: () => Promise<boolean>;
}

function endText(until: string | null): string {
  if (!until) return 'It stays suspended until an admin lifts it.';
  const date = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone: getTimeZone(),
  }).format(new Date(until));
  return `You can use Nexus again on ${date}.`;
}

export const SuspendedScreen: React.FC<SuspendedScreenProps> = ({ until, onRetry, onLogout }) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState<'retry' | 'logout' | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => headingRef.current?.focus(), []);

  const run = async (which: 'retry' | 'logout', action: () => Promise<string>) => {
    if (busy) return;
    setBusy(which);
    setStatus('');
    setStatus(await action());
    setBusy(null);
  };

  const retry = () =>
    run('retry', async () => {
      const result = await onRetry();
      if (result === 'still') return 'Still suspended.';
      return result === 'failed' ? 'Could not check. Try again.' : '';
    });

  const logOut = () => run('logout', async () => ((await onLogout()) ? '' : 'Could not log out. Try again.'));

  return (
    <main className="bg-surface text-fg min-h-dvh flex items-center justify-center p-4 md:p-6">
      <Card className="max-w-md w-full text-center flex flex-col items-center gap-4">
        <div
          data-gradient="mark"
          className="size-11 rounded-xl bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center shrink-0"
        >
          <Zap size={20} aria-hidden="true" />
        </div>
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-display font-bold text-fg focus:outline-none">
          This account is suspended
        </h1>
        <p className="text-base text-fg max-w-prose">{endText(until)}</p>
        <p className="text-sm text-fg-muted max-w-prose">
          Your account and your data are kept. The reason is not shown here.
        </p>
        <div className="-mb-4 flex w-full flex-col gap-2">
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
            <Button type="button" aria-disabled={busy !== null} onClick={retry}>
              {busy === 'retry' ? 'Checking...' : 'Try again'}
            </Button>
            <Button type="button" variant="secondary" aria-disabled={busy !== null} onClick={logOut}>
              Log out
            </Button>
          </div>
          <p role="status" className="text-sm text-fg-muted min-h-6">
            {status}
          </p>
        </div>
      </Card>
    </main>
  );
};
