import { useRef, useState } from 'react';
import type { ShareLink, UserAchievement } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card, CardTitle } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { CopyLinkField, useCopyLink } from '../../components/ui/copy-link';
import { formatDateLabel } from '../../lib/date';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { NewShareDialog } from './NewShareDialog';
import { describeShare, shareAddress, shareLimitText } from './shares';
import { useShareLinks } from './state/useShareLinks';

export function ShareLinks({ name, achievements }: { name: string | null; achievements: readonly UserAchievement[] }) {
  const { query, busy, make, takeBack } = useShareLinks();
  const [newOpen, setNewOpen] = useState(false);
  const [revoking, setRevoking] = useState<ShareLink | null>(null);
  const [status, setStatus] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const takeButton = useRef<HTMLButtonElement | null>(null);
  const rowFocus = useRef<string | null>(null);
  const copyButtons = useRef(new Map<string, HTMLButtonElement>());
  const { copy, needsManualCopy, shortcutText, clearManualCopy } = useCopyLink();
  const links = query.data?.shares;

  function focusNew() {
    if (newButton.current && !newButton.current.disabled) newButton.current.focus();
    else title.current?.focus();
  }

  function restoreFocus() {
    if (rowFocus.current) {
      const button = copyButtons.current.get(rowFocus.current);
      if (button) {
        button.focus();
        return;
      }
    }
    if (takeButton.current?.isConnected) takeButton.current.focus();
    else focusNew();
  }

  async function revoke() {
    if (!revoking || !links) return { ok: false as const, message: '' };
    setStatus('');
    const index = links.findIndex(link => link.code === revoking.code);
    const result = await takeBack(revoking.code);
    if (!result.ok) return result;
    rowFocus.current = (result.links[index] ?? result.links[index - 1])?.code ?? null;
    if (needsManualCopy === revoking.code) clearManualCopy();
    setStatus('The link was taken back.');
    return result;
  }

  if (!links) {
    return query.isError ? (
      <LoadFailed title="Share links" message={errorText(query.error)} onRetry={() => void query.refetch()} isRetrying={query.isFetching} />
    ) : (
      <Card aria-hidden="true" className="space-y-4">
        <div className="h-6 w-24 rounded-full bg-surface-3" />
        <div className="h-12 rounded-xl bg-surface-3" />
      </Card>
    );
  }

  const atLimit = links.length >= 10;
  return (
    <Card className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 ref={title} tabIndex={-1} className="text-xl font-display font-bold">Share links</h3>
        <Button ref={newButton} variant="soft" disabled={atLimit || busy} onClick={() => setNewOpen(true)}>New link</Button>
      </div>
      {atLimit && <p className="text-sm text-fg-muted">{shareLimitText}</p>}
      {links.length === 0 ? (
        <p className="text-sm text-fg-muted">No links yet. A link shows achievements or numbers you choose to people without an account.</p>
      ) : (
        <ul className="divide-y divide-line">
          {links.map(link => {
            const url = shareAddress(link.code);
            return (
              <li key={link.code} className="min-w-0 space-y-2 py-3">
                <p className="text-sm [overflow-wrap:anywhere]">{describeShare(link.share)}</p>
                <p className="text-xs text-fg-muted">Made on {formatDateLabel(link.createdAt)}</p>
                <div className="flex flex-wrap gap-2">
                  <Button ref={node => {
                    if (node) copyButtons.current.set(link.code, node);
                    else copyButtons.current.delete(link.code);
                  }} variant="secondary" onClick={() => void copy(url, link.code)}>Copy link</Button>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center rounded-xl border border-control bg-surface-2 px-4 font-bold hover:border-fg-muted hover:bg-surface-2-hover active:bg-surface-2-active"
                  >
                    Open
                  </a>
                  <Button variant="secondary" disabled={busy} onClick={event => {
                    takeButton.current = event.currentTarget;
                    rowFocus.current = null;
                    setRevoking(link);
                  }}>Take back</Button>
                </div>
                {needsManualCopy === link.code && (
                  <CopyLinkField url={url} label="Share link address" manual hint={shortcutText} note="" />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-sm text-fg-muted">Deleting your account ends all links.</p>
      <p role="status" className="sr-only">{status}</p>
      {newOpen && (
        <NewShareDialog name={name} achievements={achievements} onMake={make}
          onClose={() => setNewOpen(false)} onAfterCloseFocus={focusNew} />
      )}
      <ConfirmDialog
        open={revoking !== null}
        title="Take back link"
        text="The link stops working at once for everyone. Copies and screenshots stay. This cannot be undone."
        confirmLabel="Take back"
        busyLabel="Taking back…"
        onConfirm={revoke}
        onClose={() => setRevoking(null)}
        onAfterCloseFocus={restoreFocus}
      />
    </Card>
  );
}
