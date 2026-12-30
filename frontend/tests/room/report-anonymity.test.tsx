import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import { emit, enterRoom, installAppStub, makeQuestion } from '../helpers/app';
import {
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
  fixtureUser,
} from '../helpers/fixtures';

function normalizeRadixIds(html: string): string {
  return html.replace(/radix-_r_[a-z0-9]+_/g, 'radix-id');
}

describe('Spec 029: anonymous question reports and deletions reveal nothing', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    disconnectSocket();
    stub = installAppStub();
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    disconnectSocket();
    window.history.pushState(null, '', '/');
  });

  it('report dialog for an anonymous question contains no asker info and is identical for two different askers', async () => {
    const anonQ = makeQuestion('q-anon-1', {
      body: 'How does Dijkstra handle negative edges?',
      isAnonymous: true,
      author: null,
    });

    async function captureReportDialogHtml(otherName: string, otherId: string) {
      const user = userEvent.setup();
      await enterRoom(user, fakeSocket, {
        snapshot: {
          participants: [
            { ...fixtureSelfLiveParticipant, role: 'member' },
            { ...fixtureOtherLiveParticipant, userId: otherId, displayName: otherName, role: 'member' },
          ],
          questions: [anonQ],
          myQuestions: { askedIds: [], votedIds: [] },
        },
      });
      await user.click(screen.getByRole('tab', { name: /Questions/i }));
      await user.click(screen.getByRole('button', { name: 'Actions for anonymous question' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
      const dialog = await screen.findByRole('dialog', { name: 'Report this question' });
      const html = normalizeRadixIds(dialog.innerHTML);
      expect(html).not.toContain(otherName);
      expect(html).not.toContain(otherId);
      expect(html).not.toContain(fixtureUser.displayName);
      cleanup();
      fakeSocket.reset();
      disconnectSocket();
      return html;
    }

    const html1 = await captureReportDialogHtml('Maya Chen', 'user-2');
    const html2 = await captureReportDialogHtml('Jordan Patel', 'user-3');
    expect(html1).toBe(html2);
  });

  it('host reports list shows anonymous question without any asker name, id, or avatar', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/rooms/room-1/access', {
      status: 200,
      body: { ok: true, invites: [], moderators: [], banned: [] },
    });
    stub.setRoute('GET', '/api/rooms/room-1/reports', {
      status: 200,
      body: {
        ok: true,
        reports: [
          {
            id: 'rep-anon',
            targetType: 'question',
            targetId: 'q-anon-1',
            reason: 'Inappropriate content',
            content: 'Anonymous question text',
            isAnonymous: true,
            reportedUser: null,
            createdAt: '2026-12-20T10:10:00.000Z',
          },
        ],
      },
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
      },
    });

    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    const dialog = await screen.findByRole('dialog', { name: 'Manage room' });
    await user.click(within(dialog).getByRole('tab', { name: 'Reports' }));

    expect(
      await within(dialog).findByText('Anonymous question. The person who asked is not shown.'),
    ).toBeInTheDocument();
    expect(dialog.innerHTML).not.toContain(fixtureOtherUser.displayName);
    expect(dialog.innerHTML).not.toContain(fixtureOtherUser.id);
    expect(within(dialog).queryByRole('button', { name: 'Ban' })).not.toBeInTheDocument();
  });

  it('DOM after question deletion is identical regardless of who deleted it', async () => {
    const anonQ = makeQuestion('q-del-anon', {
      body: 'To be deleted',
      isAnonymous: true,
      author: null,
    });

    async function captureAfterDelete(askedByMe: boolean) {
      const user = userEvent.setup();
      await enterRoom(user, fakeSocket, {
        snapshot: {
          participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
          questions: [anonQ],
          myQuestions: { askedIds: askedByMe ? ['q-del-anon'] : [], votedIds: [] },
        },
      });
      await user.click(screen.getByRole('tab', { name: /Questions/i }));
      await emit(fakeSocket, 'question:deleted', { roomId: 'room-1', questionId: 'q-del-anon' });
      await waitFor(() => {
        expect(screen.queryByText('To be deleted')).not.toBeInTheDocument();
      });
      const panel = screen.getByRole('region', { name: 'Questions' });
      const html = normalizeRadixIds(panel.innerHTML);
      expect(html).not.toMatch(/deleted by/i);
      cleanup();
      fakeSocket.reset();
      disconnectSocket();
      return html;
    }

    const byAsker = await captureAfterDelete(true);
    const byHost = await captureAfterDelete(false);
    expect(byAsker).toBe(byHost);
  });
});
