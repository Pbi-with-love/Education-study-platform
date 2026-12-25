import React from 'react';
import { ReasonDialog } from '../../components/ui/reason-dialog';

interface CloseRoomDialogProps {
  open: boolean;
  room: { id: string; title: string } | null;
  onSubmit: (roomId: string, reason: string) => Promise<string | null>;
  onClose: () => void;
  onAfterCloseFocus: () => void;
}

export const CloseRoomDialog: React.FC<CloseRoomDialogProps> = ({ room, onSubmit, ...dialog }) => (
  <ReasonDialog
    {...dialog}
    title={`Close ${room?.title}?`}
    text={['Everyone inside is sent out. This cannot be undone.']}
    confirmLabel="Close room"
    busyLabel="Closing..."
    destructive
    onSubmit={(reason) => (room ? onSubmit(room.id, reason) : Promise.resolve(null))}
  />
);
