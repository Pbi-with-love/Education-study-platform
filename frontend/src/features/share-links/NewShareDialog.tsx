import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CreateSharePayload, ShareLink, UserAchievement } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { CopyLinkField, useCopyLink } from '../../components/ui/copy-link';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { counted, formatMinutes } from '../progress';
import { ShareCard } from './ShareCard';
import { blankShare, canMake, previewOf, shareAddress } from './shares';
import { useShareMetrics } from './state/useShareMetrics';

function Tick({ name, description, value, disabled, onChange }: {
  name: string;
  description?: ReactNode;
  value: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-2 has-enabled:hover:bg-surface-2">
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-primary"
        checked={value}
        disabled={disabled}
        onChange={event => onChange(event.target.checked)}
        aria-label={name}
        aria-describedby={description ? id : undefined}
      />
      <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
        <span className="font-bold">{name}</span>
        {description && <span id={id} className="block text-xs text-fg-muted">{description}</span>}
      </span>
    </label>
  );
}

interface NewShareDialogProps {
  name: string | null;
  achievements: readonly UserAchievement[];
  onMake: (payload: CreateSharePayload) => Promise<{ ok: true; link: ShareLink } | { ok: false; message: string }>;
  onClose: () => void;
  onAfterCloseFocus: () => void;
}

export function NewShareDialog({ name, achievements, onMake, onClose, onAfterCloseFocus }: NewShareDialogProps) {
  const metricsQuery = useShareMetrics();
  const metrics = metricsQuery.isError || !metricsQuery.isFetchedAfterMount ? null : metricsQuery.data ?? null;
  const [choice, setChoice] = useState(blankShare);
  const [metricsErrorCount, setMetricsErrorCount] = useState(metricsQuery.errorUpdateCount);
  const [made, setMade] = useState<ShareLink | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const form = useRef<HTMLDivElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const { copy, needsManualCopy, shortcutText } = useCopyLink();

  useLayoutEffect(() => {
    if (made) copyButton.current?.focus();
  }, [made]);

  if (metricsErrorCount !== metricsQuery.errorUpdateCount) {
    setMetricsErrorCount(metricsQuery.errorUpdateCount);
    setChoice({ ...choice, studyMinutes: false, focusMinutes: false, streakDays: false });
  }

  const availableChoice = {
    ...choice,
    showName: name !== null && choice.showName,
    badges: achievements.filter(badge => choice.badges.includes(badge.code)).map(badge => badge.code),
    studyMinutes: metrics !== null && choice.studyMinutes,
    focusMinutes: metrics !== null && choice.focusMinutes,
    streakDays: metrics !== null && choice.streakDays,
  };
  const enabled = canMake(availableChoice);
  const numbers = [
    { key: 'studyMinutes', label: 'Study time', text: metrics && formatMinutes(metrics.totalMinutes), time: true },
    { key: 'focusMinutes', label: 'Focus time', text: metrics && formatMinutes(metrics.focusMinutes), time: true },
    { key: 'streakDays', label: 'Current streak', text: metrics && counted(metrics.currentStreak, 'day'), time: false },
  ] as const;

  async function make() {
    if (!enabled || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await onMake(availableChoice);
      if (result.ok) setMade(result.link);
      else setError(result.message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function close() {
    if (!locked.current) onClose();
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent
        className="gap-3 sm:gap-4"
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          const first = form.current?.querySelector<HTMLInputElement>('input:enabled');
          if (first) {
            event.preventDefault();
            first.focus();
          }
        }}
        onCloseAutoFocus={event => { event.preventDefault(); onAfterCloseFocus(); }}
      >
        <DialogTitle>New link</DialogTitle>
        {made ? (
          <>
            <div className="rounded-xl bg-surface-2 p-4"><ShareCard share={made.share} /></div>
            {needsManualCopy ? (
              <CopyLinkField url={shareAddress(made.code)} label="Share link address" manual hint={shortcutText} note="" />
            ) : <p className="text-sm [overflow-wrap:anywhere]">{shareAddress(made.code)}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button ref={copyButton} variant="secondary" onClick={() => void copy(shareAddress(made.code), made.code)}>Copy link</Button>
              <Button variant="secondary" onClick={close}>Done</Button>
            </div>
          </>
        ) : (
          <>
            <div ref={form}>
              <Tick name="My name" value={availableChoice.showName} disabled={busy || name === null}
                description={name === null ? 'Add a display name that is not your username first.' : 'Your display name. If you change it, the link shows the new one.'}
                onChange={showName => setChoice(previous => ({ ...previous, showName }))} />
              {achievements.map(badge => (
                <Tick key={badge.code} name={badge.name} value={availableChoice.badges.includes(badge.code)} disabled={busy}
                  onChange={checked => setChoice(previous => ({
                    ...previous,
                    badges: checked ? [...previous.badges, badge.code] : previous.badges.filter(code => code !== badge.code),
                  }))} />
              ))}
              {numbers.map(({ key, label, text, time }) => (
                <Tick key={key} name={label} value={availableChoice[key]} disabled={busy || metrics === null}
                  description={<>{text && <span className="block">{text}</span>}{time && 'All your rooms together, private ones too.'}</>}
                  onChange={checked => setChoice(previous => ({ ...previous, [key]: checked }))} />
              ))}
            </div>
            {metricsQuery.isError && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-fg-muted">Could not load your numbers.</p>
                <Button variant="secondary" disabled={busy || metricsQuery.isFetching} onClick={() => void metricsQuery.refetch()}>
                  Try again
                </Button>
              </div>
            )}
            <section className="space-y-2 rounded-xl bg-surface-2 p-4">
              <h3 className="font-bold">This is what visitors see</h3>
              {enabled ? (
                <ShareCard share={previewOf(availableChoice, name, achievements, metrics, new Date().toISOString().slice(0, 10))} />
              ) : <p className="text-sm text-fg-muted">Choose at least one achievement or number.</p>}
            </section>
            <p className="text-sm text-fg-muted">Anyone with the link can see this without an account, until you take it back. A copy or screenshot stays. The numbers are those of today and don't change.</p>
            {error && <p role="alert" className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
              <Button variant="secondary" disabled={!enabled || busy} onClick={() => void make()}>Make link</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
