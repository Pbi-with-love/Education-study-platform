import React, { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { ReasonDialog } from '../../../components/ui/reason-dialog';

interface AdminEntryProps {
  disabled?: boolean;
  onEnter: (reason: string) => Promise<string | null>;
}

export const AdminEntry: React.FC<AdminEntryProps> = ({ disabled = false, onEnter }) => {
  const [open, setOpen] = useState(false);
  // A block of its own: the Back button must not end up beside it.
  return (
    <div>
      <Button
        type="button"
        variant="secondary"
        className="w-full sm:w-auto"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        Look into this room as an admin
      </Button>
      <ReasonDialog
        open={open}
        title="Look into this room as an admin?"
        text={[
          'You enter as a silent viewer. The people inside see that someone is watching, but not who, and not that it is an admin.',
          'This visit is logged with your name and your reason. It is open for 2 hours.',
        ]}
        confirmLabel="Enter and log"
        busyLabel="Entering..."
        onSubmit={onEnter}
        onClose={() => setOpen(false)}
      />
    </div>
  );
};
