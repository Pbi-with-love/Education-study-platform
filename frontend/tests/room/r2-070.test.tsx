import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { RoomSnapshot } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  installAppStub,
  renderAt,
  ROOM_PATH,
  runningTimer,
  sendTimer,
} from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import {
  fixtureHistoryRoom,
  fixturePreview,
  fixtureUser,
} from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const PEOPLE_PANEL_ID = 'room-people-panel';

const hidePeopleBtn = () => screen.getByRole('button', { name: /^Hide people$/i });
const queryHidePeopleBtn = () => screen.queryByRole('button', { name: /^Hide people$/i });
const showPeopleBtn = () => screen.getByRole('button', { name: /^Show people$/i });
const queryShowPeopleBtn = () => screen.queryByRole('button', { name: /^Show people$/i });
const rightRail = () => screen.queryByRole('group', { name: 'Chat and questions' });
const mobileTab = (name: string, pressed?: boolean) =>
  pressed === undefined
    ? screen.getByRole('button', { name })
    : screen.getByRole('button', { name, pressed });

describe('spec 070: Desktop collapsible people sidebar', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    stub = installAppStub();
    media = mockMedia();
    user = userEvent.setup();
  });

  afterEach(() => {
    toast.dismiss();
    media.restore();
    setAccessToken(null);
    stub.restore();
  });

  async function enter(snapshot: Partial<RoomSnapshot> = {}) {
    const view = renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, snapshot);
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    return view;
  }

  it('defaults expanded with accessible controls, reclaims grid width on collapse, and manages focus', async () => {
    await enter();

    const peopleAside = document.getElementById(PEOPLE_PANEL_ID);
    expect(peopleAside).toBeInTheDocument();
    expect(peopleAside).not.toHaveAttribute('inert');
    expect(queryShowPeopleBtn()).not.toBeInTheDocument();

    const collapse = hidePeopleBtn();
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse).toHaveAttribute('aria-controls', PEOPLE_PANEL_ID);

    const grid = peopleAside!.parentElement!;
    expect(grid.className).toContain('lg:grid-cols-[216px_minmax(0,1fr)_320px]');
    expect(grid.className).toContain('xl:grid-cols-[240px_minmax(0,1fr)_344px]');

    // Collapse with keyboard
    collapse.focus();
    await user.keyboard('{Enter}');

    const restore = showPeopleBtn();
    expect(restore).toHaveAttribute('aria-expanded', 'false');
    expect(restore).toHaveAttribute('aria-controls', PEOPLE_PANEL_ID);
    expect(restore).toHaveFocus();

    // Panel stays mounted but is hidden at desktop and inert so hidden controls cannot take focus
    expect(document.getElementById(PEOPLE_PANEL_ID)).toBeInTheDocument();
    expect(peopleAside).toHaveAttribute('inert');
    expect(peopleAside!.className).toContain('lg:hidden');
    expect(grid.className).toContain('lg:grid-cols-[72px_minmax(0,1fr)_320px]');
    expect(grid.className).toContain('xl:grid-cols-[88px_minmax(0,1fr)_344px]');

    // Restore with keyboard
    await user.keyboard(' ');

    expect(queryShowPeopleBtn()).not.toBeInTheDocument();
    expect(peopleAside).not.toHaveAttribute('inert');
    expect(peopleAside!.className).toContain('lg:flex');
    expect(hidePeopleBtn()).toHaveFocus();
    expect(grid.className).toContain('lg:grid-cols-[216px_minmax(0,1fr)_320px]');
  });

  it('preserves unsaved goals and presence editor text while collapsed with no unrequested media or timer events', async () => {
    await enter();

    // Start unsaved goal draft
    await user.click(screen.getByRole('button', { name: /^Set goals$/i }));
    const goalInput = screen.getByLabelText(/^Goal 1$/i);
    await user.type(goalInput, 'Finish chapter 5 exercises');

    // Start unsaved presence activity draft
    await user.click(screen.getByRole('button', { name: /^Add activity$/i }));
    const activityInput = screen.getByLabelText(/^Custom activity$/i);
    await user.type(activityInput, 'Reviewing Bellman-Ford');

    pool.room.emitted.length = 0;

    // Collapse people sidebar
    await user.click(hidePeopleBtn());

    expect(showPeopleBtn()).toBeInTheDocument();
    expect(document.getElementById(PEOPLE_PANEL_ID)).toHaveAttribute('inert');
    expect(pool.room.emitted).toHaveLength(0);

    // Restore people sidebar
    await user.click(showPeopleBtn());

    expect(screen.getByLabelText(/^Goal 1$/i)).toHaveValue('Finish chapter 5 exercises');
    expect(screen.getByLabelText(/^Custom activity$/i)).toHaveValue('Reviewing Bellman-Ford');
    expect(pool.room.emitted).toHaveLength(0);
  });

  it('reveals the people sidebar and focuses Goal 1 when Set goals is activated while collapsed', async () => {
    await enter();

    await user.click(hidePeopleBtn());
    expect(showPeopleBtn()).toBeInTheDocument();
    expect(document.getElementById(PEOPLE_PANEL_ID)).toHaveAttribute('inert');

    await user.click(screen.getByRole('button', { name: /^Set goals$/i }));

    expect(queryShowPeopleBtn()).not.toBeInTheDocument();
    expect(document.getElementById(PEOPLE_PANEL_ID)).not.toHaveAttribute('inert');
    const goalInput = screen.getByLabelText(/^Goal 1$/i);
    expect(goalInput).toBeVisible();
    expect(goalInput).toHaveFocus();
  });

  it('works independently with the right rail folded or expanded', async () => {
    await enter();
    const grid = document.getElementById(PEOPLE_PANEL_ID)!.parentElement!;

    // Fold right rail via focus timer
    await sendTimer(pool.room, runningTimer('focus'));
    expect(rightRail()).toBeInTheDocument();
    expect(grid.className).toContain('lg:grid-cols-[216px_minmax(0,1fr)_72px]');

    // Fold people sidebar too
    await user.click(hidePeopleBtn());
    expect(showPeopleBtn()).toBeInTheDocument();
    expect(rightRail()).toBeInTheDocument();
    expect(grid.className).toContain('lg:grid-cols-[72px_minmax(0,1fr)_72px]');
    expect(grid.className).toContain('xl:grid-cols-[88px_minmax(0,1fr)_88px]');

    // Expand right rail while people stays folded
    await user.click(within(rightRail()!).getByRole('button', { name: 'Chat' }));
    expect(rightRail()).not.toBeInTheDocument();
    expect(showPeopleBtn()).toBeInTheDocument();
    expect(grid.className).toContain('lg:grid-cols-[72px_minmax(0,1fr)_320px]');

    // Expand people sidebar
    await user.click(showPeopleBtn());
    expect(queryShowPeopleBtn()).not.toBeInTheDocument();
    expect(grid.className).toContain('lg:grid-cols-[216px_minmax(0,1fr)_320px]');
  });

  it('resets collapsed state on room change', async () => {
    stub.setRoute('GET', `/api/rooms/${fixtureHistoryRoom.slug}/preview`, {
      status: 200,
      body: fixturePreview({
        roomId: fixtureHistoryRoom.id,
        preview: {
          slug: fixtureHistoryRoom.slug,
          title: fixtureHistoryRoom.title,
          hostName: fixtureHistoryRoom.hostName,
        },
      }),
    });
    stub.setRoute('POST', `/api/rooms/${fixtureHistoryRoom.id}/join`, {
      status: 200,
      body: {
        ok: true,
        room: fixtureHistoryRoom,
        sessionId: 'session-2',
        unlockedAchievement: null,
        messages: [],
      },
    });
    stub.setRoute('POST', `/api/rooms/${fixtureHistoryRoom.id}/leave`, {
      status: 200,
      body: { ok: true, message: 'Left.' },
    });

    await enter();
    await user.click(hidePeopleBtn());
    expect(showPeopleBtn()).toBeInTheDocument();

    // Leave room 1 and enter room 2
    await user.click(screen.getByRole('button', { name: /^Leave room$/i }));
    await user.click(await screen.findByRole('button', { name: /Back to rooms/i }));
    const continueHeading = await screen.findByRole('heading', { name: fixtureHistoryRoom.title });
    await user.click(
      within(continueHeading.closest('section')!).getByRole('button', { name: /^Rejoin$/i }),
    );
    const joinBtn = screen.queryByRole('button', { name: /^Join room$/i });
    if (joinBtn) {
      await user.click(joinBtn);
    }

    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerJoin({
        roomId: fixtureHistoryRoom.id,
        sessionId: 'session-2',
        isLurker: false,
        phase: 'DISCUSSION',
        timer: null,
        groupId: null,
        controllerUserId: fixtureUser.id,
        viewerCount: 0,
        goals: [],
        questions: [],
        myQuestions: { askedIds: [], votedIds: [] },
        serverTime: Date.now(),
        participants: [],
        messages: [],
      });
    });

    expect(await screen.findByText(fixtureHistoryRoom.title)).toBeInTheDocument();
    expect(queryShowPeopleBtn()).not.toBeInTheDocument();
    expect(queryHidePeopleBtn()).toBeInTheDocument();
    expect(document.getElementById(PEOPLE_PANEL_ID)).not.toHaveAttribute('inert');
  });

  it('preserves mobile People navigation and keeps call and moderation controls reachable', async () => {
    await enter();

    await user.click(hidePeopleBtn());
    expect(showPeopleBtn()).toBeInTheDocument();

    // Call controls & host Manage remain reachable while collapsed
    expect(screen.getByRole('button', { name: /^Join video$/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cam off$/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^More$/i }));
    expect(await screen.findByRole('menuitem', { name: /^Manage room$/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: /^Leave room$/i })).toBeEnabled();

    // Mobile People tab restores sidebar visibility and removes inert
    await user.click(mobileTab('People', false));
    expect(mobileTab('People', true)).toBeInTheDocument();
    expect(document.getElementById(PEOPLE_PANEL_ID)).not.toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: /^Actions for Maya Chen$/i })).toBeEnabled();

    // Switching back to Video works cleanly
    await user.click(mobileTab('Video', false));
    expect(mobileTab('Video', true)).toBeInTheDocument();
  });
});
