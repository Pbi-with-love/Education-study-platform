import React, { useEffect, useState } from 'react';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import type { RoomPreviewResponse } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { Switch } from '../../../components/ui/switch';
import { getPreference, setPreference } from '../../../lib/preferences';
import { adminViewText } from '../../../lib/privacyTexts';
import { ROOM_STATE_LABELS } from '../../../lib/roomState';
import { PHASE_NAMES } from '../constants';
import { refusalText } from '../state/entry';
import { timerName } from '../state/rhythm';
import { roomTypeLabel } from '../state/roomTypes';
import { AdminEntry } from './AdminEntry';
import { formatCountdown } from '../state/roomReducer';

interface RoomPreviewProps {
  data?: RoomPreviewResponse;
  dataUpdatedAt: number;
  /** A failed load with nothing to show. 'not-found' cannot be retried. */
  failure: 'not-found' | 'failed' | null;
  isJoining: boolean;
  errorMessage: string;
  onRetry: () => void;
  onJoin: (roomId: string, camera: boolean, microphone: boolean) => void;
  onWatch: (roomId: string) => void;
  onBackToRooms: () => void;
  /** Only for an admin whom an entry would let in. `null` means the entry is logged. */
  onAdminEnter?: (reason: string) => Promise<string | null>;
  /** Watching here is allowed by an entry that is logged already. */
  isLoggedVisit?: boolean;
}

const WATCH_TEXT =
  'The room sees that someone is watching, but not who. You cannot write, react, speak or turn on your camera, and it does not count as study time.';
const QUIET_ENTRY_TEXT =
  'Join with camera & mic off enters as a visible member for this visit without changing your saved camera and mic settings.';

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const TimerText: React.FC<{ preview: NonNullable<RoomPreviewResponse['preview']>; receivedAt: number }> = ({
  preview,
  receivedAt,
}) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, []);
  const timer = preview.timer;
  if (!timer) return null;
  return (
    <>
      <dt className="text-fg-muted">Timer</dt>
      <dd className="font-bold text-fg">
        {timerName(timer.cycleType)},{' '}
        {formatCountdown(timer, now, preview.serverTime - receivedAt)}{' '}
        {timer.status === 'paused' ? 'paused' : 'left'}
      </dd>
    </>
  );
};

export const RoomPreview: React.FC<RoomPreviewProps> = ({
  data,
  dataUpdatedAt,
  failure,
  isJoining,
  errorMessage,
  onRetry,
  onJoin,
  onWatch,
  onBackToRooms,
  onAdminEnter,
  isLoggedVisit = false,
}) => {
  const [camera, setCamera] = useState(() => getPreference('camera', false));
  const [microphone, setMicrophone] = useState(() => getPreference('microphone', false));
  const [pressed, setPressed] = useState<'join' | 'quiet' | 'watch'>('join');

  function content(): React.ReactNode {
    if (failure === 'not-found') {
      return <p className="text-base text-fg">We could not find this room.</p>;
    }
    if (failure) {
      return (
        <>
          <p className="text-base text-fg">We could not load this room.</p>
          <Button type="button" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        </>
      );
    }
    if (!data) {
      return (
        <div className="min-h-[360px] flex items-center justify-center gap-3">
          <LoaderCircle className="animate-spin text-primary" size={18} aria-hidden="true" />
          <span className="text-sm text-fg-muted">Loading room...</span>
        </div>
      );
    }

    const { preview, join, silent, roomId } = data;
    const showQuietJoin = camera || microphone;
    const quietDescribedBy = [
      'quiet-entry-note',
      !join.allowed && join.code ? 'join-refusal' : null,
    ]
      .filter(Boolean)
      .join(' ');
    if (!preview) {
      const code = join.code ?? silent.code;
      return (
        <>
          <h2 className="text-2xl font-display font-bold text-fg">Study room</h2>
          {code && <p className="text-base text-fg">{refusalText(code)}</p>}
          {onAdminEnter && <AdminEntry disabled={isJoining} onEnter={onAdminEnter} />}
        </>
      );
    }

    return (
      <>
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">Study room</p>
          <h2 className="text-2xl font-display font-bold text-fg line-clamp-2 break-words">
            {preview.title}
          </h2>
          <p className="text-sm text-fg-muted">Hosted by {preview.hostName}</p>
          {preview.description && (
            <p className="text-sm text-fg-muted max-w-prose line-clamp-4 break-words">
              {preview.description}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {preview.topic && <Badge>{preview.topic}</Badge>}
          <Badge>{capitalize(preview.difficultyLevel)}</Badge>
          {roomTypeLabel(preview.roomType) && <Badge>{roomTypeLabel(preview.roomType)}</Badge>}
        </div>
        <dl className="grid grid-cols-[96px_1fr] gap-2 text-sm">
          <dt className="text-fg-muted">State</dt>
          <dd className="font-bold text-fg">{ROOM_STATE_LABELS[preview.state]}</dd>
          {preview.phase === null ? (
            <dd className="col-start-2 font-bold text-fg">Chill room</dd>
          ) : (
            <>
              <dt className="text-fg-muted">Phase</dt>
              <dd className="font-bold text-fg">{PHASE_NAMES[preview.phase]}</dd>
            </>
          )}
          <TimerText preview={preview} receivedAt={dataUpdatedAt} />
          <dt className="text-fg-muted">People</dt>
          <dd className="font-bold text-fg">
            {preview.participantCount} of {preview.maxCapacity} people online
          </dd>
        </dl>
        <p className="text-sm text-fg-muted">You see the chat only after joining.</p>
        {preview.visibility !== 'public' && (
          <p className="text-xs text-fg-muted">{adminViewText('this room')}</p>
        )}

        <div className="border-t border-line pt-4 space-y-1">
          <div className="flex min-h-11 items-center justify-between gap-4">
            <span className="text-sm font-bold text-fg">Camera</span>
            <Switch
              aria-label="Camera"
              checked={camera}
              disabled={isJoining || !join.allowed}
              onCheckedChange={(value) => {
                if (isJoining || !join.allowed) return;
                setCamera(value);
                setPreference('camera', value);
              }}
            />
          </div>
          <div className="flex min-h-11 items-center justify-between gap-4">
            <span className="text-sm font-bold text-fg">Microphone</span>
            <Switch
              aria-label="Microphone"
              checked={microphone}
              disabled={isJoining || !join.allowed}
              onCheckedChange={(value) => {
                if (isJoining || !join.allowed) return;
                setMicrophone(value);
                setPreference('microphone', value);
              }}
            />
          </div>
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex gap-2 text-sm">
            <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
            <Button
              type="button"
              disabled={isJoining || !join.allowed}
              aria-describedby={join.allowed ? undefined : 'join-refusal'}
              onClick={() => {
                if (isJoining || !join.allowed) return;
                setPressed('join');
                onJoin(roomId, camera, microphone);
              }}
            >
              {isJoining && pressed === 'join' ? 'Joining...' : 'Join room'}
            </Button>
            {showQuietJoin && (
              <Button
                type="button"
                variant="soft"
                disabled={isJoining || !join.allowed}
                aria-describedby={quietDescribedBy}
                onClick={() => {
                  if (isJoining || !join.allowed) return;
                  setPressed('quiet');
                  onJoin(roomId, false, false);
                }}
              >
                {isJoining && pressed === 'quiet' ? 'Joining quietly...' : 'Join with camera & mic off'}
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={isJoining || !silent.allowed}
              onClick={() => {
                if (isJoining || !silent.allowed) return;
                setPressed('watch');
                onWatch(roomId);
              }}
            >
              {isJoining && pressed === 'watch' ? 'Joining...' : 'Watch silently'}
            </Button>
          </div>
          {!join.allowed && join.code && (
            <p id="join-refusal" className="text-sm text-fg-muted">
              {refusalText(join.code)}
            </p>
          )}
          {isLoggedVisit && (
            <p className="text-sm text-fg-muted">
              Your visit is already logged. You can watch until its 2 hours are over.
            </p>
          )}
          {showQuietJoin && (
            <p id="quiet-entry-note" className="text-xs text-fg-muted max-w-prose">
              {QUIET_ENTRY_TEXT}
            </p>
          )}
          <p className="text-xs text-fg-muted">{WATCH_TEXT}</p>
        </div>
      </>
    );
  }

  // One Back button, last in the card in every state: a click is not lost while loading ends.
  return (
    <Card aria-busy={!data && !failure} className="w-full max-w-[560px] mx-auto space-y-6">
      {content()}
      <Button
        key="back"
        type="button"
        variant="ghost"
        className="w-full sm:w-auto sm:-ml-4"
        onClick={onBackToRooms}
      >
        Back to rooms
      </Button>
    </Card>
  );
};
