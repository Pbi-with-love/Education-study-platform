import React, { useEffect, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import type { RoomInvite } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';

interface InviteListProps {
  roomSlugOrId: string;
  invites: RoomInvite[];
  isLoading: boolean;
  error: string | null;
  busyKey: string | null;
  needsManualCopy: string | null;
  shortcutText: string;
  onRetry: () => void;
  onCopy: (url: string, key: string, inputEl: HTMLInputElement | null) => void;
  onWithdraw: (invite: RoomInvite) => void;
}

export function buildInviteUrl(roomSlugOrId: string, code?: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const base = `${origin}/rooms/${encodeURIComponent(roomSlugOrId)}`;
  return code ? `${base}?invite=${encodeURIComponent(code)}` : base;
}

function formatExpiry(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const InviteList: React.FC<InviteListProps> = ({
  roomSlugOrId,
  invites,
  isLoading,
  error,
  busyKey,
  needsManualCopy,
  shortcutText,
  onRetry,
  onCopy,
  onWithdraw,
}) => {
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    for (const el of Object.values(inputRefs.current)) {
      if (el) {
        el.scrollLeft = el.scrollWidth;
      }
    }
  }, [invites]);

  useEffect(() => {
    if (!needsManualCopy) return;
    const el = inputRefs.current[needsManualCopy];
    if (el) {
      el.focus();
      el.select();
    }
  }, [invites, needsManualCopy]);

  if (isLoading) {
    return <p className="text-sm text-fg-muted py-2">Loading links...</p>;
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-center justify-between gap-3 text-sm"
      >
        <span className="flex items-start gap-2 min-w-0">
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span className="break-words">{error}</span>
        </span>
        <Button type="button" variant="secondary" onClick={onRetry} className="shrink-0">
          Try again
        </Button>
      </div>
    );
  }

  if (invites.length === 0) {
    return <p className="text-sm text-fg-muted py-2">No invite links yet.</p>;
  }

  return (
    <ul className="divide-y divide-line">
      {invites.map((invite) => {
        const url = buildInviteUrl(roomSlugOrId, invite.code);
        const isRowBusy = busyKey === `revoke:${invite.id}`;
        return (
          <li key={invite.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
            <Input
              ref={(el) => {
                inputRefs.current[invite.id] = el;
                if (el) {
                  el.scrollLeft = el.scrollWidth;
                }
              }}
              readOnly
              value={url}
              aria-label={`Invite link ${invite.id}`}
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="space-y-1">
              {needsManualCopy === invite.id && (
                <p aria-live="polite" className="text-xs text-fg-muted">
                  {shortcutText}
                </p>
              )}
              <p className="text-xs text-fg-muted">
                Works until {formatExpiry(invite.expiresAt)}
              </p>
            </div>
            <div className="flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={isRowBusy}
                onClick={() => onCopy(url, invite.id, inputRefs.current[invite.id] ?? null)}
              >
                Copy link
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={isRowBusy}
                className="text-danger hover:text-danger"
                onClick={() => onWithdraw(invite)}
              >
                Withdraw
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
};
