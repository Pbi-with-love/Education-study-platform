import React, { useState } from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureRoomJoinedPayload,
  fixtureUser,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import EditProfileModal from '../../src/features/profile/EditProfileModal';
import StudyRoom from '../../src/pages/StudyRoom';
import { setAccessToken } from '../../src/lib/http';
import { QUIZ_QUESTIONS } from '../../src/features/study-room/constants';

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
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('study-tok');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
      'POST /api/rooms/room-1/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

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

  async function enterActiveRoom(user: ReturnType<typeof userEvent.setup>) {
    const result = render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} isActive={true} />);
    await screen.findByText('DSA - Graph Sprint');
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.trigger('room:joined', fixtureRoomJoinedPayload);
    });
    await screen.findByText('Live Chat');
    return result;
  }

  it('QuizModal has role, aria-modal, name; backdrop click ignored; Escape cancels leaving without emitting or calling /leave and returns focus', async () => {
    const user = userEvent.setup();
    await enterActiveRoom(user);

    const leaveBtn = screen.getByRole('button', { name: /^Leave$/i });
    await user.click(leaveBtn);

    const dialog = await screen.findByRole('dialog', { name: /Quick Post-Session Check/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Backdrop click does nothing
    const overlay = document.querySelector('[data-slot="dialog-overlay"]') ?? dialog.parentElement!;
    await user.click(overlay);
    expect(screen.getByRole('dialog', { name: /Quick Post-Session Check/i })).toBeInTheDocument();

    // Escape cancels leaving: user stays in room, no room:leave emit, no POST /leave
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(leaveBtn);
    expect(screen.getByText('Live Chat')).toBeInTheDocument();
    expect(fakeSocket.emitted.some((e) => e.event === 'room:leave')).toBe(false);
    expect(stub.calls.some((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/leave')).toBe(false);
  });

  it('QuizModal ignores Escape after Submit & Leave and completes leaving', async () => {
    const user = userEvent.setup();
    await enterActiveRoom(user);

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await screen.findByRole('dialog', { name: /Quick Post-Session Check/i });

    for (const q of QUIZ_QUESTIONS) {
      await user.click(screen.getByRole('button', { name: q.options[0] }));
    }

    await user.click(screen.getByRole('button', { name: /Submit & Leave/i }));
    expect(await screen.findByText(/Great session! Leaving/i)).toBeInTheDocument();

    // Escape does nothing after submit
    await user.keyboard('{Escape}');
    expect(screen.getByText(/Great session! Leaving/i)).toBeInTheDocument();

    await waitFor(
      () => {
        expect(fakeSocket.emitted.some((e) => e.event === 'room:leave')).toBe(true);
        expect(stub.calls.some((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/leave')).toBe(true);
      },
      { timeout: 3000 },
    );
  });

  it('QuizModal is hidden while StudyRoom isActive is false and returns when isActive becomes true', async () => {
    const user = userEvent.setup();
    const { rerender } = await enterActiveRoom(user);

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    expect(await screen.findByRole('dialog', { name: /Quick Post-Session Check/i })).toBeInTheDocument();

    rerender(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} isActive={false} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} isActive={true} />);
    expect(await screen.findByRole('dialog', { name: /Quick Post-Session Check/i })).toBeInTheDocument();
  });
});
