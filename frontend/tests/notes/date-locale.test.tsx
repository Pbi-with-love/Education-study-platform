import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '@nexus/contracts';

const summaryFixture: SessionSummary = {
  sessionId: 'sess-1',
  startedAt: '2026-12-24T10:00:00.000Z',
  endedAt: '2026-12-24T11:00:00.000Z',
  room: { id: 'room-1', title: 'Graphs Sprint', goalsDone: 1, goalsTotal: 2 },
  me: { studyMinutes: 45, focusMinutes: 25, goals: [] },
  participants: [],
  questions: { total: 0, answered: 0 },
};

describe('AC3: English dates in NoteCard and SummaryView under Vietnamese locale', () => {
  const OriginalDateTimeFormat = Intl.DateTimeFormat;
  const originalToLocaleDateString = Date.prototype.toLocaleDateString;

  function forceVietnameseDefaultLocale() {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return new OriginalDateTimeFormat(locales ?? 'vi-VN', options);
    } as unknown as typeof Intl.DateTimeFormat);

    vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return originalToLocaleDateString.call(this, locales ?? 'vi-VN', options);
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('NoteCard renders an English date in a Vietnamese browser and preserves invalid dates', async () => {
    vi.resetModules();
    forceVietnameseDefaultLocale();
    const { NoteCard } = await import('../../src/features/notes/NoteCard');

    const { rerender } = render(
      <MemoryRouter>
        <NoteCard
          noteId="n-1"
          body="Use BFS for shortest unweighted paths."
          saidAt="2026-12-24T10:00:00.000Z"
          contributor={{ userId: 'u-1', displayName: 'Maya Chen', avatarUrl: null }}
        />
      </MemoryRouter>,
    );

    const line = screen.getByText(/said this on/i);
    expect(line.textContent).toContain('24 Dec 2026');
    expect(line.textContent).not.toContain('thg');

    rerender(
      <MemoryRouter>
        <NoteCard
          noteId="n-1"
          body="Use BFS for shortest unweighted paths."
          saidAt="bad-date-value"
          contributor={{ userId: 'u-1', displayName: 'Maya Chen', avatarUrl: null }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/bad-date-value/)).toBeInTheDocument();
  });

  it('SummaryView renders an English date in a Vietnamese browser and preserves invalid dates', async () => {
    vi.resetModules();
    forceVietnameseDefaultLocale();
    const { SummaryView } = await import('../../src/features/session-summary/SummaryView');

    const { rerender } = render(
      <MemoryRouter>
        <SummaryView summary={summaryFixture} isLoading={false} error={null} onRetry={() => {}} />
      </MemoryRouter>,
    );

    expect(screen.getByText('24 Dec 2026')).toBeInTheDocument();
    expect(screen.queryByText(/thg/)).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <SummaryView
          summary={{ ...summaryFixture, startedAt: 'bad-summary-date' }}
          isLoading={false}
          error={null}
          onRetry={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('bad-summary-date')).toBeInTheDocument();
  });
});
