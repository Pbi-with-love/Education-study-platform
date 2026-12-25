import { useEffect, useId, useRef, useState } from 'react';
import { challengeCodeSchema, type ChallengeLink, type Group } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { CopyLinkField, useCopyLink } from '../../components/ui/copy-link';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { formatMoment } from '../../lib/date';
import { GroupLogo } from './GroupLogo';
import { PartFailed } from './parts';
import { challengeErrorText } from './texts';
import type { RunCommand } from './useGroupCommands';

type GroupIdentity = Pick<Group, 'name' | 'icon' | 'color'>;

interface DialogProps {
  busyKey: string | null;
  run: RunCommand;
  onClose: () => void;
  onAfterCloseFocus: () => void;
}

export function InviteChallengeDialog({
  link, loadFailed, onRetry, busyKey, run, make, withdraw, onClose, onAfterCloseFocus,
}: DialogProps & {
  link: ChallengeLink | null;
  loadFailed: boolean;
  onRetry: () => void;
  make: () => Promise<void>;
  withdraw: () => Promise<void>;
}) {
  const id = useId();
  const copy = useCopyLink('Code copied');
  const copyField = useRef<HTMLInputElement | null>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const makeButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (busyKey) return;
    (loadFailed ? closeButton : link ? copyButton : makeButton).current?.focus();
  }, [busyKey, link?.code, loadFailed]);

  async function change(key: 'make' | 'withdraw', call: () => Promise<void>) {
    setError('');
    setStatus('');
    copy.clearManualCopy();
    const result = await run(key, call, challengeErrorText);
    if (!mounted.current) return;
    if (!result.ok) setError(result.message);
    else if (key === 'withdraw') setStatus('Code withdrawn.');
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busyKey) onClose(); }}>
      <DialogContent
        aria-describedby={id}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (loadFailed ? closeButton : link ? copyButton : makeButton).current?.focus();
        }}
        onCloseAutoFocus={(event) => { event.preventDefault(); onAfterCloseFocus(); }}
      >
        <DialogTitle>Invite a group</DialogTitle>
        <p id={id} className="text-sm text-fg-muted max-w-prose">
          You get a code to pass on yourself. Whoever has it and owns a group can see your group's name and logo. If they accept, the challenge starts at once, and their group sees your total once a day. They never see your members, your goal, or who studied when.
        </p>
        {loadFailed && <PartFailed onRetry={onRetry} />}
        {link && (
          <CopyLinkField
            ref={(element) => { copyField.current = element; }}
            url={link.code}
            label="Code to share"
            manual={copy.needsManualCopy === link.code}
            hint={copy.shortcutText}
            note={`Works until ${formatMoment(link.expiresAt)} for one group.`}
          />
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <p role="status" className="text-sm text-fg-muted empty:sr-only">{status}</p>
        <div className="flex flex-wrap gap-3">
          {link ? (
            <>
              <Button ref={copyButton} type="button" disabled={Boolean(busyKey)} onClick={() => void copy.copy(link.code, link.code, copyField.current)}>Copy code</Button>
              <Button type="button" variant="secondary" disabled={Boolean(busyKey)} onClick={() => void change('withdraw', withdraw)}>
                {busyKey === 'withdraw' ? 'Withdrawing...' : 'Withdraw'}
              </Button>
            </>
          ) : !loadFailed && (
            <Button ref={makeButton} type="button" disabled={Boolean(busyKey)} onClick={() => void change('make', make)}>
              {busyKey === 'make' ? 'Making...' : 'Make a code'}
            </Button>
          )}
          <Button ref={closeButton} type="button" variant="secondary" disabled={Boolean(busyKey)} onClick={onClose}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function UseChallengeCodeDialog({
  groupName, busyKey, run, check, accept, onStarted, onClose, onAfterCloseFocus,
}: DialogProps & {
  groupName: string;
  check: (code: string) => Promise<{ from: GroupIdentity }>;
  accept: (code: string) => Promise<void>;
  onStarted: () => void;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const previewText = useRef<HTMLParagraphElement>(null);
  const mounted = useRef(true);
  const [value, setValue] = useState('');
  const [preview, setPreview] = useState<GroupIdentity | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (preview) previewText.current?.focus();
    else field.current?.focus();
  }, [preview, error]);

  async function submit() {
    const code = value.trim();
    const parsed = challengeCodeSchema.safeParse({ code });
    if (!parsed.success) {
      setError(challengeErrorText({ code: 'INVALID_INPUT' }));
      field.current?.focus();
      return;
    }
    setValue(code);
    setError('');
    const result = await run('preview', () => check(code), challengeErrorText);
    if (!mounted.current) return;
    if (result.ok) setPreview(result.value.from);
    else setError(result.message);
  }

  async function start() {
    setError('');
    const result = await run('accept', () => accept(value), challengeErrorText);
    if (!mounted.current) return;
    if (result.ok) onStarted();
    else if (result.message) {
      setPreview(null);
      setError(result.message);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        aria-describedby={preview ? `${id}-privacy` : undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          field.current?.focus();
        }}
        onCloseAutoFocus={(event) => { event.preventDefault(); onAfterCloseFocus(); }}
      >
        <DialogTitle>I have a code</DialogTitle>
        {preview ? (
          <>
            <div className="flex items-start gap-3">
              <GroupLogo icon={preview.icon} color={preview.color} size="sm" />
              <p ref={previewText} tabIndex={-1} className="min-w-0 text-sm font-bold [overflow-wrap:anywhere]">
                {preview.name} would like a challenge with {groupName}.
              </p>
            </div>
            <p id={`${id}-privacy`} className="text-sm text-fg-muted max-w-prose">
              It starts now and ends in 7 days. Both groups see each other's name, logo and one total a day. No members, no goals, not who studied when. Either owner can stop it at any time.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="secondary" onClick={onClose}>Not now</Button>
              <Button type="button" disabled={Boolean(busyKey)} onClick={() => void start()}>
                {busyKey === 'accept' ? 'Starting...' : 'Start challenge'}
              </Button>
            </div>
          </>
        ) : (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            <div className="space-y-2">
              <Label htmlFor={id}>Challenge code</Label>
              <Input ref={field} id={id} value={value} autoComplete="off" readOnly={Boolean(busyKey)}
                aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
                onChange={(event) => { setValue(event.target.value); setError(''); }}
              />
              {error && <p id={`${id}-error`} role="alert" className="text-sm text-danger">{error}</p>}
            </div>
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={Boolean(busyKey)}>{busyKey === 'preview' ? 'Checking...' : 'Continue'}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
