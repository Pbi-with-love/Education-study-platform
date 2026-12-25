import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { AuthBrandMark } from '../features/auth';
import { ShareCard } from '../features/share-links';
import type { HttpError } from '../lib/http';
import { publicShareQueryOptions } from '../services/shareService';

export default function SharedAchievements({ code }: { code: string }) {
  const query = useQuery(publicShareQueryOptions(code));
  const errorCode = (query.error as HttpError | null)?.code;

  return (
    <main className="min-h-dvh bg-surface px-4 pb-8 pt-12 text-fg md:pt-24">
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
      <div className="mx-auto max-w-xl space-y-4">
        <AuthBrandMark />
        <Card>
          {query.isError ? (
            <div className="space-y-4">
              <p role="alert">
                {errorCode === 'SHARE_NOT_FOUND' ? 'This link does not work.' :
                  errorCode === 'RATE_LIMITED' ? 'Too many requests. Wait a minute and try again.' : 'Could not load this.'}
              </p>
              {errorCode !== 'SHARE_NOT_FOUND' && (
                <Button variant="secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Try again</Button>
              )}
            </div>
          ) : query.data ? <ShareCard share={query.data.share} page /> : (
            <p role="status" className="flex items-center gap-2 text-fg-muted">
              <Loader2 className="animate-spin" size={20} aria-hidden="true" />
              Loading...
            </p>
          )}
        </Card>
        <a href="/" className="inline-flex min-h-11 items-center text-sm underline hover:text-primary">What is Nexus?</a>
      </div>
    </main>
  );
}
