import React from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { LiveParticipant, RoomSnapshot } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import LandingFeatures from '../../src/features/landing/LandingFeatures';
import { StudyRoomIllustration } from '../../src/features/auth/StudyRoomIllustration';
import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  emit,
  enterRoom,
  installAppStub,
  sent,
} from '../helpers/app';
import {
  fixtureHistoryRoom,
  fixtureJoinResponse,
  fixtureOtherLiveParticipant,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';
import { render } from '../helpers/render';

type StudyAvailability = 'focusing' | 'available' | 'need_help' | 'break' | 'away';

interface StudyPresence {
  availability: StudyAvailability;
  activity?: string;
}

type ParticipantWithPresence = LiveParticipant & {
  studyPresence?: StudyPresence;
};

type SnapshotWithPresence = Omit<RoomSnapshot, 'participants'> & {
  participants: ParticipantWithPresence[];
};

describe('Spec 063: study presence (availability + optional activity)', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
    stub.setRoute('POST', '/api/rooms/room-2/join', {
      status: 200,
      body: { ...fixtureJoinResponse, room: fixtureHistoryRoom, sessionId: 'session-2' },
    });
    stub.setRoute('POST', '/api/rooms/room-2/leave', {
      status: 200,
      body: { ok: true, message: 'Left room successfully.' },
    });
    media = mockMedia();
    user = userEvent.setup();
  });

  afterEach(() => {
    toast.dismiss();
    media.restore();
    window.localStorage.clear();
    setAccessToken(null);
    stub.restore();
  });

  const enter = (snapshot: Partial<SnapshotWithPresence> = {}) =>
    enterRoom(user, fakeSocket, { snapshot: snapshot as Partial<RoomSnapshot> });

  it('joins with no forced prompt and renders all 5 availability options with aria-pressed and legacy fallback', async () => {
    await enter({
      participants: [
        { ...fixtureSelfLiveParticipant, status: 'reading' },
        { ...fixtureOtherLiveParticipant, status: 'coding' },
        {
          ...fixtureOtherLiveParticipant,
          userId: 'user-3',
          username: 'sam',
          displayName: 'Sam Lee',
          socketId: 'sock-sam',
          status: 'stuck',
        },
      ],
    });

    // No forced modal/dialog on join
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // All 5 availability buttons exist with aria-pressed semantics
    const focusingBtn = screen.getByRole('button', { name: /^Focusing$/i });
    const availableBtn = screen.getByRole('button', { name: /^Available$/i });
    const needHelpBtn = screen.getByRole('button', { name: /^Need help$/i });
    const breakBtn = screen.getByRole('button', { name: /^Taking a break$/i });
    const awayBtn = screen.getByRole('button', { name: /^Away$/i });

    expect(focusingBtn).toHaveAttribute('aria-pressed', 'true');
    expect(availableBtn).toHaveAttribute('aria-pressed', 'false');
    expect(needHelpBtn).toHaveAttribute('aria-pressed', 'false');
    expect(breakBtn).toHaveAttribute('aria-pressed', 'false');
    expect(awayBtn).toHaveAttribute('aria-pressed', 'false');

    // Initial room:join omits studyPresence so another live tab's entry can be inherited
    const joinPayloads = sent(fakeSocket, 'room:join') as Array<Record<string, unknown>>;
    expect(joinPayloads).toHaveLength(1);
    expect(joinPayloads[0]).not.toHaveProperty('studyPresence');

    // Legacy fallback: Maya (status: 'coding', no studyPresence) -> Focusing with NO inferred 'Coding' activity
    const peoplePane = screen.getByText('Participants').closest('aside')!;
    expect(within(peoplePane).queryByText('Coding')).not.toBeInTheDocument();
    expect(within(peoplePane).getAllByText('Focusing').length).toBeGreaterThanOrEqual(2);
    expect(within(peoplePane).getAllByText('Need help').length).toBeGreaterThanOrEqual(2);

    // Room insight summarizes connected others by resolved availability
    expect(screen.getByText('1 Need help, 1 Focusing')).toBeInTheDocument();
  });

  it('explains room visibility before sharing activity, supports all 7 presets + custom text, independent edits, and clearing', async () => {
    await enter({
      participants: [
        {
          ...fixtureSelfLiveParticipant,
          status: 'reading',
          studyPresence: { availability: 'focusing' },
        },
        {
          ...fixtureOtherLiveParticipant,
          status: 'reading',
          studyPresence: { availability: 'available', activity: 'Practicing' },
        },
      ],
    });

    // Open optional activity editor
    const toggleActivityBtn = screen.getByRole('button', { name: /Add activity|Change activity|Activity/i });
    await user.click(toggleActivityBtn);

    // Visibility explanation is shown before sharing
    expect(screen.getByText(/visible to everyone in this room/i)).toBeInTheDocument();

    // All 7 presets are offered
    for (const preset of [
      'Reading',
      'Practicing',
      'Memorizing',
      'Writing',
      'Listening',
      'Researching',
      'Coding',
    ]) {
      expect(screen.getByRole('button', { name: new RegExp(`^${preset}$`, 'i') })).toBeInTheDocument();
    }

    // Select 'Coding' preset -> emits legacy status 'coding' + studyPresence { availability: 'focusing', activity: 'Coding' }
    await user.click(screen.getByRole('button', { name: /^Coding$/i }));
    const emitsAfterCoding = sent(fakeSocket, 'participant:status') as Array<Record<string, unknown>>;
    expect(emitsAfterCoding.at(-1)).toEqual({
      roomId: 'room-1',
      status: 'coding',
      studyPresence: { availability: 'focusing', activity: 'Coding' },
    });

    // No optimistic success before server confirmation
    expect(screen.getByRole('button', { name: /^Coding$/i })).toHaveAttribute('aria-pressed', 'false');

    // Confirm from server
    await act(async () => {
      fakeSocket.answerLastAck('participant:status', { ok: true });
    });
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: {
        ...fixtureSelfLiveParticipant,
        status: 'coding',
        studyPresence: { availability: 'focusing', activity: 'Coding' },
      },
    });
    expect(screen.getByRole('button', { name: /^Coding$/i })).toHaveAttribute('aria-pressed', 'true');

    // Change availability to Need help -> preserves confirmed activity 'Coding', sends legacy status 'stuck'
    await user.click(screen.getByRole('button', { name: /^Need help$/i }));
    const emitsAfterNeedHelp = sent(fakeSocket, 'participant:status') as Array<Record<string, unknown>>;
    expect(emitsAfterNeedHelp.at(-1)).toEqual({
      roomId: 'room-1',
      status: 'stuck',
      studyPresence: { availability: 'need_help', activity: 'Coding' },
    });
    await act(async () => {
      fakeSocket.answerLastAck('participant:status', { ok: true });
    });
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: {
        ...fixtureSelfLiveParticipant,
        status: 'stuck',
        studyPresence: { availability: 'need_help', activity: 'Coding' },
      },
    });
    expect(screen.getByRole('button', { name: /^Need help$/i })).toHaveAttribute('aria-pressed', 'true');

    // Set custom activity with leading/trailing spaces -> trimmed, preserves availability 'need_help'
    const customInput = screen.getByLabelText(/Custom activity/i);
    await user.clear(customInput);
    await user.type(customInput, '  Biology chapter 5 flashcards  ');
    await user.click(screen.getByRole('button', { name: /^Share$/i }));

    const emitsAfterCustom = sent(fakeSocket, 'participant:status') as Array<Record<string, unknown>>;
    expect(emitsAfterCustom.at(-1)).toEqual({
      roomId: 'room-1',
      status: 'stuck',
      studyPresence: { availability: 'need_help', activity: 'Biology chapter 5 flashcards' },
    });
    await act(async () => {
      fakeSocket.answerLastAck('participant:status', { ok: true });
    });
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: {
        ...fixtureSelfLiveParticipant,
        status: 'stuck',
        studyPresence: { availability: 'need_help', activity: 'Biology chapter 5 flashcards' },
      },
    });

    // Confirmed activity renders in participant list and self tile
    expect(screen.getAllByText('Biology chapter 5 flashcards').length).toBeGreaterThanOrEqual(2);

    // Clear activity -> omits activity, keeps availability 'need_help'
    await user.click(screen.getByRole('button', { name: /^Clear$/i }));
    const emitsAfterClear = sent(fakeSocket, 'participant:status') as Array<Record<string, unknown>>;
    expect(emitsAfterClear.at(-1)).toEqual({
      roomId: 'room-1',
      status: 'stuck',
      studyPresence: { availability: 'need_help' },
    });
    await act(async () => {
      fakeSocket.answerLastAck('participant:status', { ok: true });
    });
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: {
        ...fixtureSelfLiveParticipant,
        status: 'stuck',
        studyPresence: { availability: 'need_help' },
      },
    });
    expect(screen.queryByText('Biology chapter 5 flashcards')).not.toBeInTheDocument();
  });

  it('validates custom activity text (empty, >80 UTF-16 units, control chars) without emitting', async () => {
    await enter({
      participants: [
        { ...fixtureSelfLiveParticipant, studyPresence: { availability: 'focusing' } },
      ],
    });

    await user.click(screen.getByRole('button', { name: /Add activity|Change activity|Activity/i }));
    const customInput = screen.getByLabelText(/Custom activity/i);
    const shareBtn = screen.getByRole('button', { name: /^Share$/i });

    // Empty / whitespace only
    await user.type(customInput, '   ');
    await user.click(shareBtn);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(sent(fakeSocket, 'participant:status')).toHaveLength(0);

    // Over 80 UTF-16 units
    await user.clear(customInput);
    await user.type(customInput, 'a'.repeat(81));
    await user.click(shareBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/80/);
    expect(sent(fakeSocket, 'participant:status')).toHaveLength(0);

    // Control characters
    await user.clear(customInput);
    await user.click(customInput);
    await user.paste('Notes\u0007here');
    await user.click(shareBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/control/i);
    expect(sent(fakeSocket, 'participant:status')).toHaveLength(0);
  });

  it('prevents duplicate submits while in flight and handles failure without optimistic flip', async () => {
    await enter({
      participants: [
        { ...fixtureSelfLiveParticipant, studyPresence: { availability: 'focusing' } },
      ],
    });

    const availableBtn = screen.getByRole('button', { name: /^Available$/i });
    const awayBtn = screen.getByRole('button', { name: /^Away$/i });

    await user.click(availableBtn);
    // Second click while first ack is pending must not emit again
    await user.click(awayBtn);
    expect(sent(fakeSocket, 'participant:status')).toHaveLength(1);

    // Server refuses update
    await act(async () => {
      fakeSocket.answerLastAck('participant:status', {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many requests. Try again later.',
      });
    });

    // Error is shown and confirmed availability remains Focusing
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Focusing$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(availableBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('handles other-tab updates, legacy status-only clearing stale presence, reconnect/rejoin, and room switch without stale text', async () => {
    await enter({
      participants: [
        {
          ...fixtureSelfLiveParticipant,
          status: 'reading',
          studyPresence: { availability: 'break', activity: 'Listening' },
        },
        {
          ...fixtureOtherLiveParticipant,
          status: 'reading',
          studyPresence: { availability: 'available', activity: 'Writing' },
        },
      ],
    });

    expect(screen.getByRole('button', { name: /^Taking a break$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Listening').length).toBeGreaterThanOrEqual(1);

    // Other tab updates our presence -> reflected via participant:updated
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: {
        ...fixtureSelfLiveParticipant,
        status: 'reading',
        studyPresence: { availability: 'available', activity: 'Researching' },
      },
    });
    expect(screen.getByRole('button', { name: /^Available$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Researching').length).toBeGreaterThanOrEqual(1);

    // Legacy status-only update for Maya (no studyPresence) clears stale 'Writing' activity
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: {
        ...fixtureOtherLiveParticipant,
        status: 'reading',
      },
    });
    expect(screen.queryByText('Writing')).not.toBeInTheDocument();

    // Drop and reconnect -> room:join carries confirmed studyPresence
    fakeSocket.connected = false;
    await act(async () => {
      fakeSocket.trigger('disconnect', 'transport close');
    });
    await waitFor(() => {
      expect(sent(fakeSocket, 'room:join').length).toBeGreaterThanOrEqual(2);
    });
    const rejoinPayload = sent(fakeSocket, 'room:join').at(-1) as Record<string, unknown>;
    expect(rejoinPayload).toMatchObject({
      roomId: 'room-1',
      status: 'reading',
      studyPresence: { availability: 'available', activity: 'Researching' },
    });

    const rejoinedSelf: ParticipantWithPresence = {
      ...fixtureSelfLiveParticipant,
      status: 'reading',
      studyPresence: { availability: 'available', activity: 'Researching' },
    };
    await answerJoin(fakeSocket, {
      participants: [rejoinedSelf],
    });

    // Type draft custom activity, then leave and enter room-2 -> no stale draft or old presence
    await user.click(screen.getByRole('button', { name: /Add activity|Change activity|Activity/i }));
    await user.type(screen.getByLabelText(/Custom activity/i), 'Unsent draft from room 1');

    await user.click(screen.getByRole('button', { name: /^Leave room$/i }));
    await user.click(await screen.findByRole('button', { name: /Back to rooms/i }));
    fakeSocket.emitted.length = 0;

    await user.click(await screen.findByRole('button', { name: /^Rejoin room$/i }));
    await waitFor(() => expect(sent(fakeSocket, 'room:join')).toHaveLength(1));
    expect(sent(fakeSocket, 'room:join')[0]).not.toHaveProperty('studyPresence');

    await answerJoin(fakeSocket, {
      ...fixtureSnapshot,
      roomId: fixtureHistoryRoom.id,
      sessionId: 'session-2',
      participants: [
        {
          ...fixtureSelfLiveParticipant,
          status: 'reading',
        },
      ],
    });

    expect(screen.queryByText('Researching')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('Unsent draft from room 1')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Focusing$/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('replaces developer-centric landing and auth examples with subject-neutral copy', () => {
    const { unmount } = render(
      <LandingFeatures currentUser={fixtureUser} onStart={() => {}} onOpenLogin={() => {}} />,
    );
    expect(document.body).not.toHaveTextContent(/coding, reading, or stuck/i);
    expect(screen.getByText(/Focusing/i)).toBeInTheDocument();
    expect(screen.getByText(/Need help/i)).toBeInTheDocument();
    unmount();

    render(<StudyRoomIllustration />);
    expect(document.body).not.toHaveTextContent(/Graph theory/i);
    expect(document.body).not.toHaveTextContent(/BFS traversal/i);
    expect(document.body).not.toHaveTextContent(/Proof outline/i);
    expect(document.body).not.toHaveTextContent(/\bCoding\b/i);
  });
});
