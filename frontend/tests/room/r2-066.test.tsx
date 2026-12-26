import React from 'react';
import { MemoryRouter } from 'react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '@nexus/contracts';
import { SummaryView } from '../../src/features/session-summary';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';
import { render } from '../helpers/render';

function makeSummary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    sessionId: 'session-1',
    startedAt: '2026-12-20T10:00:00.000Z',
    endedAt: '2026-12-20T10:45:00.000Z',
    room: {
      id: 'room-1',
      title: 'DSA - Graph Sprint',
      goalsDone: 4,
      goalsTotal: 7,
    },
    me: {
      studyMinutes: 45,
      focusMinutes: 25,
      goals: [
        { id: 'g-1', text: 'Finish Dijkstra notes', done: true },
        { id: 'g-2', text: 'Solve 2 BFS problems', done: false },
        { id: 'g-3', text: 'Read chapter 4 summary', done: true },
        { id: 'g-4', text: 'Write Bellman-Ford proof', done: false },
      ],
    },
    questions: { total: 2, answered: 1 },
    participants: [
      {
        userId: fixtureUser.id,
        username: fixtureUser.username,
        displayName: fixtureUser.displayName,
        avatarUrl: fixtureUser.avatarUrl,
        focusMinutes: 25,
      },
      {
        userId: fixtureOtherUser.id,
        username: fixtureOtherUser.username,
        displayName: fixtureOtherUser.displayName,
        avatarUrl: fixtureOtherUser.avatarUrl,
        focusMinutes: 20,
      },
    ],
    ...overrides,
  };
}

function setClipboard(value: { writeText?: (text: string) => Promise<void> } | undefined) {
  Object.defineProperty(navigator, 'clipboard', {
    value,
    configurable: true,
    writable: true,
  });
}

function renderSummary(ui: React.ReactElement) {
  const result = render(<MemoryRouter>{ui}</MemoryRouter>);
  return {
    ...result,
    rerender: (nextUi: React.ReactElement) => result.rerender(<MemoryRouter>{nextUi}</MemoryRouter>),
  };
}

describe('Spec 066: Session recap personal goals and copy unfinished goals', () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
    } else {
      setClipboard(undefined);
    }
  });

  it('shows personal completed vs total goals separately from room totals, keeps study/focus distinct, and never auto-accesses clipboard', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });

    renderSummary(
      <SummaryView
        summary={makeSummary()}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    const myGoalsCard = screen.getByRole('heading', { name: 'My goals' }).closest('[data-slot="card"]') as HTMLElement;
    const roomTotalsCard = screen.getByRole('heading', { name: 'Room totals' }).closest('[data-slot="card"]') as HTMLElement;

    expect(within(myGoalsCard).getByText('2 of 4 completed')).toBeInTheDocument();
    expect(within(roomTotalsCard).getByText('4 of 7 goals completed')).toBeInTheDocument();

    expect(screen.getByText('Study time')).toBeInTheDocument();
    expect(screen.getByText('45 min')).toBeInTheDocument();
    expect(screen.getByText('Focus time')).toBeInTheDocument();
    expect(screen.getByText('25 min')).toBeInTheDocument();

    expect(within(myGoalsCard).getByRole('button', { name: /Copy unfinished goals/i })).toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('handles no goals, all complete, loading, banned, and unavailable states without offering copy', () => {
    const { rerender } = renderSummary(
      <SummaryView
        summary={makeSummary({
          me: { studyMinutes: 30, focusMinutes: 0, goals: [] },
        })}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    const myGoalsEmpty = screen.getByRole('heading', { name: 'My goals' }).closest('[data-slot="card"]') as HTMLElement;
    expect(within(myGoalsEmpty).getByText('0 of 0 completed')).toBeInTheDocument();
    expect(within(myGoalsEmpty).getByText('You set no goals in this session.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy unfinished goals/i })).toBeNull();

    rerender(
      <SummaryView
        summary={makeSummary({
          me: {
            studyMinutes: 40,
            focusMinutes: 25,
            goals: [
              { id: 'g-1', text: 'Finish Dijkstra notes', done: true },
              { id: 'g-2', text: 'Solve 2 BFS problems', done: true },
            ],
          },
        })}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    const myGoalsDone = screen.getByRole('heading', { name: 'My goals' }).closest('[data-slot="card"]') as HTMLElement;
    expect(within(myGoalsDone).getByText('2 of 2 completed')).toBeInTheDocument();
    expect(within(myGoalsDone).getByText('All personal goals completed.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy unfinished goals/i })).toBeNull();

    rerender(<SummaryView summary={null} isLoading={true} error={null} onRetry={() => {}} />);
    expect(screen.getByRole('status', { name: 'Loading session summary' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy unfinished goals/i })).toBeNull();

    rerender(
      <SummaryView
        summary={null}
        isLoading={false}
        error={{ code: 'BANNED', message: 'You are banned from this room.' }}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('You can no longer see this session.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy unfinished goals/i })).toBeNull();

    rerender(
      <SummaryView
        summary={null}
        isLoading={false}
        error={{ code: 'SESSION_NOT_FOUND', message: 'Session not found.' }}
        onRetry={() => {}}
      />,
    );
    expect(
      screen.getByText(
        'There is no summary for this session. You get one after spending a little time in a room.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy unfinished goals/i })).toBeNull();
  });

  it('copies only unfinished personal goals in order and announces success only after clipboard resolves', async () => {
    const user = userEvent.setup();
    let resolveCopy!: () => void;
    const writeText = vi.fn<(text: string) => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          resolveCopy = resolve;
        }),
    );
    setClipboard({ writeText });

    const setItemLocalSpy = vi.spyOn(Storage.prototype, 'setItem');
    const initialPath = window.location.pathname;

    renderSummary(
      <SummaryView
        summary={makeSummary()}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    const copyBtn = screen.getByRole('button', { name: /Copy unfinished goals/i });
    await user.click(copyBtn);

    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0]?.[0];
    expect(copied).toBe('Solve 2 BFS problems\nWrite Bellman-Ford proof');
    expect(copied).not.toContain('Finish Dijkstra notes');
    expect(copied).not.toContain('Alex Rivera');
    expect(copied).not.toContain('Maya Chen');
    expect(copied).not.toContain('4 of 7');

    // Must not announce success before the clipboard promise actually resolves
    expect(screen.queryByRole('status')).toBeNull();

    await act(async () => {
      resolveCopy();
    });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Copied 2 unfinished goals/i);
    });
    expect(setItemLocalSpy).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe(initialPath);
  });

  it('shows recoverable alert and selectable text when clipboard permission is denied or unsupported', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    setClipboard({ writeText });

    const { rerender } = renderSummary(
      <SummaryView
        summary={makeSummary()}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Copy unfinished goals/i }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    const fallbackBox = screen.getByRole('textbox', { name: /Unfinished goals/i });
    expect(fallbackBox).toHaveAttribute('readonly');
    expect(fallbackBox).toHaveValue('Solve 2 BFS problems\nWrite Bellman-Ford proof');

    // Now simulate unsupported clipboard on a different session
    setClipboard(undefined);
    rerender(
      <SummaryView
        summary={makeSummary({
          sessionId: 'session-unsupported',
          me: {
            studyMinutes: 20,
            focusMinutes: 10,
            goals: [{ id: 'g-u1', text: 'Finish solo recap task', done: false }],
          },
        })}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Copy unfinished goals/i }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    const unsupportedBox = screen.getByRole('textbox', { name: /Unfinished goals/i });
    expect(unsupportedBox).toHaveAttribute('readonly');
    expect(unsupportedBox).toHaveValue('Finish solo recap task');
  });

  it('clears stale feedback on session switch and ignores late resolution from a previous session', async () => {
    const user = userEvent.setup();
    let resolveFirst!: () => void;
    const writeText = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(undefined);
    setClipboard({ writeText });

    const { rerender } = renderSummary(
      <SummaryView
        summary={makeSummary({ sessionId: 'session-a' })}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    // Start copy in session-a, then switch to session-b before it resolves
    await user.click(screen.getByRole('button', { name: /Copy unfinished goals/i }));
    rerender(
      <SummaryView
        summary={makeSummary({
          sessionId: 'session-b',
          me: {
            studyMinutes: 15,
            focusMinutes: 15,
            goals: [{ id: 'g-b1', text: 'Review heap invariants', done: false }],
          },
        })}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    await act(async () => {
      resolveFirst();
    });
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    // Now copy in session-b, see success, then switch to session-c -> status clears
    await user.click(screen.getByRole('button', { name: /Copy unfinished goals/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Copied 1 unfinished goal/i);

    rerender(
      <SummaryView
        summary={makeSummary({
          sessionId: 'session-c',
          me: {
            studyMinutes: 10,
            focusMinutes: 10,
            goals: [{ id: 'g-c1', text: 'Check trie complexity', done: false }],
          },
        })}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps long unbroken goal text readable and preserved in fallback copy text', async () => {
    const user = userEvent.setup();
    setClipboard(undefined);

    const longGoal =
      'Review https://example.edu/courses/distributed-systems/lecture-12-raft-consensus-log-replication-and-safety-proofs-notes-2026';

    renderSummary(
      <SummaryView
        summary={makeSummary({
          sessionId: 'session-long',
          me: {
            studyMinutes: 50,
            focusMinutes: 25,
            goals: [{ id: 'g-long', text: longGoal, done: false }],
          },
        })}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    expect(screen.getByText(longGoal)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Copy unfinished goals/i }));
    expect(await screen.findByRole('textbox', { name: /Unfinished goals/i })).toHaveValue(longGoal);
  });
});
