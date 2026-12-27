import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import Explore from '../../src/pages/Explore';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub } from '../helpers/app';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';

interface StudyPlan {
  version: number;
  items: { id: string; text: string; done: boolean }[];
  currentId: string | null;
}

describe('Spec 076: Direct A -> B account switch with open study plan', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setAccessToken(null);
    stub.restore();
  });

  it('starts zero extra or aborted GET /api/users/study-plan requests on direct A -> B switch with plan open, clears stale A content, and fetches only when B deliberately opens', async () => {
    const user = userEvent.setup();
    const plansByUser: Record<string, StudyPlan> = {
      [fixtureUser.id]: {
        version: 1,
        items: [{ id: 'a-1', text: 'User A private organic chemistry notes', done: false }],
        currentId: 'a-1',
      },
      [fixtureOtherUser.id]: {
        version: 1,
        items: [{ id: 'b-1', text: 'User B private calculus problems', done: false }],
        currentId: 'b-1',
      },
    };
    let activeUserId = fixtureUser.id;

    stub.setRoute('GET', '/api/users/study-plan', () => ({
      status: 200,
      body: { ok: true, plan: structuredClone(plansByUser[activeUserId]) },
    }));

    // Track every fetch start (including requests aborted immediately after starting)
    const stubFetch = globalThis.fetch;
    const planRequestStarts: Array<{ method: string; url: string; aborted: boolean }> = [];
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/users/study-plan')) {
        const record = { method, url, aborted: Boolean(init?.signal?.aborted) };
        init?.signal?.addEventListener('abort', () => {
          record.aborted = true;
        });
        planRequestStarts.push(record);
      }
      return stubFetch(input, init);
    }) as typeof fetch;

    try {
      setAccessToken('tok-user-a', fixtureUser.id);
      const { rerender } = render(<Explore currentUser={fixtureUser} />);
      await screen.findByRole('heading', { name: 'Study rooms' });

      // No fetch on arrival
      expect(planRequestStarts).toHaveLength(0);

      // User A deliberately opens My study plan
      await user.click(screen.getByRole('button', { name: /My study plan/i }));
      const dialogA = await screen.findByRole('dialog', { name: /My study plan/i });
      expect(
        await within(dialogA).findByText('User A private organic chemistry notes'),
      ).toBeInTheDocument();
      expect(planRequestStarts).toHaveLength(1);
      expect(planRequestStarts[0].method).toBe('GET');

      // Direct A -> B switch while the study plan sheet is still open
      activeUserId = fixtureOtherUser.id;
      setAccessToken('tok-user-b', fixtureOtherUser.id);
      rerender(<Explore currentUser={fixtureOtherUser} />);

      // Sheet closes synchronously and stale User A content is gone
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument(),
      );
      expect(screen.queryByText('User A private organic chemistry notes')).not.toBeInTheDocument();

      // Critical: ZERO extra or aborted GET /api/users/study-plan started before User B opens
      expect(planRequestStarts).toHaveLength(1);
      expect(
        stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/users/study-plan'),
      ).toHaveLength(1);

      // User B deliberately opens My study plan -> fetches once for B and shows only B's task
      await user.click(screen.getByRole('button', { name: /My study plan/i }));
      const dialogB = await screen.findByRole('dialog', { name: /My study plan/i });
      expect(
        await within(dialogB).findByText('User B private calculus problems'),
      ).toBeInTheDocument();
      expect(
        within(dialogB).queryByText('User A private organic chemistry notes'),
      ).not.toBeInTheDocument();
      expect(planRequestStarts).toHaveLength(2);
      expect(planRequestStarts[1].aborted).toBe(false);
    } finally {
      globalThis.fetch = stubFetch;
    }
  });
});
