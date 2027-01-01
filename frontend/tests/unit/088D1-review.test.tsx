import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureUser } from '../helpers/fixtures';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { LiveProvider } from '../../src/features/live';
import { useHallData } from '../../src/features/hall-integration/state';
import { HallOverlay } from '../../src/features/hall-overlay';

describe('088D1 review faults', () => {
  it('says friends cannot be loaded when they are opened while the socket is down', () => {
    pool.reset();
    installFetchStub({});
    let latest!: ReturnType<typeof useHallData>;
    function Harness({ friendsWanted }: { friendsWanted: boolean }) {
      latest = useHallData({
        active: true,
        userId: fixtureUser.id,
        openRoomId: null,
        friendsWanted,
        results: [],
        firstPage: [],
      });
      return null;
    }
    const tree = (wanted: boolean) => (
      <LiveProvider currentUser={fixtureUser} held={false}>
        <Harness friendsWanted={wanted} />
      </LiveProvider>
    );
    const view = render(tree(false));
    act(() => {
      pool.all[0].connected = false;
      pool.all[0].trigger('disconnect', 'transport close');
    });
    view.rerender(tree(true));
    expect(latest.friends.status).toBe('error');
  });

  it('opens the study plan with one tap from the Nexus menu', async () => {
    const openPlan = vi.fn();
    render(
      <HallOverlay
        {...({
          tables: [],
          friends: [],
          preview: { status: 'idle', roomId: null, data: null },
          activePanel: 'nav',
          onActivePanelChange: vi.fn(),
          view: 'hall',
          onViewChange: vi.fn(),
          selfLabel: 'An',
          studyPlanSlot: (
            <button type="button" onClick={openPlan}>
              My study plan
            </button>
          ),
        } as unknown as React.ComponentProps<typeof HallOverlay>)}
      />,
    );
    const menu = screen.getByRole('dialog');
    const inMenu = screen.getAllByRole('button', { name: 'My study plan' }).filter((b) => menu.contains(b));
    expect(inMenu).toHaveLength(1);
    await userEvent.setup().click(inMenu[0]);
    expect(openPlan).toHaveBeenCalledTimes(1);
  });
});
