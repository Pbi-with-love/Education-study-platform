import React, { useId, useRef, useState } from 'react';
import type { Group } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { CopyLinkField, useCopyLink } from '../../components/ui/copy-link';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { PersonAvatar } from './PersonAvatar';
import { formatDay } from './rules';

type Outcome<T = unknown> = { ok: true; value: T } | { ok: false; message: string };
type Link = { inviteLink: { code: string; expiresAt: string } };

interface InviteDialogProps {
  open: boolean;
  group: Group;
  busyKey: string | null;
  status: string;
  linkButtonRef: React.RefObject<HTMLButtonElement | null>;
  onCreateLink: () => Promise<Outcome<Link>>;
  onWithdraw: () => void;
  onInvite: (username: string) => Promise<Outcome>;
  onTakeBack: (userId: string) => Promise<Outcome>;
  onClose: () => void;
  onAfterCloseFocus: () => void;
}

function groupInviteUrl(groupId: string, code: string): string {
  return `${window.location.origin}/groups/${encodeURIComponent(groupId)}?invite=${encodeURIComponent(code)}`;
}

export const InviteDialog: React.FC<InviteDialogProps> = ({
  open,
  onClose,
  onAfterCloseFocus,
  ...body
}) => (
  <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
    <DialogContent
      aria-describedby={undefined}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        onAfterCloseFocus();
      }}
    >
      <DialogTitle>Invite people</DialogTitle>
      <InviteBody {...body} />
      <p role="status" className="text-sm text-fg-muted empty:sr-only">
        {body.status}
      </p>
      <div className="flex justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </DialogContent>
  </Dialog>
);

type BodyProps = Omit<InviteDialogProps, 'open' | 'onClose' | 'onAfterCloseFocus'>;

const InviteBody: React.FC<BodyProps> = (props) => {
  const { group, busyKey, onTakeBack } = props;
  const [takeBackError, setTakeBackError] = useState('');

  return (
    <div className="space-y-6">
      <p className="text-xs text-fg-muted">New members can read all earlier messages.</p>
      {group.members.length >= group.maxMembers ? (
        <p className="text-sm text-fg-muted">This group is full ({group.maxMembers} people).</p>
      ) : (
        <>
          <LinkSection {...props} />
          <UsernameSection {...props} />
        </>
      )}

      {group.invitations.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-bold text-fg">Waiting invitations</h3>
          <ul className="divide-y divide-line">
            {group.invitations.map(({ person }) => (
              <li key={person.userId} className="flex items-center gap-3 py-2">
                <PersonAvatar person={person} />
                <span className="min-w-0 flex-1 break-words text-sm font-bold text-fg">
                  {person.displayName}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busyKey === `take-back:${person.userId}`}
                  aria-label={`Take back the invitation for ${person.displayName}`}
                  onClick={() => {
                    setTakeBackError('');
                    void onTakeBack(person.userId).then((result) => {
                      if (result.ok === false) setTakeBackError(result.message);
                    });
                  }}
                >
                  Take back
                </Button>
              </li>
            ))}
          </ul>
          {takeBackError && (
            <p role="alert" className="text-sm text-danger">
              {takeBackError}
            </p>
          )}
        </section>
      )}
    </div>
  );
};

const LinkSection: React.FC<BodyProps> = ({
  group,
  busyKey,
  linkButtonRef,
  onCreateLink,
  onWithdraw,
}) => {
  const [error, setError] = useState('');
  const { copy, needsManualCopy, shortcutText } = useCopyLink();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const link = group.inviteLink;
  const creating = busyKey === 'create-link';

  async function create() {
    setError('');
    const result = await onCreateLink();
    if (result.ok === false) setError(result.message);
    else void copy(groupInviteUrl(group.id, result.value.inviteLink.code), 'link');
  }

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-bold text-fg">Invite link</h3>
      {link ? (
        <>
          <CopyLinkField
            ref={(el) => {
              inputRef.current = el;
            }}
            url={groupInviteUrl(group.id, link.code)}
            label="Invite link"
            manual={needsManualCopy === 'link'}
            hint={shortcutText}
            note={`Works until ${formatDay(link.expiresAt)}`}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              ref={linkButtonRef}
              type="button"
              variant="secondary"
              onClick={() => void copy(groupInviteUrl(group.id, link.code), 'link', inputRef.current)}
            >
              Copy link
            </Button>
            <Button type="button" variant="ghost" disabled={creating} onClick={() => void create()}>
              {creating ? 'Creating...' : 'New link'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="text-danger enabled:hover:text-danger"
              onClick={onWithdraw}
            >
              Withdraw
            </Button>
          </div>
          <p className="text-xs text-fg-muted">New link: the old link stops working.</p>
        </>
      ) : (
        <Button ref={linkButtonRef} type="button" disabled={creating} onClick={() => void create()}>
          {creating ? 'Creating...' : 'Create invite link'}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
};

const UsernameSection: React.FC<BodyProps> = ({ busyKey, onInvite }) => {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const id = useId();
  const username = text.trim().replace(/^@/, '');

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!username) return;
    setError('');
    const result = await onInvite(username);
    if (result.ok) setText('');
    else if (result.ok === false) setError(result.message);
  }

  return (
    <section>
      <h3 className="mb-2 text-sm font-bold text-fg">By username</h3>
      <form noValidate onSubmit={(event) => void send(event)}>
        <Label htmlFor={id} className="mb-2">
          Username
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={id}
            value={text}
            maxLength={50}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => {
              setError('');
              setText(event.target.value);
            }}
          />
          <Button type="submit" variant="secondary" disabled={!username || busyKey === 'invite'}>
            {busyKey === 'invite' ? 'Sending...' : 'Send invitation'}
          </Button>
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </section>
  );
};
