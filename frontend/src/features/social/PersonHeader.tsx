import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { AlertCircle } from 'lucide-react';
import type { SocialProfile } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { CopyLinkField, useCopyLink } from '../../components/ui/copy-link';
import { ActionsMenu } from '../chat';
import { PersonAvatar } from '../groups';
import { counted } from '../progress';
import { menuFor, personAction, removeWarning } from './rules';
import { useSocialCommand, type SocialCommand } from './state/useSocialCommand';

const LINK_BUTTON =
  'inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-base font-bold border border-control bg-surface-2 text-fg hover:bg-surface-2-hover active:bg-surface-2-active';

export function PersonHeader({ profile }: { profile: SocialProfile }) {
  const { person, counts } = profile;
  const name = person.displayName;
  const action = personAction(profile);
  const menu = menuFor(profile);
  const { run, busyIds } = useSocialCommand();
  const busy = busyIds.has(person.userId);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const { copy, needsManualCopy, shortcutText } = useCopyLink();
  const pageUrl = `${window.location.origin}/people/${encodeURIComponent(person.userId)}`;

  async function send(command: SocialCommand) {
    setError('');
    const result = await run(command, person.userId);
    if (!result) return result;
    if (!result.ok) setError(result.message);
    else actionsRef.current?.focus();
    return result;
  }

  return (
    <Card className="max-w-3xl space-y-6">
      <div className="flex items-start gap-4">
        <PersonAvatar person={person} className="size-16" />
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="truncate text-2xl font-display font-bold text-fg" title={name}>
            {name}
          </h2>
          <p className="truncate text-sm text-fg-muted" title={`@${person.username}`}>
            @{person.username}
          </p>
          {(profile.followsMe || counts) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-muted">
              {profile.followsMe && <Badge variant="neutral">Follows you</Badge>}
              {counts && <span>{counted(counts.followers, 'follower')}</span>}
              {counts && <span>{counts.following} following</span>}
            </div>
          )}
        </div>
        {menu.kind === 'menu' && (
          <ActionsMenu
            label={`Actions for ${name}`}
            disabled={busy}
            items={[
              {
                id: menu.action,
                label: menu.label,
                opensDialog: true,
                onSelect: (trigger) => {
                  menuTriggerRef.current = trigger;
                  setAsking(true);
                },
              },
            ]}
          />
        )}
      </div>

      <div ref={actionsRef} tabIndex={-1} className="space-y-4 rounded-xl">
        {action.text && <p className="text-sm text-fg max-w-prose break-words">{action.text}</p>}
        {action.kind === 'me' && (
          <>
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="secondary" onClick={() => void copy(pageUrl, 'page')}>
                Copy link
              </Button>
              <Link to="/settings#sharing" className={LINK_BUTTON}>
                What I share
              </Link>
            </div>
            {needsManualCopy && (
              <CopyLinkField
                url={pageUrl}
                label="Link to your page"
                manual
                hint={shortcutText}
                note="Anyone with an account can open this link."
              />
            )}
          </>
        )}
        {action.kind === 'following' && (
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void send('unfollow')}>
              Unfollow
            </Button>
            <Link to="/people?tab=feed" className={LINK_BUTTON}>
              Open feed
            </Link>
          </div>
        )}
        {action.kind === 'can_follow' && (
          <Button type="button" disabled={busy} onClick={() => void send('follow')}>
            Follow
          </Button>
        )}
        {menu.kind === 'removed' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="min-w-0 text-sm text-fg-muted break-words">{menu.text}</p>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void send('allow')}>
              {menu.allowLabel}
            </Button>
          </div>
        )}
        {/* The state text may already say it: a refused follow reloads into "can't follow". */}
        {error && error !== action.text && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger">
            <AlertCircle size={16} className="mt-1 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={asking && menu.kind === 'menu'}
        title={menu.kind === 'menu' ? menu.label : ''}
        text={removeWarning(name)}
        confirmLabel={menu.kind === 'menu' && menu.action === 'block' ? "Don't allow" : 'Remove'}
        busyLabel="Saving..."
        onConfirm={async () => (await send('remove')) ?? { ok: false, message: '' }}
        onClose={() => setAsking(false)}
        onAfterCloseFocus={() => {
          if (menuTriggerRef.current?.isConnected) menuTriggerRef.current.focus();
          else actionsRef.current?.focus();
        }}
      />
    </Card>
  );
}
