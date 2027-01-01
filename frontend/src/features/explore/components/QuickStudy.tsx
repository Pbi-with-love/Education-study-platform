import React, { useState } from 'react';
import { Timer } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { cn } from '../../../lib/utils';
import {
  QUICK_STUDY_DURATIONS,
  formatQuickStudyTime,
  type useQuickStudy,
  type QuickStudyStatus,
} from '../useQuickStudy';

const STATUS_BADGE_VARIANT: Record<QuickStudyStatus, 'neutral' | 'primary' | 'warning' | 'success'> = {
  idle: 'neutral',
  running: 'primary',
  paused: 'warning',
  finished: 'success',
};

const STATUS_LABEL: Record<QuickStudyStatus, string> = {
  idle: 'Ready',
  running: 'Running',
  paused: 'Paused',
  finished: 'Finished',
};

const PROMPT_COPY: Record<QuickStudyStatus, string> = {
  idle: 'Pick a block and focus at your own pace.',
  running: 'Stay with one task until the timer ends.',
  paused: 'Timer paused. Resume when you are ready.',
  finished: 'Study block complete. Take a short breath or start another.',
};

const TIME_COLOR: Record<QuickStudyStatus, string> = {
  idle: 'text-fg',
  running: 'text-primary',
  paused: 'text-fg-muted',
  finished: 'text-success',
};

/** Compact solo countdown control. The page owns the timer, so it outlives a change of view. */
export const QuickStudy: React.FC<{ timer: ReturnType<typeof useQuickStudy> }> = ({ timer }) => {
  const [open, setOpen] = useState(false);
  const {
    durationMinutes,
    status,
    remainingMs,
    selectDuration,
    start,
    pause,
    resume,
    end,
  } = timer;

  const formattedTime = formatQuickStudyTime(remainingMs);
  const isLocked = status === 'running' || status === 'paused';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button
          type="button"
          variant={status === 'idle' ? 'secondary' : 'soft'}
          className="w-full sm:w-auto"
        >
          <Timer size={20} aria-hidden="true" />
          {status === 'idle' && 'Quick study'}
          {status === 'running' && (
            <>
              Quick study · <span className="tabular-nums">{formattedTime}</span>
            </>
          )}
          {status === 'paused' && (
            <>
              Quick study · Paused <span className="tabular-nums">{formattedTime}</span>
            </>
          )}
          {status === 'finished' && 'Quick study · Done'}
        </Button>
      </DialogPrimitive.Trigger>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {status === 'finished'
          ? `Quick study complete. ${durationMinutes}-minute solo study block finished.`
          : ''}
      </div>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-backdrop p-4">
          <DialogPrimitive.Content
            aria-modal="true"
            aria-describedby="quick-study-desc"
            onPointerDownOutside={(event) => event.preventDefault()}
            className="relative my-auto grid w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto gap-4 rounded-2xl border border-line bg-surface-1 p-4 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <DialogPrimitive.Title className="text-xl font-display font-bold text-fg">
                Quick study
              </DialogPrimitive.Title>
              <Badge variant={STATUS_BADGE_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>
            </div>

          <p className="text-sm text-fg">{PROMPT_COPY[status]}</p>

          <div className="bg-surface-2 rounded-xl p-4 flex items-center justify-between gap-4">
            <p className={cn('text-3xl font-bold tabular-nums', TIME_COLOR[status])}>
              {formattedTime}
            </p>
            <p className="text-sm text-fg-muted">{durationMinutes} min block</p>
          </div>

          <div role="group" aria-label="Study block duration" className="grid grid-cols-3 gap-2">
            {QUICK_STUDY_DURATIONS.map((minutes) => (
              <Button
                key={minutes}
                type="button"
                variant={durationMinutes === minutes ? 'soft' : 'secondary'}
                aria-pressed={durationMinutes === minutes}
                disabled={isLocked}
                className="transition-none"
                onClick={() => selectDuration(minutes)}
              >
                {minutes} min
              </Button>
            ))}
          </div>

          <p id="quick-study-desc" className="text-sm text-fg-muted max-w-prose">
            Solo timer only. Does not join a room, count toward study progress, or survive leaving
            Explore or refreshing.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {status === 'idle' && (
              <>
                <Button type="button" variant="default" onClick={start}>
                  Start
                </Button>
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </>
            )}

            {status === 'running' && (
              <>
                <Button type="button" variant="default" onClick={pause}>
                  Pause
                </Button>
                <Button type="button" variant="destructive" onClick={end}>
                  End
                </Button>
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Collapse
                </Button>
              </>
            )}

            {status === 'paused' && (
              <>
                <Button type="button" variant="default" onClick={resume}>
                  Resume
                </Button>
                <Button type="button" variant="destructive" onClick={end}>
                  End
                </Button>
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Collapse
                </Button>
              </>
            )}

            {status === 'finished' && (
              <>
                <Button type="button" variant="default" onClick={start}>
                  Start again
                </Button>
                <Button type="button" variant="secondary" onClick={end}>
                  Reset
                </Button>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </>
            )}
          </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
