import React from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser, RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../helpers/room';
import Dashboard from '../../src/pages/Dashboard';
import { ParticipantsSidebar } from '../../src/features/room/components/ParticipantsSidebar';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub, type RecordedFetchCall } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureSkillTree,
  fixtureSnapshot,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

interface PlanItem {
  id: string;
  text: string;
  done: boolean;
}

interface StudyPlan {
  version: number;
  items: PlanItem[];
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

function baseRoutes() {
  return {
    'POST /api/auth/refresh': {
      status: 200,
      body: { ok: true, accessToken: 'tok-073-refreshed', user: fixtureUser },
    },
    'GET /api/rooms': { status: 200, body: fixtureLobby },
    'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
    'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
    'POST /api/rooms/room-1/leave': {
      status: 200,
      body: { ok: true, message: 'Left room successfully.' },
    },
    'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
    'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
    'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
    'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
  };
}

describe('Spec 073: Private study plan in room People panel and shared focus return', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('tok-073', fixtureUser.id);
    localStorage.clear();
    sessionStorage.clear();
    stub = installFetchStub({
      ...baseRoutes(),
      'GET /api/users/study-plan': { status: 200, body: { ok: true, plan: makePlan() } },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    localStorage.clear();
    sessionStorage.clear();
  });

  async function enterRoom(
    user: ReturnType<typeof userEvent.setup>,
    snapshotOverrides: Partial<RoomSnapshot> = {},
    lurk = false,
  ) {
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user, { silent: lurk });
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({
        ...fixtureSnapshot,
        isLurker: lurk,
        ...snapshotOverrides,
      });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  it('exposes one visibly private My study plan entry in own People area, excludes other cards and viewer mode, never fetches until opened, and preserves collapse and unsaved shared goal edits', async () => {
    const user = userEvent.setup();
    const putCalls: RecordedFetchCall[] = [];
    let serverPlan = makePlan();

    stub.setRoute('GET', '/api/users/study-plan', () => ({
      status: 200,
      body: { ok: true, plan: structuredClone(serverPlan) },
    }));
    stub.setRoute('PUT', '/api/users/study-plan', (req) => {
      putCalls.push(req);
      const body = req.jsonBody as StudyPlan;
      serverPlan = {
        version: body.version + 1,
        items: structuredClone(body.items),
        currentId: body.currentId,
      };
      return { status: 200, body: { ok: true, plan: structuredClone(serverPlan) } };
    });

    const storageSetSpy = vi.spyOn(Storage.prototype, 'setItem');
    await enterRoom(user);

    const peopleAside = screen.getByText('Participants').closest('aside')!;
    const planButtons = within(peopleAside).getAllByRole('button', { name: /My study plan/i });
    expect(planButtons).toHaveLength(1);
    expect(within(peopleAside).getByText(/^Private$/i)).toBeInTheDocument();

    // Never fetch until opened
    expect(stub.calls.filter((c) => c.path === '/api/users/study-plan')).toHaveLength(0);

    // People collapse still works
    await user.click(screen.getByRole('button', { name: /Hide people/i }));
    expect(screen.getByRole('button', { name: /Show people/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show people/i }));

    // Open shared goals editor and leave an unsaved draft
    const middle = screen.getByRole('region', { name: 'Room video and insights' });
    await user.click(within(middle).getByRole('button', { name: 'Set goals' }));
    const goalInput = await screen.findByLabelText(/Goal 1/i);
    await user.type(goalInput, 'Unsaved shared room goal');

    // Open private study plan, add a private task, select current, save, and close
    await user.click(within(peopleAside).getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText(/No tasks in your study plan yet/i)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/New task/i), 'Private anatomy drill');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));
    const list = within(dialog).getByRole('list', { name: /Study plan tasks/i });
    await user.click(
      within(within(list).getAllByRole('listitem')[0]).getByRole('button', {
        name: /Set .* as current task/i,
      }),
    );
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    expect(await within(dialog).findByText(/Plan saved/i)).toBeInTheDocument();
    expect(putCalls).toHaveLength(1);

    await user.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument();
    });

    // Unsaved shared goal edit is preserved
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Unsaved shared room goal');

    // Private plan content never leaks to socket events or storage
    const emittedJson = JSON.stringify(fakeSocket.emitted);
    expect(emittedJson).not.toContain('Private anatomy drill');
    expect(fakeSocket.emitted.filter((e) => e.event.startsWith('goal:'))).toHaveLength(0);
    expect(storageSetSpy).not.toHaveBeenCalled();
    storageSetSpy.mockRestore();
  });

  it('hides My study plan in viewer mode and does not fetch', async () => {
    const user = userEvent.setup();
    await enterRoom(user, {}, true);

    expect(screen.queryByRole('button', { name: /My study plan/i })).not.toBeInTheDocument();
    expect(stub.calls.filter((c) => c.path === '/api/users/study-plan')).toHaveLength(0);
  });

  it('shares the same owner plan between room People and Dashboard and preserves loading, error retry, 409 conflict recovery, cancel, and account isolation', async () => {
    const user = userEvent.setup();
    let releaseGet!: () => void;
    const getGate = new Promise<void>((resolve) => {
      releaseGet = resolve;
    });
    let serverPlanA = makePlan({
      version: 1,
      items: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          text: 'Initial room task',
          done: false,
        },
      ],
    });
    const serverPlanB = makePlan({
      version: 3,
      items: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          text: 'Account B room plan',
          done: false,
        },
      ],
    });

    let getAttempts = 0;
    let conflictOnce = false;
    stub.setRoute('GET', '/api/users/study-plan', async (req) => {
      if (req.headers.authorization === 'Bearer tok-b') {
        return { status: 200, body: { ok: true, plan: structuredClone(serverPlanB) } };
      }
      getAttempts += 1;
      if (getAttempts === 1) {
        await getGate;
        return {
          status: 500,
          body: { ok: false, code: 'INTERNAL', message: 'Temporary error' },
        };
      }
      return { status: 200, body: { ok: true, plan: structuredClone(serverPlanA) } };
    });

    stub.setRoute('PUT', '/api/users/study-plan', (req) => {
      if (conflictOnce) {
        conflictOnce = false;
        serverPlanA = {
          version: serverPlanA.version + 1,
          items: [
            {
              id: '33333333-3333-4333-8333-333333333333',
              text: 'Remote conflict task',
              done: false,
            },
          ],
          currentId: null,
        };
        return {
          status: 409,
          body: { ok: false, code: 'INVALID_STATE', message: 'Plan changed elsewhere.' },
        };
      }
      const body = req.jsonBody as StudyPlan;
      serverPlanA = {
        version: body.version + 1,
        items: structuredClone(body.items),
        currentId: body.currentId,
      };
      return { status: 200, body: { ok: true, plan: structuredClone(serverPlanA) } };
    });

    const sidebarProps = {
      roomId: 'room-1',
      currentUser: fixtureUser,
      participants: [],
      visibleCount: 1,
      isLurking: false,
      isHost: true,
      myRole: 'host' as const,
      myStatus: 'reading' as const,
      onSetStatus: vi.fn(),
      isMicOn: false,
      isCameraOn: false,
      activeTab: 'people' as const,
      goalsByUserId: {},
      seenNames: {},
      stripDismissed: false,
      isGoalFormOpen: false,
      goalFormFocusKey: 0,
      onOpenGoalForm: vi.fn(),
      onCloseGoalForm: vi.fn(),
      onSetGoals: vi.fn().mockResolvedValue({ ok: true }),
      onToggleGoal: vi.fn().mockResolvedValue(undefined),
    };

    const { rerender, unmount } = render(<ParticipantsSidebar {...sidebarProps} />);

    // Loading -> error -> retry
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(within(dialog).getByRole('status')).toHaveTextContent(/Loading/i);

    await act(async () => {
      releaseGet();
    });
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Try again/i }));
    expect(await within(dialog).findByText('Initial room task')).toBeInTheDocument();

    // Complete task and save
    const list = within(dialog).getByRole('list', { name: /Study plan tasks/i });
    await user.click(within(within(list).getAllByRole('listitem')[0]).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    expect(await within(dialog).findByText(/Plan saved/i)).toBeInTheDocument();

    // 409 conflict retains draft until deliberate reload
    await user.type(within(dialog).getByLabelText(/New task/i), 'Unsaved conflict draft');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));
    conflictOnce = true;
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/discard/i);
    expect(within(dialog).getByText('Unsaved conflict draft')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Reload latest plan/i }));
    expect(await within(dialog).findByText('Remote conflict task')).toBeInTheDocument();
    expect(within(dialog).queryByText('Unsaved conflict draft')).not.toBeInTheDocument();

    // Account isolation on user switch
    const userB: AuthUser = fixtureOtherUser;
    setAccessToken('tok-b', userB.id);
    rerender(<ParticipantsSidebar {...sidebarProps} currentUser={userB} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialogB = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialogB).findByText('Account B room plan')).toBeInTheDocument();
    expect(within(dialogB).queryByText('Remote conflict task')).not.toBeInTheDocument();
    unmount();

    // Switch back to Account A and verify Dashboard sees the exact same owner plan
    setAccessToken('tok-073', fixtureUser.id);
    render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dashDialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dashDialog).findByText('Remote conflict task')).toBeInTheDocument();
  });

  it('places focus inside on keyboard open and returns focus on Escape and Cancel on Dashboard and People, including after rerender, while preserving busy guards and never focusing hidden or detached openers', async () => {
    const user = userEvent.setup();
    let releasePut!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });

    stub.setRoute('GET', '/api/users/study-plan', {
      status: 200,
      body: {
        ok: true,
        plan: makePlan({
          version: 1,
          items: [
            {
              id: '44444444-4444-4444-8444-444444444444',
              text: 'Focus check task',
              done: false,
            },
          ],
        }),
      },
    });
    stub.setRoute('PUT', '/api/users/study-plan', async (req) => {
      await putGate;
      const body = req.jsonBody as StudyPlan;
      return {
        status: 200,
        body: { ok: true, plan: { ...body, version: body.version + 1 } },
      };
    });

    // 1. Dashboard: keyboard open -> rerender -> Escape returns focus; reopen -> rerender -> Cancel returns focus
    const dashView = render(<Dashboard currentUser={fixtureUser} />);
    const dashBtn = screen.getByRole('button', { name: /My study plan/i });
    dashBtn.focus();
    expect(dashBtn).toHaveFocus();

    await user.keyboard('{Enter}');
    const dashDialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dashDialog).findByText('Focus check task')).toBeInTheDocument();
    expect(dashDialog.contains(document.activeElement)).toBe(true);

    dashView.rerender(<Dashboard currentUser={{ ...fixtureUser }} />);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /My study plan/i })).toHaveFocus();

    await user.keyboard('{Enter}');
    const dashDialog2 = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(dashDialog2.contains(document.activeElement)).toBe(true);
    dashView.rerender(<Dashboard currentUser={{ ...fixtureUser }} />);
    await user.click(within(dashDialog2).getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /My study plan/i })).toHaveFocus();
    dashView.unmount();

    // 2. People panel: keyboard open -> rerender -> Escape & Cancel return focus + busy guard + hidden/detached guard
    const baseProps = {
      roomId: 'room-1',
      currentUser: fixtureUser,
      participants: [],
      visibleCount: 1,
      isLurking: false,
      isHost: true,
      myRole: 'host' as const,
      myStatus: 'reading' as const,
      onSetStatus: vi.fn(),
      isMicOn: false,
      isCameraOn: false,
      activeTab: 'people' as const,
      goalsByUserId: {},
      seenNames: {},
      stripDismissed: false,
      isGoalFormOpen: false,
      goalFormFocusKey: 0,
      onOpenGoalForm: vi.fn(),
      onCloseGoalForm: vi.fn(),
      onSetGoals: vi.fn().mockResolvedValue({ ok: true }),
      onToggleGoal: vi.fn().mockResolvedValue(undefined),
      panelId: 'room-people-panel',
      isFolded: false,
    };

    const peopleView = render(<ParticipantsSidebar {...baseProps} />);
    const peopleBtn = screen.getByRole('button', { name: /My study plan/i });
    peopleBtn.focus();
    await user.keyboard('{Enter}');
    const peopleDialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(peopleDialog.contains(document.activeElement)).toBe(true);

    peopleView.rerender(<ParticipantsSidebar {...baseProps} visibleCount={2} />);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /My study plan/i })).toHaveFocus();

    // Busy guard: Escape while saving must not close sheet or steal focus to opener
    const openerBeforeBusy = screen.getByRole('button', { name: /My study plan/i });
    await user.keyboard('{Enter}');
    const busyDialog = await screen.findByRole('dialog', { name: /My study plan/i });
    await user.type(await within(busyDialog).findByLabelText(/New task/i), 'Saving task');
    await user.click(within(busyDialog).getByRole('button', { name: /Add task/i }));
    await user.click(within(busyDialog).getByRole('button', { name: /Save plan/i }));

    await waitFor(() => {
      expect(within(busyDialog).getByRole('button', { name: /^Cancel$/i })).toBeDisabled();
    });
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: /My study plan/i })).toBeInTheDocument();
    expect(openerBeforeBusy).not.toHaveFocus();

    await act(async () => {
      releasePut();
    });
    expect(await within(busyDialog).findByText(/Plan saved/i)).toBeInTheDocument();

    // Cancel returns focus once save completes
    await user.click(within(busyDialog).getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /My study plan/i })).toHaveFocus();

    // Hidden opener guard: fold People panel (sets inert on aside) while sheet is open
    const openerBeforeFold = screen.getByRole('button', { name: /My study plan/i });
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: /My study plan/i })).toBeInTheDocument();
    peopleView.rerender(
      <ParticipantsSidebar {...baseProps} activeTab="video" isFolded={true} />,
    );
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument();
    });
    expect(document.activeElement).not.toBe(openerBeforeFold);
  });
});
