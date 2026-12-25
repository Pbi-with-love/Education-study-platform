import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { Room } from '@nexus/contracts';
import { PREVIEW_MARKER, enterThroughPreview } from '../helpers/entry';
import { answerJoin, ROOM_PATH } from '../helpers/app';
import { fixturePublicRoom } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';
import {
  GROUP_ID,
  calls,
  expectPath,
  held,
  installGroupsApp,
  ok,
  refuse,
  renderPath,
  type GroupsApp,
} from '../helpers/groups-app';

const at = `/api/groups/${GROUP_ID}`;
const room: Room = { ...fixturePublicRoom, state: 'focusing', participantCount: 3 };

let app: GroupsApp;
let media: ReturnType<typeof mockMedia>;
beforeEach(() => {
  pool.reset();
  window.localStorage.clear();
  media = mockMedia();
});
afterEach(() => {
  vi.useRealTimers();
  media.restore();
  app.api.restore();
});

const open = () => renderPath(`/groups/${GROUP_ID}`);
const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('the page', () => {
  it('says it is loading', async () => {
    app = installGroupsApp();
    const wait = held(ok({ group: app.server.group }));
    app.api.setRoute('GET', at, () => wait.promise);
    await open();
    expect(await screen.findByText('Loading the group.')).toHaveAttribute('role', 'status');
    expect(screen.queryByText(/members$/)).not.toBeInTheDocument();
    await wait.release();
    expect(await screen.findByRole('heading', { level: 2, name: 'DSA Club' })).toBeInTheDocument();
  });

  it('has header, study room, last session and members, in this order', async () => {
    app = installGroupsApp({ streak: { weeks: 1, thisWeek: true, timeZone: 'Asia/Ho_Chi_Minh' } });
    await open();
    expect(await screen.findByText('1 week in a row')).toBeInTheDocument();
    expect(headings()).toEqual(['Study room', 'Last session', 'Members']);
    expect(screen.getByText('3 of 12 members')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the study room' })).toBeEnabled();
    expect(screen.getByText('No session yet. The last one shows up here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Invite' })).toBeInTheDocument();
  });

  it('can be loaded again after a failure', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    app.api.setRoute('GET', at, refuse(500, 'INTERNAL'), () => ok({ group: app.server.group }));
    await open();
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'DSA Club' })).toBeInTheDocument();
  });

  it.each([
    ['room', 'Could not load this.', 'No session yet. The last one shows up here.'],
    ['last-session', 'Could not load this.', 'No streak yet.'],
    ['streak', 'Could not load the streak.', 'No session yet. The last one shows up here.'],
  ])('lets %s fail alone', async (part, failure, other) => {
    app = installGroupsApp();
    app.api.setRoute('GET', `${at}/${part}`, refuse(500, 'INTERNAL'));
    await open();
    expect(await screen.findByText(failure)).toBeInTheDocument();
    expect(await screen.findByText(other)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    expect(screen.getByText('Sam Lee')).toBeInTheDocument();
  });

  it('loads a failed part again', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    app.api.setRoute('GET', `${at}/streak`, refuse(500, 'INTERNAL'), () => ok({ streak: app.server.streak }));
    await open();
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No streak yet.')).toBeInTheDocument();
  });
});

describe('the study room', () => {
  it('asks again every 5 seconds and hides the number when that fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    app = installGroupsApp({ room });
    await open();
    expect(await screen.findByText('3 people online')).toBeInTheDocument();
    app.server.room = { ...room, participantCount: 1, state: 'break' };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(await screen.findByText('1 person online')).toBeInTheDocument();
    expect(screen.getByText('On a break')).toBeInTheDocument();
    app.api.setRoute('GET', `${at}/room`, refuse(500, 'INTERNAL'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(screen.queryByText(/online/)).not.toBeInTheDocument();
  });

  it('opens once, goes to the preview and joins nothing', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    const wait = held(ok({ room }, 201));
    app.api.setRoute('POST', `${at}/room`, () => wait.promise);
    await open();
    const button = await screen.findByRole('button', { name: 'Open the study room' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.dblClick(button);
    expect(screen.getByRole('button', { name: 'Opening...' })).toBeDisabled();
    await wait.release();
    expect(await screen.findByText(PREVIEW_MARKER)).toBeInTheDocument();
    expectPath(ROOM_PATH);
    expect(calls(app, 'POST', `${at}/room`)).toHaveLength(1);
    expect(app.api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/join'))).toHaveLength(0);
  });

  it('says why it could not be opened and stays', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    app.api.setRoute('POST', `${at}/room`, refuse(409, 'ROOM_FULL'));
    await open();
    const button = await screen.findByRole('button', { name: 'Open the study room' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('This room is full right now.');
    expect(button).toBeEnabled();
    expectPath(`/groups/${GROUP_ID}`);
  });

  it('is not offered while I am in another room', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    await renderPath(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await screen.findByText('Live Chat');
    await user.click(screen.getAllByRole('button', { name: 'Groups' })[0]);
    await user.click(await screen.findByRole('link', { name: /DSA Club/ }));
    const button = await screen.findByRole('button', { name: 'Open the study room' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('You are in another room right now. Leave it first.');
    await user.click(button);
    expect(calls(app, 'POST', `${at}/room`)).toHaveLength(0);
  });

  it('goes straight back into the group room I am already in', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ room: { ...room, id: 'room-1' } });
    app.api.setRoute('POST', `${at}/room`, ok({ room }));
    await renderPath(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await screen.findByText('Live Chat');
    await user.click(screen.getAllByRole('button', { name: 'Groups' })[0]);
    await user.click(await screen.findByRole('link', { name: /DSA Club/ }));
    await user.click(await screen.findByRole('button', { name: 'Go to the study room' }));
    await waitFor(() => expectPath(ROOM_PATH));
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(screen.queryByText(PREVIEW_MARKER)).not.toBeInTheDocument();
  });
});
