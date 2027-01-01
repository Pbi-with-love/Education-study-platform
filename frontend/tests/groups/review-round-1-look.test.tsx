import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { GroupLastSessionResponse } from '@nexus/contracts';
import { mockMedia } from '../helpers/media';
import { makeGroup, maya, me, sam } from '../helpers/groups';
import {
  GROUP_ID,
  calls,
  installGroupsApp,
  ok,
  refuse,
  renderPath,
  type GroupsApp,
} from '../helpers/groups-app';
import { installGroupChatRoutes, makeGroupMessage, makeGroupReport } from '../helpers/group-chat';

const at = `/api/groups/${GROUP_ID}`;

const sampleSession: NonNullable<GroupLastSessionResponse['lastSession']> = {
  sessionId: 's-b1',
  startedAt: '2026-12-24T09:00:00.000Z',
  endedAt: '2026-12-24T09:52:00.000Z',
  goalsDone: 2,
  goalsTotal: 3,
  questions: { total: 1, answered: 1 },
  participants: [
    { ...me, focusMinutes: 25 },
    { ...maya, focusMinutes: 25 },
  ],
  guestCount: 1,
};

function mockViewportWidth(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => {
      const minMatch = query.match(/min-width:\s*(\d+)px/);
      const maxMatch = query.match(/max-width:\s*(\d+)px/);
      let matches = false;
      if (minMatch) matches = width >= Number(minMatch[1]);
      else if (maxMatch) matches = width <= Number(maxMatch[1]);
      return {
        matches,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    }),
  });
}

describe('Spec 039 review round 1 — Group B (Look and edge cases)', () => {
  let app: GroupsApp | undefined;
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    media = mockMedia();
    mockViewportWidth(1440);
    app = undefined;
  });

  afterEach(() => {
    media.restore();
    app?.api.restore();
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  });

  it('B4: PinnedSession starts folded at 1440px too', async () => {
    app = installGroupsApp({ lastSession: sampleSession });
    installGroupChatRoutes(app, { messages: [makeGroupMessage()] });
    await renderPath(`/groups/${GROUP_ID}`);

    const pinBtn = await screen.findByRole('button', {
      name: /Last session: 24 Dec, 52 min, 3 people/,
    });
    expect(pinBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('2 of 3 done')).not.toBeInTheDocument();
  });

  it('B5: switching between Chat and About keeps the unsent draft', async () => {
    const user = userEvent.setup();
    mockViewportWidth(375);
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [makeGroupMessage()] });
    await renderPath(`/groups/${GROUP_ID}`);

    const input = await screen.findByRole('combobox', { name: 'Group chat message' });
    await user.type(input, 'Keep my draft');
    expect(input).toHaveValue('Keep my draft');

    await user.click(screen.getByRole('tab', { name: 'About' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Study room' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Chat' }));
    expect(await screen.findByRole('combobox', { name: 'Group chat message' })).toHaveValue(
      'Keep my draft',
    );
  });

  it('B6: NOT_MODERATOR on delete or remove from Reports reloads the group', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ group: makeGroup('moderator') });
    installGroupChatRoutes(app, {
      messages: [makeGroupMessage({ id: 'm-rep-1' })],
      reports: [
        makeGroupReport({ id: 'r-1', targetType: 'message', targetId: 'm-rep-1', reportedUser: sam }),
      ],
    });
    app.api.setRoute('DELETE', `${at}/messages/m-rep-1`, refuse(403, 'NOT_MODERATOR'));
    app.api.setRoute('DELETE', `${at}/members/${sam.userId}`, refuse(403, 'NOT_MODERATOR'));

    await renderPath(`/groups/${GROUP_ID}`);
    const initialGroupGets = calls(app, 'GET', at).length;

    await user.click(await screen.findByRole('button', { name: 'Reports' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reports' });

    // Try Delete -> NOT_MODERATOR reloads the group
    await user.click(await within(dialog).findByRole('button', { name: 'Delete' }));
    const delConfirm = await screen.findByRole('dialog', {
      name: 'Delete this message for everyone?',
    });
    await user.click(within(delConfirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls(app!, 'GET', at).length).toBeGreaterThan(initialGroupGets));

    const afterDeleteGets = calls(app, 'GET', at).length;
    await user.click(within(delConfirm).getByRole('button', { name: 'Cancel' }));

    // Try Remove from group -> NOT_MODERATOR reloads the group too
    await user.click(within(dialog).getByRole('button', { name: 'Remove from group' }));
    const remConfirm = await screen.findByRole('dialog', { name: /Remove Sam Lee/ });
    await user.click(within(remConfirm).getByRole('button', { name: 'Remove from group' }));
    await waitFor(() => expect(calls(app!, 'GET', at).length).toBeGreaterThan(afterDeleteGets));
  });

  it('B6: rate-limited report does not say "You are writing very fast."', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [makeGroupMessage()] });
    app.api.setRoute('POST', '/api/reports', refuse(429, 'RATE_LIMITED'));

    await renderPath(`/groups/${GROUP_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Actions for message from Maya Chen' }));
    await user.click(screen.getByRole('menuitem', { name: 'Report' }));
    await user.click(screen.getByLabelText('Spam'));
    await user.click(screen.getByRole('button', { name: 'Send report' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toContain('You are writing very fast');
    expect(alert).toHaveTextContent('Too many tries. Wait a moment and try again.');
  });

  it('B6: live deletions emptying the oldest loaded page keep "Load older messages" when hasMore is true', async () => {
    app = installGroupsApp();
    const onlyLoaded = makeGroupMessage({ id: 'm-only-1', body: 'Only loaded message' });
    const olderMsg = makeGroupMessage({ id: 'm-older-1', body: 'Older message' });
    const handleGet = ({ url }: { url: string }) => {
      const before = new URL(url, 'http://localhost:4000').searchParams.get('before');
      if (!before) return ok({ messages: [onlyLoaded], hasMore: true });
      return ok({ messages: [olderMsg], hasMore: false });
    };
    app.api.setRoute('GET', `${at}/messages`, handleGet);
    app.api.setRoute('GET', `${at}/messages?*`, handleGet);

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Only loaded message')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load older messages' })).toBeInTheDocument();

    // Delete the only loaded message live -> page 0 is now empty, but hasMore is still true
    act(() => {
      pool.live.trigger('group:message:deleted', { groupId: GROUP_ID, messageId: 'm-only-1' });
    });

    await waitFor(() =>
      expect(screen.queryByText('Only loaded message')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Load older messages' })).toBeInTheDocument();
  });
});
