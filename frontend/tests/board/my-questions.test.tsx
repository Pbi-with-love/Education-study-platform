import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import {
  BOARD_Q1_ID,
  BOARD_Q2_ID,
  BOARD_Q3_ID,
  TOPIC_GRAPHS_ID,
  TOPIC_OTHER_ID,
  boardTopics,
  contributorMe,
  makeBoardQuestion,
  makePublishableQuestion,
} from '../helpers/board';
import { fixtureUser } from '../helpers/fixtures';

describe('Spec 047: My questions and publishing (/board/mine)', () => {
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

  it('shows Only you see this page and empty states for both sections', async () => {
    renderAt('/board/mine');

    expect(await screen.findByText('Only you see this page.')).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Nothing to put on the board. A question shows up here when its session has ended and no answer was accepted.',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('None of your questions is on the board.')).toBeInTheDocument();
  });

  it('handles each section failing independently while the other loads', async () => {
    stub.setRoute('GET', '/api/board/publishable', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Fail' },
    });
    stub.setRoute('GET', '/api/board/questions?mine=true', {
      status: 200,
      body: {
        ok: true,
        questions: [
          makeBoardQuestion({
            id: BOARD_Q1_ID,
            body: 'Already on the board anon',
            isAnonymous: true,
            author: null,
            isMine: true,
          }),
        ],
        nextCursor: null,
      },
    });

    renderAt('/board/mine');
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
    expect(await screen.findByText('Already on the board anon')).toBeInTheDocument();
    expect(screen.getByText('Others see: Anonymous')).toBeInTheDocument();
    cleanup();

    stub.setRoute('GET', '/api/board/publishable', {
      status: 200,
      body: { ok: true, questions: [makePublishableQuestion({ body: 'Ready to publish' })] },
    });
    stub.setRoute('GET', '/api/board/questions?mine=true', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Fail' },
    });

    renderAt('/board/mine');
    expect(await screen.findByText('Ready to publish')).toBeInTheDocument();
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
  });

  it('renders publishable items with date, room link when present, anonymity label, and Load more on board section', async () => {
    const user = userEvent.setup();
    const p1 = makePublishableQuestion({
      questionId: BOARD_Q2_ID,
      body: 'Question with room',
      isAnonymous: true,
      room: { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' },
    });
    const p2 = makePublishableQuestion({
      questionId: BOARD_Q3_ID,
      body: 'Question without room',
      isAnonymous: false,
      room: null,
    });
    const b1 = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: 'Published page 1',
      isMine: true,
      author: contributorMe,
    });
    const b2 = makeBoardQuestion({
      id: BOARD_Q3_ID,
      body: 'Published page 2',
      isMine: true,
      isAnonymous: true,
      author: null,
    });

    stub.setRoute('GET', '/api/board/publishable', {
      status: 200,
      body: { ok: true, questions: [p1, p2] },
    });
    stub.setRoute('GET', '/api/board/questions?mine=true', {
      status: 200,
      body: { ok: true, questions: [b1], nextCursor: 'mine-cur-1' },
    });
    stub.setRoute('GET', '/api/board/questions?mine=true&before=mine-cur-1', {
      status: 200,
      body: { ok: true, questions: [b2], nextCursor: null },
    });

    renderAt('/board/mine');
    expect(await screen.findByText('Question with room')).toBeInTheDocument();
    expect(screen.getByText('Asked anonymously')).toBeInTheDocument();
    const roomLink = screen.getByRole('link', { name: 'DSA Graph Sprint' });
    expect(roomLink).toHaveAttribute('href', '/rooms/dsa-graph-sprint');
    expect(screen.getByText('Asked with your name')).toBeInTheDocument();

    expect(await screen.findByText('Published page 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Published page 2')).toBeInTheDocument();
    expect(screen.getByText('Others see: Anonymous')).toBeInTheDocument();
  });

  it('publishes an anonymous question with edited text, shows all warnings, preserves draft on close, and moves row to On the board', async () => {
    const user = userEvent.setup();
    const pAnon = makePublishableQuestion({
      questionId: BOARD_Q2_ID,
      body: 'Original room question with Bob',
      isAnonymous: true,
      topic: { id: TOPIC_OTHER_ID, name: 'Private Room Topic' },
    });

    let publishableList = [pAnon];
    let mineList: ReturnType<typeof makeBoardQuestion>[] = [];

    stub.setRoute('GET', '/api/board/publishable', () => ({
      status: 200,
      body: { ok: true, questions: publishableList },
    }));
    stub.setRoute('GET', '/api/board/questions?mine=true', () => ({
      status: 200,
      body: { ok: true, questions: mineList, nextCursor: null },
    }));
    stub.setRoute('POST', '/api/board/questions', (req) => {
      const payload = req.jsonBody as { questionId: string; body: string; topicId: string };
      const published = makeBoardQuestion({
        id: BOARD_Q1_ID,
        body: payload.body,
        topic: { id: payload.topicId, name: 'Private Room Topic' },
        isAnonymous: true,
        author: null,
        isMine: true,
      });
      publishableList = [];
      mineList = [published];
      return { status: 201, body: { ok: true, question: published } };
    });

    renderAt('/board/mine');
    await user.click(await screen.findByRole('button', { name: 'Put on the board' }));

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'Take out names of people, rooms and groups. Everyone signed in to Nexus can read this.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('People from the room may recognise it. and guess that it was you.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'It stays if you delete your account, without your name. Withdraw it first if you want it gone.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('You asked it this way in the room, so it stays this way.'),
    ).toBeInTheDocument();

    const textarea = within(dialog).getByRole('textbox', { name: /question/i });
    expect(textarea).toHaveValue('Original room question with Bob');
    await user.clear(textarea);
    await user.type(textarea, 'Edited clean question');

    // Close and reopen -> draft is preserved while staying on the page
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Put on the board' }));
    const reopened = await screen.findByRole('dialog');
    expect(within(reopened).getByRole('textbox', { name: /question/i })).toHaveValue(
      'Edited clean question',
    );

    // Suggestion outside GET /api/topics is preselected and works
    await user.click(within(reopened).getByRole('button', { name: 'Publish anonymously' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Edited clean question')).toBeInTheDocument();
    expect(await screen.findByText('It is on the board.')).toBeInTheDocument();
  });

  it('publishes named question, requires a topic when none suggested, and reports already-on-board text difference', async () => {
    const user = userEvent.setup();
    const pNamed = makePublishableQuestion({
      questionId: BOARD_Q2_ID,
      body: 'Named question',
      isAnonymous: false,
      topic: null,
    });
    stub.setRoute('GET', '/api/board/publishable', {
      status: 200,
      body: { ok: true, questions: [pNamed] },
    });
    stub.setRoute('POST', '/api/board/questions', {
      status: 200,
      body: {
        ok: true,
        question: makeBoardQuestion({
          id: BOARD_Q1_ID,
          body: 'Earlier saved wording',
          topic: { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
          isAnonymous: false,
          author: contributorMe,
          isMine: true,
        }),
      },
    });

    renderAt('/board/mine');
    await user.click(await screen.findByRole('button', { name: 'Put on the board' }));
    const dialog = await screen.findByRole('dialog');

    // Named warning does not include anonymous suffix
    expect(
      within(dialog).getByText('People from the room may recognise it.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/guess that it was you/i)).not.toBeInTheDocument();

    const publishBtn = within(dialog).getByRole('button', {
      name: `Publish as ${fixtureUser.displayName}`,
    });
    // Without a topic, submitting shows validation error and does not POST
    await user.click(publishBtn);
    expect(stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/board/questions')).toHaveLength(0);

    // Select a topic and submit
    const topicTrigger = within(dialog).getByRole('combobox', { name: /topic/i });
    await user.click(topicTrigger);
    await user.click(await screen.findByRole('option', { name: 'Graphs' }));
    await user.click(publishBtn);

    expect(
      await screen.findByText(
        'It was on the board already, with this text. To change it, withdraw it and publish again.',
      ),
    ).toBeInTheDocument();
  });

  it('shows exact refusal messages for INVALID_STATE, QUESTION_NOT_FOUND, and RATE_LIMITED', async () => {
    const user = userEvent.setup();
    const p = makePublishableQuestion({ questionId: BOARD_Q2_ID });
    let publishableCalls = 0;
    stub.setRoute('GET', '/api/board/publishable', () => {
      publishableCalls += 1;
      return { status: 200, body: { ok: true, questions: [p] } };
    });
    stub.setRoute(
      'POST',
      '/api/board/questions',
      { status: 409, body: { ok: false, code: 'INVALID_STATE', message: 'Still running' } },
      { status: 404, body: { ok: false, code: 'QUESTION_NOT_FOUND', message: 'Gone' } },
      { status: 429, body: { ok: false, code: 'RATE_LIMITED', message: 'Limit' } },
    );

    renderAt('/board/mine');
    await user.click(await screen.findByRole('button', { name: 'Put on the board' }));
    const dialog = await screen.findByRole('dialog');
    const submitBtn = within(dialog).getByRole('button', {
      name: `Publish as ${fixtureUser.displayName}`,
    });

    await user.click(submitBtn);
    expect(
      await within(dialog).findByText(
        "This can't go on the board now: its session is still running, or an answer was accepted.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(publishableCalls).toBeGreaterThanOrEqual(2));

    await user.click(submitBtn);
    expect(await within(dialog).findByText('This question is no longer there.')).toBeInTheDocument();

    await user.click(submitBtn);
    expect(
      await within(dialog).findByText('You put 5 questions on the board in 24 hours. Try again later.'),
    ).toBeInTheDocument();
  });

  it('does not let an older held GET overwrite a newly published question', async () => {
    const user = userEvent.setup();
    const p = makePublishableQuestion({ questionId: BOARD_Q2_ID, body: 'Race test question' });
    const published = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: 'Race test question',
      isMine: true,
      author: contributorMe,
    });

    let mineGetCount = 0;
    let resolveHeldMine!: (val: { status: number; body: unknown }) => void;
    stub.setRoute('GET', '/api/board/publishable', {
      status: 200,
      body: { ok: true, questions: [p] },
    });
    stub.setRoute('GET', '/api/board/questions?mine=true', () => {
      mineGetCount += 1;
      if (mineGetCount === 1) {
        return { status: 200, body: { ok: true, questions: [], nextCursor: null } };
      }
      if (mineGetCount === 2) {
        return new Promise((resolve) => {
          resolveHeldMine = resolve;
        });
      }
      return { status: 200, body: { ok: true, questions: [published], nextCursor: null } };
    });
    stub.setRoute('POST', '/api/board/questions', {
      status: 201,
      body: { ok: true, question: published },
    });

    renderAt('/board/mine');
    expect(await screen.findByText('Race test question')).toBeInTheDocument();

    // Hold GET #2 via focus refetch
    await act(async () => {
      fireEvent(window, new Event('focus'));
    });
    await waitFor(() => expect(mineGetCount).toBe(2));

    // Publish while GET #2 is held
    await user.click(screen.getByRole('button', { name: 'Put on the board' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: `Publish as ${fixtureUser.displayName}` }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Now resolve held stale GET #2 with empty list
    await act(async () => {
      resolveHeldMine({ status: 200, body: { ok: true, questions: [], nextCursor: null } });
    });

    // Newly published question must still be shown in On the board
    expect(await screen.findByText('It is on the board.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Race test question' })).toBeInTheDocument();
  });
});
