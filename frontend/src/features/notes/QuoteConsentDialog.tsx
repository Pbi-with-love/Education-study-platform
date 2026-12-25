import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { NotesAboutMeResponse } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Cover } from '../../components/ui/cover';
import { DialogContent, DialogTitle } from '../../components/ui/dialog';
import type { HttpError } from '../../lib/http';
import { LoadFailed } from '../progress';
import type { NoteMutationResult } from './state/useNotes';
import { useQuotePost } from './state/useQuotePost';

const privacyText = 'Everyone signed in to Nexus can read your words there, with your name. If the title or text changes, you are asked again. Other quotes can come and go. You can take this back at any time.';

export function QuoteConsentDialog({
  item, busy, onClose, onGone, onAgree, onCloseAutoFocus,
}: {
  item: NotesAboutMeResponse['notes'][number];
  busy: boolean;
  onClose: () => void;
  onGone: () => void;
  onAgree: (version: number) => Promise<NoteMutationResult | undefined>;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const query = useQuotePost(item.post!.id);
  const post = query.data?.post;
  const [changed, setChanged] = useState(false);
  const [opened, setOpened] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const alertRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const code = (query.error as HttpError | null)?.code;
    if (code === 'POST_NOT_FOUND' || code === 'NOTE_NOT_FOUND') onGone();
  }, [query.error, onGone]);

  useEffect(() => {
    if (changed || error) alertRef.current?.focus();
  }, [changed, error]);

  async function agree() {
    if (!post || busy || query.isFetching || query.isError || (post.isCovered && !opened)) return;
    setError('');
    const result = await onAgree(post.version);
    if (!result || result.ok) return;
    if (result.code === 'POST_CHANGED') {
      setChanged(true);
      setOpened(false);
      setRevision((value) => value + 1);
      void query.refetch();
    } else if (result.code !== 'POST_NOT_FOUND' && result.code !== 'NOTE_NOT_FOUND') {
      setError(result.message);
    }
  }

  const text = post && (
    <div className="space-y-2 min-w-0 [overflow-wrap:anywhere]">
      <h3 className="text-xl font-display font-bold">{post.title}</h3>
      <p className="whitespace-pre-wrap max-w-prose">{post.body}</p>
    </div>
  );

  return (
    <DialogContent className="sm:max-w-2xl" aria-describedby="quote-consent-privacy" onCloseAutoFocus={onCloseAutoFocus}>
      <DialogTitle>Make your words public?</DialogTitle>
      {(changed || error) && (
        <p ref={alertRef} role="alert" tabIndex={-1} className="rounded-xl bg-danger-tint p-3 text-sm text-danger">
          {error || 'The post was changed while you were reading. This is the new text.'}
        </p>
      )}
      <p className="rounded-xl bg-surface-2 p-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{item.body}</p>
      {query.isFetching && (
        <div role="status" className="flex items-center justify-center gap-2 py-4 text-sm text-fg-muted">
          <Loader2 size={20} className="animate-spin" aria-hidden="true" />
          Loading post.
        </div>
      )}
      {query.isError && <LoadFailed message="Try again." onRetry={() => void query.refetch()} isRetrying={query.isFetching} />}
      {!query.isFetching && (post?.isCovered ? (
        <Cover key={revision} text="Reported by several people." buttonLabel="Show anyway" onShow={() => setOpened(true)}>
          {text}
        </Cover>
      ) : text)}
      <p id="quote-consent-privacy" className="text-sm text-fg-muted max-w-prose">{privacyText}</p>
      <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3 pt-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button
          type="button"
          disabled={busy || !post || query.isFetching || query.isError || (post.isCovered && !opened)}
          onClick={() => void agree()}
        >
          {busy ? 'Saving...' : 'Agree'}
        </Button>
      </div>
    </DialogContent>
  );
}
