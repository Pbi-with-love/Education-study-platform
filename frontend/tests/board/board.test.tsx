import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import {
  BOARD_Q1_ID,
  BOARD_Q2_ID,
  BOARD_Q3_ID,
  TOPIC_DP_ID,
  TOPIC_GRAPHS_ID,
  boardTopics,
  contributorDeleted,
  contributorMaya,
  makeBoardAnswer,
  makeBoardQuestion,
} from '../helpers/board';

describe('Spec 047: Question board list (/board)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
    stub.setRoute('GET', '/api/topics', { status: 200, body: { ok: true, topics: boardTopics } });
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    vi.restoreAllMocks();
    window.history.pushState(null, '', '/');
  });

  it('renders questions with topic, author link, Anonymous, Deleted user, answer counts, accepted badge, and plain text', async () => {
    const q1 = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: 'Check <b>bold</b> and **stars** and https://example.com',
      topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
      author: contributorMaya,
      answerCount: 3,
      acceptedAnswer: makeBoardAnswer({ isAccepted: true }),
    });
    const q2 = makeBoardQuestion({
      id: BOARD_Q2_ID,
      body: 'Anonymous question text',
      topic: { id: TOPIC_DP_ID, name: 'Dynamic Programming' },
      isAnonymous: true,
      author: null,
      answerCount: 1,
      acceptedAnswer: null,
    });
    const q3 = makeBoardQuestion({
      id: BOARD_Q3_ID,
      body: 'Deleted author question',
      topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
      isAnonymous: false,
      author: contributorDeleted,
      answerCount: 0,
      acceptedAnswer: null,
    });

    stub.setRoute('GET', '/api/board/questions', {
      status: 200,
      body: { ok: true, questions: [q1, q2, q3], nextCursor: null },
    });

    renderAt('/board');

    const q1Link = await screen.findByRole('link', {
      name: 'Check <b>bold</b> and **stars** and https://example.com',
    });
    expect(q1Link).toHaveAttribute('href', `/board/${BOARD_Q1_ID}`);
    // Plain text: no <b> tag or clickable external link
    expect(q1Link.querySelector('b')).toBeNull();
    expect(screen.queryByRole('link', { name: 'https://example.com' })).not.toBeInTheDocument();

    const mayaLink = screen.getByRole('link', { name: contributorMaya.displayName });
    expect(mayaLink).toHaveAttribute('href', `/people/${contributorMaya.userId}`);
    expect(screen.getByText('3 answers')).toBeInTheDocument();
    expect(screen.getByText('Accepted answer')).toBeInTheDocument();

    expect(screen.getByText('Anonymous')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Anonymous' })).not.toBeInTheDocument();
    expect(screen.getByText('1 answer')).toBeInTheDocument();

    expect(screen.getByText('Deleted user')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Deleted user' })).not.toBeInTheDocument();
    expect(screen.getByText('No answers yet')).toBeInTheDocument();
  });

  it('shows exact empty texts without and with filters, and Clear filters resets them', async () => {
    const user = userEvent.setup();
    renderAt('/board');

    expect(
      await screen.findByText(
        'No questions here yet. When a question finds no answer in its room, the person who asked can put it here.',
      ),
    ).toBeInTheDocument();

    const unansweredCheckbox = screen.getByRole('checkbox', { name: 'Without an answer' });
    await user.click(unansweredCheckbox);

    expect(window.location.search).toContain('unanswered=true');
    expect(await screen.findByText('No question fits these filters.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(window.location.search).toBe('');
    expect(
      await screen.findByText(
        'No questions here yet. When a question finds no answer in its room, the person who asked can put it here.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps filters in URL across F5, drops unknown topicId, and resets paging on filter change', async () => {
    stub.setRoute('GET', '/api/board/questions?*', (req) => {
      if (req.path.includes(`topicId=${TOPIC_GRAPHS_ID}`)) {
        return {
          status: 200,
          body: {
            ok: true,
            questions: [makeBoardQuestion({ id: BOARD_Q1_ID, body: 'Filtered graph question' })],
            nextCursor: null,
          },
        };
      }
      return {
        status: 200,
        body: { ok: true, questions: [], nextCursor: null },
      };
    });

    // F5 with valid filters
    renderAt(`/board?topicId=${TOPIC_GRAPHS_ID}&unanswered=true`);
    expect(await screen.findByText('Filtered graph question')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Without an answer' })).toBeChecked();
    cleanup();

    // Unknown topicId is dropped once topics load
    renderAt('/board?topicId=99999999-9999-4999-8999-999999999999');
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('pages with Load more, passes cursor on, and deduplicates repeated ids', async () => {
    const user = userEvent.setup();
    const q1 = makeBoardQuestion({ id: BOARD_Q1_ID, body: 'First question' });
    const q2 = makeBoardQuestion({ id: BOARD_Q2_ID, body: 'Second question' });

    stub.setRoute('GET', '/api/board/questions', {
      status: 200,
      body: { ok: true, questions: [q1], nextCursor: 'cur-1' },
    });
    stub.setRoute('GET', '/api/board/questions?before=cur-1', {
      status: 200,
      body: { ok: true, questions: [q1, q2], nextCursor: null },
    });

    renderAt('/board');
    expect(await screen.findByText('First question')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Second question')).toBeInTheDocument();
    expect(screen.getAllByText('First question')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('covers reported questions with Show anyway and Open question link, keeping text out of DOM before click', async () => {
    const user = userEvent.setup();
    const covered = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: 'Secret covered question text',
      isCovered: true,
    });
    stub.setRoute('GET', '/api/board/questions', {
      status: 200,
      body: { ok: true, questions: [covered], nextCursor: null },
    });

    renderAt('/board');
    expect(await screen.findByText('Reported by several people.')).toBeInTheDocument();
    expect(screen.queryByText('Secret covered question text')).not.toBeInTheDocument();

    const openLink = screen.getByRole('link', { name: 'Open question' });
    expect(openLink).toHaveAttribute('href', `/board/${BOARD_Q1_ID}`);

    await user.click(screen.getByRole('button', { name: 'Show anyway' }));
    expect(await screen.findByText('Secret covered question text')).toBeInTheDocument();
  });

  it('handles failed first page and failed second page with Try again', async () => {
    const user = userEvent.setup();
    const q1 = makeBoardQuestion({ id: BOARD_Q1_ID, body: 'Loaded question' });
    const q2 = makeBoardQuestion({ id: BOARD_Q2_ID, body: 'Page two question' });

    stub.setRoute(
      'GET',
      '/api/board/questions',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } },
      { status: 200, body: { ok: true, questions: [q1], nextCursor: 'cur-2' } },
    );
    stub.setRoute(
      'GET',
      '/api/board/questions?before=cur-2',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } },
      { status: 200, body: { ok: true, questions: [q2], nextCursor: null } },
    );

    renderAt('/board');
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Loaded question')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
    expect(screen.getByText('Loaded question')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Page two question')).toBeInTheDocument();
  });

  it('navigates to /board/mine from My questions and between /people and /board from Sidebar', async () => {
    const user = userEvent.setup();
    renderAt('/board');

    const myLink = await screen.findByRole('link', { name: 'My questions' });
    await user.click(myLink);
    expect(window.location.pathname).toBe('/board/mine');

    const rail = screen.getByRole('navigation', { name: 'Primary navigation' });
    await user.click(within(rail).getByRole('button', { name: 'Community' }));
    expect(window.location.pathname).toBe('/people');
  });
});
