import React from 'react';
import { Volume2 } from 'lucide-react';
import { Button } from '../../../../components/ui/button';
import { canPublishMedia, canSeeWatchDetails, getJoinNotice } from './callRules';
import type {
  CallDisabledControls,
  CallLifecycleView,
  CallRole,
  CallViewCallbacks,
  CallWatchView,
  ConfirmedMediaView,
} from './types';

interface CallStatusBannersProps {
  role: CallRole;
  call: CallLifecycleView;
  media: ConfirmedMediaView;
  watch: CallWatchView;
  disabledControls?: CallDisabledControls;
  callbacks: CallViewCallbacks;
}

export const CallStatusBanners: React.FC<CallStatusBannersProps> = ({
  role,
  call,
  media,
  watch,
  disabledControls,
  callbacks,
}) => {
  const showError = call.status === 'error' || Boolean(call.error);
  const showPlayAudio = call.status === 'connected' && Boolean(call.audioPlaybackBlocked);
  const showCameraFull = canPublishMedia(role) && Boolean(media.cameraSlotFull);

  const hasContent =
    call.status === 'idle' ||
    call.status === 'connecting' ||
    Boolean(call.pendingDisconnect) ||
    Boolean(call.anotherTabActive) ||
    call.status === 'unavailable' ||
    showError ||
    showPlayAudio ||
    showCameraFull;

  if (!hasContent) return null;

  return (
    <div className="space-y-2">
      {call.status === 'idle' && (
        <p className="rounded-xl bg-surface-2 border border-line p-3 text-xs text-fg-muted">
          {getJoinNotice(role, canSeeWatchDetails(role) && Boolean(watch.previewLocked))}
        </p>
      )}

      {call.status === 'connecting' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-info-tint text-info p-3 text-xs font-bold"
        >
          Connecting to call…
        </div>
      )}

      {call.pendingDisconnect && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-surface-2 border border-line text-fg-muted p-3 text-xs font-bold"
        >
          Leaving call…
        </div>
      )}

      {call.anotherTabActive && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-warning-tint text-warning p-3 text-xs font-bold"
        >
          Call active in another tab.
        </div>
      )}

      {call.status === 'unavailable' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-surface-2 border border-line text-fg-muted p-3 text-xs"
        >
          {call.unavailableReason || 'Video calls are currently unavailable.'}
        </div>
      )}

      {showError && (
        <div role="alert" className="rounded-xl bg-danger-tint text-danger p-3 space-y-2">
          <p className="text-xs font-bold">
            {call.error?.message || 'Unable to connect to the call.'}
          </p>
          {call.error?.retryable !== false && (
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={Boolean(disabledControls?.retry || call.pendingDisconnect)}
              onClick={() => callbacks.onRetry?.()}
            >
              Retry
            </Button>
          )}
        </div>
      )}

      {showPlayAudio && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-warning-tint text-warning p-3 space-y-2"
        >
          <p className="text-xs font-bold">Audio playback is paused by your browser.</p>
          <Button
            type="button"
            variant="soft"
            className="w-full"
            disabled={Boolean(disabledControls?.playAudio)}
            onClick={() => callbacks.onPlayAudio?.()}
          >
            <Volume2 size={16} aria-hidden="true" />
            Play audio
          </Button>
        </div>
      )}

      {showCameraFull && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-surface-2 border border-line p-3 space-y-2"
        >
          <p className="text-xs font-bold text-fg">No camera slots available</p>
          <p className="text-xs text-fg-muted">You can stay in the call and listen.</p>
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            disabled={Boolean(disabledControls?.keepListening)}
            onClick={() => callbacks.onKeepListening?.()}
          >
            Keep listening
          </Button>
        </div>
      )}
    </div>
  );
};
