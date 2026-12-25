import React, { useState } from 'react';
import { focusManager } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { ChatInput } from '../../src/features/chat/ChatInput';
import type { MentionCandidate } from '../../src/features/chat/mentions';
import { mockMedia } from '../helpers/media';
import { maya, me } from '../helpers/groups';
import {
  GROUP_ID,
  held,
  installGroupsApp,
  ok,
  renderPath,
  type GroupsApp,
} from '../helpers/groups-app';
import { installGroupChatRoutes, makeGroupMessage } from '../helpers/group-chat';

const at = `/api/groups/${GROUP_ID}`;

function MentionHarness({ people }: { people: MentionCandidate[] }) {
  const [value, setValue] = useState('');
  return (
    <div>
      <ChatInput
        id="r1-mention-input"
        label="Chat message"
        value={value}
        onChange={setValue}
        mentionCandidates={people}
      />
      <button type="button">Outside button</button>
    </div>
  );
}

describe('Spec 039 review round 1 — Group A (Must)', () => {
  let app: GroupsApp | undefined;
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    media = mockMedia();
    app = undefined;
  });

  afterEach(() => {
    media.restore();
    app?.api.restore();
  });

  it('A1: live group:message during first load cancels stale fetch and refetches so it is not dropped', async () => {
    app = installGroupsApp();
    const msgLive = makeGroupMessage({ id: 'm-live-first', body: 'Arrived during first load' });
    const firstLoad = held(ok({ messages: [], hasMore: false }));
    let getCalls = 0;
    app.api.setRoute('GET', `${at}/messages`, () => {
      getCalls += 1;
      if (getCalls === 1) return firstLoad.promise;
      return ok({ messages: [msgLive], hasMore: false });
    });

    await renderPath(`/groups/${GROUP_ID}`);
    await waitFor(() => expect(getCalls).toBe(1));

    // Live message arrives while initial GET is still in flight
    act(() => {
      pool.live.trigger('group:message', {
        groupId: GROUP_ID,
        clientMessageId: 'c-first',
        message: msgLive,
      });
    });

    // Even after the stale first response resolves, the fresh fetch wins and message is visible
    await firstLoad.release();
    expect(await screen.findByText('Arrived during first load')).toBeInTheDocument();
  });

  it('A1: live delete and new message during a refetch are not overwritten by stale response', async () => {
    app = installGroupsApp();
    const m1 = makeGroupMessage({ id: 'm-1', body: 'Will be deleted mid-refetch' });
    const m2 = makeGroupMessage({ id: 'm-2', body: 'Stays' });
    const m3 = makeGroupMessage({ id: 'm-3', body: 'Added mid-refetch' });

    const staleRefetch = held(ok({ messages: [m1, m2], hasMore: false }));
    let getCalls = 0;
    app.api.setRoute('GET', `${at}/messages`, () => {
      getCalls += 1;
      if (getCalls === 1) return ok({ messages: [m1, m2], hasMore: false });
      if (getCalls === 2) return staleRefetch.promise;
      return ok({ messages: [m2, m3], hasMore: false });
    });

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Will be deleted mid-refetch')).toBeInTheDocument();

    // Trigger a refetch via TanStack Query focusManager
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(getCalls).toBe(2));

    // While refetch #2 is in flight, m1 is deleted and m3 arrives live
    act(() => {
      pool.live.trigger('group:message:deleted', { groupId: GROUP_ID, messageId: 'm-1' });
      pool.live.trigger('group:message', {
        groupId: GROUP_ID,
        clientMessageId: 'c-mid',
        message: m3,
      });
    });

    // Stale refetch #2 finishes — must NOT bring m1 back or wipe m3
    await staleRefetch.release();
    await act(async () => {});
    await waitFor(() => expect(getCalls).toBeGreaterThanOrEqual(3));
    expect(await screen.findByText('Added mid-refetch')).toBeInTheDocument();
    expect(screen.queryByText('Will be deleted mid-refetch')).not.toBeInTheDocument();
  });

  it('A2: MentionList scrolls active option into view with >5 people, supports ArrowUp/ARIA, closes on blur, and "@ " lists nobody', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.fn();
    const origScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;

    try {
      const eightPeople: MentionCandidate[] = Array.from({ length: 8 }, (_, i) => ({
        userId: `u-${i + 1}`,
        username: `user${i + 1}`,
        displayName: `Person ${i + 1}`,
        avatarUrl: null,
      }));

      render(<MentionHarness people={eightPeople} />);
      const input = screen.getByRole('combobox', { name: 'Chat message' });

      // "@ " followed by a space lists nobody
      await user.type(input, '@ ');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

      await user.clear(input);
      await user.type(input, '@');
      const options = screen.getAllByRole('option');
      expect(options).toHaveLength(8);
      expect(options[0]).toHaveAttribute('aria-selected', 'true');
      expect(input).toHaveAttribute('aria-activedescendant', options[0].id);

      scrollSpy.mockClear();
      await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
      expect(options[5]).toHaveAttribute('aria-selected', 'true');
      expect(input).toHaveAttribute('aria-activedescendant', options[5].id);
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' });

      // ArrowUp moves back up
      await user.keyboard('{ArrowUp}');
      expect(options[4]).toHaveAttribute('aria-selected', 'true');
      expect(input).toHaveAttribute('aria-activedescendant', options[4].id);

      // Losing focus closes the list
      await user.click(screen.getByRole('button', { name: 'Outside button' }));
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(input).toHaveAttribute('aria-expanded', 'false');
    } finally {
      Element.prototype.scrollIntoView = origScroll;
    }
  });

  it('A3: deleting a message returns focus to the message list container', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, {
      messages: [
        makeGroupMessage({
          id: 'm-del-focus',
          body: 'Delete me and check focus',
          senderUserId: me.userId,
          senderName: me.displayName,
        }),
        makeGroupMessage({
          id: 'm-stay',
          body: 'Other message',
          senderUserId: maya.userId,
          senderName: maya.displayName,
        }),
      ],
    });

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Delete me and check focus')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Actions for message from Alex Rivera' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(screen.queryByText('Delete me and check focus')).not.toBeInTheDocument(),
    );
    const messageList = screen.getByRole('region', { name: 'Group chat' }).querySelector('[tabindex="-1"]');
    expect(messageList).not.toBeNull();
    await waitFor(() => expect(messageList).toHaveFocus());
  });
});
