import React, { useEffect, useState } from 'react';
import type { Person } from '@nexus/contracts';
import { ReasonDialog } from '../../components/ui/reason-dialog';
import { RadioRows } from '../room';
import { suspensionEnd } from './rules';

const LENGTHS = [
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: 'lifted', label: 'Until an admin lifts it' },
];
const DEFAULT_LENGTH = '7';

interface SuspendDialogProps {
  open: boolean;
  person: Person | null;
  isChange: boolean;
  onSubmit: (until: string | null, reason: string) => Promise<string | null>;
  onClose: () => void;
  onAfterCloseFocus: () => void;
}

export const SuspendDialog: React.FC<SuspendDialogProps> = ({
  open,
  person,
  isChange,
  onSubmit,
  onClose,
  onAfterCloseFocus,
}) => {
  const [length, setLength] = useState(DEFAULT_LENGTH);
  useEffect(() => {
    if (!open) setLength(DEFAULT_LENGTH);
  }, [open]);

  return (
    <ReasonDialog
      open={open}
      title={
        isChange ? `Change the suspension of ${person?.displayName}?` : `Suspend ${person?.displayName}?`
      }
      text={['They are logged out everywhere at once and see the end date, not your reason.']}
      confirmLabel={isChange ? 'Save' : 'Suspend'}
      busyLabel={isChange ? 'Saving...' : 'Suspending...'}
      destructive
      onClose={onClose}
      onAfterCloseFocus={onAfterCloseFocus}
      // The end counts from the moment of sending, not from the opening.
      onSubmit={(reason) =>
        onSubmit(suspensionEnd(length === 'lifted' ? null : Number(length), Date.now()), reason)
      }
    >
      <legend className="text-sm font-bold text-fg mb-2">How long</legend>
      <RadioRows name="suspension-length" value={length} options={LENGTHS} onChange={setLength} />
    </ReasonDialog>
  );
};
