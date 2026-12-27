import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LastSessionRoom } from '@nexus/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import Explore from '../../src/pages/Explore';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import {
  fixtureHistoryRoom,
  fixtureLastSession,
  fixtureOtherUser,
  fixtureUser,
} from '../helpers/fixtures';

interface StudyPlan {
  version: number;
  items: { id: string; text: string; done: boolean }[];
  currentId: string | null;
}

function makePlan(overrides: Partial<StudyPlan> = {}): StudyPlan {
  return {
    version: 0,
    items: [],
    currentId: null,
    ...overrides,
  };
}

describe('Spec 076: Explore personal study desk, private plan and RejoinCard', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
    stub.setRoute('GET', '/api/users/study-plan', {
      status: 200,
      body: { ok: true, plan: makePlan() },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('preserves standalone Explore rendering with welcoming copy, decorative motif, and no plan fetch when currentUser is omitted', async () => {
    render(<Explore />);

    await screen.findByRole('heading', { name: 'Study rooms' });
    expect(screen.getByRole('heading', { name: 'Explore the Network' })).toBeInTheDocument();
    expect(
      screen.queryByText('Discover active study nodes and trending knowledge clusters.'),
    ).not.toBeInTheDocument();

    const header = screen.getByRole('heading', { name: 'Explore the Network' }).closest('header')!;
    const motif = header.querySelector('svg[aria-hidden="true"]');
    expect(motif).not.toBeNull();

    // Standalone Explore without currentUser does not show plan trigger or fetch study-plan
    expect(screen.queryByRole('button', { name: /My study plan/i })).not.toBeInTheDocument();
    expect(stub.calls.filter((c) => c.path === '/api/users/study-plan')).toHaveLength(0);

    // Search, filters, topics and feed remain intact
    expect(screen.getByRole('combobox', { name: 'Topic' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Trending Topics/i })).toBeInTheDocument();
  });

  it('wires currentUser in ExploreRoute, opens My study plan on demand without a recent room, saves, cancels, and returns keyboard focus', async () => {
    const user = userEvent.setup();
    let serverPlan = makePlan({
      version: 1,
      items: [{ id: 'p-1', text: 'Private anatomy flashcards', done: false }],
      currentId: 'p-1',
    });

    stub.setRoute('GET', '/api/users/last-session', {
      status: 200,
      body: { ok: true, room: null },
    });
    stub.setRoute('GET', '/api/users/study-plan', () => ({
      status: 200,
      body: { ok: true, plan: structuredClone(serverPlan) },
    }));
    stub.setRoute('PUT', '/api/users/study-plan', (req) => {
      const body = req.jsonBody as StudyPlan;
      serverPlan = {
        version: body.version + 1,
        items: structuredClone(body.items),
        currentId: body.currentId,
      };
      return { status: 200, body: { ok: true, plan: structuredClone(serverPlan) } };
    });

    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });

    // No empty rejoin hero
    expect(screen.queryByRole('region', { name: 'Rejoin' })).not.toBeInTheDocument();
    expect(screen.queryByText('Continue where you left off')).not.toBeInTheDocument();

    // Exactly one My study plan trigger in the Explore header
    const planTriggers = screen.getAllByRole('button', { name: /My study plan/i });
    expect(planTriggers).toHaveLength(1);
    const exploreHeader = screen
      .getByRole('heading', { name: 'Explore the Network' })
      .closest('header')!;
    expect(within(exploreHeader).getByRole('button', { name: /My study plan/i })).toBe(
      planTriggers[0],
    );

    // No GET on arrival and no private task text leaked on the public-facing surface
    expect(stub.calls.filter((c) => c.path === '/api/users/study-plan')).toHaveLength(0);
    expect(screen.queryByText('Private anatomy flashcards')).not.toBeInTheDocument();

    // Deliberate keyboard open
    planTriggers[0].focus();
    expect(planTriggers[0]).toHaveFocus();
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Private anatomy flashcards')).toBeInTheDocument();
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/users/study-plan'),
    ).toHaveLength(1);

    // Add and save a new task
    await user.type(within(dialog).getByLabelText(/New task/i), 'Review IELTS listening set');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));
    await user.click(within(dialog).getByRole('button', { name: /Save/i }));
    await waitFor(() =>
      expect(
        stub.calls.filter((c) => c.method === 'PUT' && c.path === '/api/users/study-plan'),
      ).toHaveLength(1),
    );

    // Cancel / Escape closes and returns focus to the trigger without leaking text
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument(),
    );
    expect(planTriggers[0]).toHaveFocus();
    expect(screen.queryByText('Review IELTS listening set')).not.toBeInTheDocument();

    // Reopen, edit without saving, cancel discards and returns focus
    await user.keyboard('{Enter}');
    const reopened = await screen.findByRole('dialog', { name: /My study plan/i });
    await user.type(within(reopened).getByLabelText(/New task/i), 'Unsaved draft task');
    await user.click(within(reopened).getByRole('button', { name: /Add task/i }));
    await user.click(within(reopened).getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument(),
    );
    expect(planTriggers[0]).toHaveFocus();
    expect(screen.queryByText('Unsaved draft task')).not.toBeInTheDocument();
  });

  it('prevents cross-account private plan leakage on direct currentUser change', async () => {
    const user = userEvent.setup();
    let activePlan = makePlan({
      version: 1,
      items: [{ id: 'a-1', text: 'Alex confidential exam checklist', done: false }],
      currentId: 'a-1',
    });

    stub.setRoute('GET', '/api/users/study-plan', () => ({
      status: 200,
      body: { ok: true, plan: structuredClone(activePlan) },
    }));

    const { rerender } = render(<Explore currentUser={fixtureUser} />);
    await screen.findByRole('heading', { name: 'Study rooms' });

    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Alex confidential exam checklist')).toBeInTheDocument();

    // Switch directly to another account
    activePlan = makePlan({
      version: 1,
      items: [{ id: 'm-1', text: 'Maya paper outline', done: false }],
      currentId: 'm-1',
    });
    rerender(<Explore currentUser={fixtureOtherUser} />);

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Alex confidential exam checklist')).not.toBeInTheDocument();

    // Opening as Maya shows only Maya's plan
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const mayaDialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(mayaDialog).findByText('Maya paper outline')).toBeInTheDocument();
    expect(within(mayaDialog).queryByText('Alex confidential exam checklist')).not.toBeInTheDocument();
  });

  it('renders RejoinCard with host, topic, state, occupancy, decorative motif, no duplicate plan trigger, and handles busy and retry', async () => {
    const user = userEvent.setup();
    let resolveFirstAttempt!: (ok: boolean) => void;
    let attempt = 0;
    const enter = vi.fn(async (_room: LastSessionRoom) => {
      attempt += 1;
      if (attempt === 1) {
        return new Promise<boolean>((resolve) => {
          resolveFirstAttempt = resolve;
        });
      }
      return true;
    });

    stub.setRoute('GET', '/api/users/last-session', {
      status: 200,
      body: {
        ok: true,
        room: {
          ...fixtureLastSession.room!,
          state: 'focusing',
          participantCount: 1,
        },
      },
    });

    const { rerender } = render(
      <Explore
        currentUser={fixtureUser}
        rejoin={{
          inRoom: false,
          errorMessage: 'Connection interrupted. Try again.',
          enter,
        }}
      />,
    );

    await screen.findByRole('heading', { name: 'Study rooms' });
    const rejoinSection = screen.getByRole('region', { name: 'Rejoin' });

    // Exactly one My study plan trigger across the entire page (in header, not duplicated in RejoinCard)
    expect(screen.getAllByRole('button', { name: /My study plan/i })).toHaveLength(1);
    expect(within(rejoinSection).queryByRole('button', { name: /My study plan/i })).not.toBeInTheDocument();

    // Real room details: title, topic, host, state, singular occupancy, decorative motif
    expect(rejoinSection).toHaveTextContent(fixtureHistoryRoom.title);
    expect(rejoinSection).toHaveTextContent(fixtureHistoryRoom.topic);
    expect(rejoinSection).toHaveTextContent(fixtureHistoryRoom.hostName);
    expect(rejoinSection).toHaveTextContent('Focusing');
    expect(rejoinSection).toHaveTextContent('1 person online');
    expect(rejoinSection.querySelector('svg[aria-hidden="true"]')).not.toBeNull();

    // Busy state while joining, then error alert, then retry
    const rejoinBtn = within(rejoinSection).getByRole('button', { name: /Rejoin/i });
    await user.click(rejoinBtn);
    expect(rejoinBtn).toBeDisabled();

    resolveFirstAttempt(false);
    expect(await within(rejoinSection).findByRole('alert')).toHaveTextContent(
      'Connection interrupted. Try again.',
    );
    expect(rejoinBtn).toBeEnabled();

    await user.click(rejoinBtn);
    await waitFor(() => expect(enter).toHaveBeenCalledTimes(2));

    // Rejoin stays hidden when already in a room
    rerender(
      <Explore
        currentUser={fixtureUser}
        rejoin={{
          inRoom: true,
          errorMessage: '',
          enter,
        }}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Rejoin' })).not.toBeInTheDocument();
  });

  it('handles full refusal and hides forbidden last-session entries without autojoining', async () => {
    const enter = vi.fn(async () => true);

    stub.setRoute('GET', '/api/users/last-session', {
      status: 200,
      body: {
        ok: true,
        room: {
          ...fixtureLastSession.room!,
          join: { allowed: false, code: 'ROOM_FULL' },
        },
      },
    });

    const { unmount } = render(
      <Explore
        currentUser={fixtureUser}
        rejoin={{ inRoom: false, errorMessage: '', enter }}
      />,
    );

    await screen.findByRole('heading', { name: 'Study rooms' });
    const rejoinSection = screen.getByRole('region', { name: 'Rejoin' });
    expect(within(rejoinSection).getByRole('button', { name: /Rejoin/i })).toBeDisabled();
    expect(within(rejoinSection).getByText('This room is full right now.')).toBeInTheDocument();
    expect(enter).not.toHaveBeenCalled();
    unmount();

    // Forbidden entry (INVITE_REQUIRED) must not be exposed
    stub.setRoute('GET', '/api/users/last-session', {
      status: 200,
      body: {
        ok: true,
        room: {
          ...fixtureLastSession.room!,
          join: { allowed: false, code: 'INVITE_REQUIRED' },
        },
      },
    });

    render(
      <Explore
        currentUser={fixtureUser}
        rejoin={{ inRoom: false, errorMessage: '', enter }}
      />,
    );
    await screen.findByRole('heading', { name: 'Study rooms' });
    expect(screen.queryByRole('region', { name: 'Rejoin' })).not.toBeInTheDocument();
    expect(enter).not.toHaveBeenCalled();
  });
});
