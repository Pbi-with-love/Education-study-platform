import React, { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { render } from '../helpers/render';
import EditProfileModal from '../../src/features/profile/EditProfileModal';

function EditProfileHarness({ editSaving = false }: { editSaving?: boolean }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    displayName: 'Alex Rivera',
    username: 'alexrivera',
    headline: 'Systems learner',
    bio: 'Building things',
  });

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Edit Neural Profile
      </button>
      <EditProfileModal
        isOpen={open}
        editForm={form}
        setEditForm={setForm}
        editError=""
        editSaving={editSaving}
        onSave={async () => {}}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

describe('UI Dialogs (Spec 021)', () => {
  it('EditProfileModal has dialog role, aria-modal, accessible name, Escape closes and returns focus, and ignores backdrop click', async () => {
    const user = userEvent.setup();
    render(<EditProfileHarness />);

    const trigger = screen.getByRole('button', { name: /Edit Neural Profile/i });
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: /Edit Neural Profile/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Backdrop click does nothing
    const overlay = document.querySelector('[data-slot="dialog-overlay"]') ?? dialog.parentElement!;
    await user.click(overlay);
    expect(screen.getByRole('dialog', { name: /Edit Neural Profile/i })).toBeInTheDocument();

    // Escape closes and returns focus to trigger
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('EditProfileModal ignores Escape while saving', async () => {
    const user = userEvent.setup();
    render(<EditProfileHarness editSaving={true} />);

    await user.click(screen.getByRole('button', { name: /Edit Neural Profile/i }));
    await screen.findByRole('dialog', { name: /Edit Neural Profile/i });

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: /Edit Neural Profile/i })).toBeInTheDocument();
  });
});
