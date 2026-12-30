import React, { useId } from 'react';
import { Button } from '../../../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../../../components/ui/dialog';
import { canPublishMedia } from './callRules';
import type {
  CallDisabledControls,
  CallRole,
  CallViewCallbacks,
  CameraPreviewView,
  ConfirmedMediaView,
} from './types';

interface CameraPreviewDialogProps {
  role: CallRole;
  cameraPreview?: CameraPreviewView;
  media: ConfirmedMediaView;
  disabledControls?: CallDisabledControls;
  callbacks: CallViewCallbacks;
}

export const CameraPreviewDialog: React.FC<CameraPreviewDialogProps> = ({
  role,
  cameraPreview,
  media,
  disabledControls,
  callbacks,
}) => {
  const descriptionId = useId();

  if (!canPublishMedia(role) || !cameraPreview || cameraPreview.status === 'closed') {
    return null;
  }

  const handleCancel = () => {
    callbacks.onCancelCameraPreview?.();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) handleCancel();
      }}
    >
      <DialogContent aria-describedby={descriptionId}>
        <DialogTitle>Private camera preview</DialogTitle>
        <p id={descriptionId} className="text-sm text-fg-muted">
          Only you can see this preview until you share. People who join the call later can also
          see and hear you.
        </p>
        <div className="aspect-video rounded-xl bg-surface-2 border border-line overflow-hidden flex items-center justify-center">
          {cameraPreview.previewNode ?? (
            <p className="text-sm text-fg-muted">
              {cameraPreview.status === 'loading'
                ? 'Preparing camera preview…'
                : 'Camera preview ready'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={handleCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="default"
            disabled={
              cameraPreview.status === 'loading' ||
              Boolean(media.cameraSlotFull) ||
              Boolean(disabledControls?.shareCamera)
            }
            onClick={() => callbacks.onShareCamera?.()}
          >
            Share camera
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
