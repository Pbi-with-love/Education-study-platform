import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import {
  BOARD_A1_ID,
  BOARD_A2_ID,
  BOARD_A3_ID,
  BOARD_Q1_ID,
  contributorMaya,
  contributorMe,
  contributorSam,
  makeBoardAnswer,
  makeBoardDetail,
  makeBoardQuestion,
} from '../helpers/board';

describe('Spec 047: Question detail page (/board/:id)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    vi.restoreAllMocks();
    window.history.pushState(null, '', '/');
  });

  it('shows full question, accepted answer once, other answers with Load more, and anonymous answer warning', async () => {
    const user = userEvent.setup();
    const accepted = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Accepted answer line 1\nAccepted answer line 2',
      author: contributorMaya,
      isAccepted: true,
    });
    const other1 = makeBoardAnswer({
      id: BOARD_A2_ID,
      body: 'Second answer',
      author: contributorSam,
      isAccepted: false,
    });
    const other2 = makeBoardAnswer({
      id: BOARD_A3_ID,
      body: 'Third answer on page 2',
      author: contributorSam,
      isAccepted: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: 'Full anonymous question\nwith line break',
      isAnonymous: true,
      author: null,
      answerCount: 3,
      acceptedAnswer: accepted,
      isMine: false,
    });

    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, [accepted, other1], 'ans-cur-1'),
    });
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}?before=ans-cur-1`, {
      status: 200,
      body: makeBoardDetail(q, [other1, other2], null),
    });

    renderAt(`/board/${BOARD_Q1_ID}`);

    expect(await screen.findByText(/Full anonymous question/)).toBeInTheDocument();
    // Accepted answer appears ONCE even though it is in both question.acceptedAnswer and answers[]
    expect(screen.getAllByText(/Accepted answer line 1/)).toHaveLength(1);
    expect(screen.getByText('Accepted answer')).toBeInTheDocument();
    expect(screen.getByText('Second answer')).toBeInTheDocument();
    // Warning under anonymous question
    expect(
      screen.getByText('Everyone signed in can read your answer, with your name.'),
    ).toBeInTheDocument();
    expect(screen.getByText('This holds for the person who asked, too.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Third answer on page 2')).toBeInTheDocument();
    expect(screen.getAllByText('Second answer')).toHaveLength(1);
  });

  it('submits an answer, guards double click, replaces form, and restores text on delete', async () => {
    const user = userEvent.setup();
    const q = makeBoardQuestion({ id: BOARD_Q1_ID, isMine: false, answerCount: 0 });
    const myAnswer = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'My carefully written answer.',
      author: contributorMe,
      isMine: true,
      isAccepted: false,
    });

    let currentDetail = makeBoardDetail(q, []);
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => ({
      status: 200,
      body: currentDetail,
    }));

    let resolvePost!: (val: { status: number; body: unknown }) => void;
    stub.setRoute('POST', `/api/board/questions/${BOARD_Q1_ID}/answers`, () => {
      return new Promise((resolve) => {
        resolvePost = resolve;
      });
    });
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A1_ID}`, () => {
      currentDetail = makeBoardDetail(q, []);
      return { status: 200, body: { ok: true } };
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    const textarea = await screen.findByRole('textbox', { name: /your answer/i });
    await user.type(textarea, 'My carefully written answer.');

    const submitBtn = screen.getByRole('button', { name: /post answer/i });
    // Double click sends only one request
    await user.dblClick(submitBtn);
    expect(
      stub.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/answers')),
    ).toHaveLength(1);

    currentDetail = makeBoardDetail({ ...q, answerCount: 1 }, [myAnswer]);
    await act(async () => {
      resolvePost({ status: 201, body: { ok: true, answer: myAnswer } });
    });

    expect(
      await screen.findByText(
        'You answered this. To change it, delete your answer and write a new one.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('My carefully written answer.')).toBeInTheDocument();

    // Delete my answer -> confirm -> text restored in field
    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorMe.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Delete my answer' }));
    expect(await screen.findByText('Your answer is erased for everyone.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete my answer' }));

    const restoredTextarea = await screen.findByRole('textbox', { name: /your answer/i });
    expect(restoredTextarea).toHaveValue('My carefully written answer.');
  });

  it('keeps answer text on ALREADY_ANSWERED and RATE_LIMITED refusals', async () => {
    const user = userEvent.setup();
    const q = makeBoardQuestion({ id: BOARD_Q1_ID, isMine: false });
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, []),
    });
    stub.setRoute(
      'POST',
      `/api/board/questions/${BOARD_Q1_ID}/answers`,
      {
        status: 409,
        body: { ok: false, code: 'ALREADY_ANSWERED', message: 'Already answered.' },
      },
      {
        status: 429,
        body: { ok: false, code: 'RATE_LIMITED', message: 'Slow down.' },
      },
    );

    renderAt(`/board/${BOARD_Q1_ID}`);
    const textarea = await screen.findByRole('textbox', { name: /your answer/i });
    await user.type(textarea, 'Draft that stays');

    await user.click(screen.getByRole('button', { name: /post answer/i }));
    expect(
      await screen.findByText('You cannot add another answer to this question.'),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue('Draft that stays');

    await user.click(screen.getByRole('button', { name: /post answer/i }));
    expect(
      await screen.findByText('You wrote many answers. Wait 10 minutes and try again.'),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue('Draft that stays');
  });

  it('accepts an answer, replaces accepted answer, handles ANSWER_NOT_FOUND, removes answer, and withdraws question', async () => {
    const user = userEvent.setup();
    const a1 = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Answer one',
      author: contributorMaya,
      isAccepted: false,
    });
    const a2 = makeBoardAnswer({
      id: BOARD_A2_ID,
      body: 'Answer two',
      author: contributorSam,
      isAccepted: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      isMine: true,
      answerCount: 2,
      acceptedAnswer: null,
    });

    let currentDetail = makeBoardDetail(q, [a1, a2]);
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => ({
      status: 200,
      body: currentDetail,
    }));
    stub.setRoute('PUT', `/api/board/questions/${BOARD_Q1_ID}/accepted`, (req) => {
      const { answerId } = req.jsonBody as { answerId: string };
      if (answerId === BOARD_A1_ID) {
        const nextAccepted = { ...a1, isAccepted: true };
        const nextQ = { ...q, acceptedAnswer: nextAccepted };
        currentDetail = makeBoardDetail(nextQ, [nextAccepted, a2]);
        return { status: 200, body: { ok: true, question: nextQ } };
      }
      const nextAccepted = { ...a2, isAccepted: true };
      const nextQ = { ...q, acceptedAnswer: nextAccepted };
      currentDetail = makeBoardDetail(nextQ, [{ ...a1, isAccepted: false }, nextAccepted]);
      return { status: 200, body: { ok: true, question: nextQ } };
    });
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A1_ID}`, () => {
      currentDetail = makeBoardDetail(
        { ...q, answerCount: 1, acceptedAnswer: { ...a2, isAccepted: true } },
        [{ ...a2, isAccepted: true }],
      );
      return { status: 200, body: { ok: true } };
    });
    stub.setRoute('DELETE', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: { ok: true },
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    expect(await screen.findByText('Answer one')).toBeInTheDocument();

    // Accept answer 1
    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorMaya.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Accept answer' }));
    expect(await screen.findByText('Accepted answer')).toBeInTheDocument();

    // Accepted answer menu does NOT have "Accept answer"
    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorMaya.displayName}` }),
    );
    expect(screen.queryByRole('menuitem', { name: 'Accept answer' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Accept answer 2 -> replaces accepted
    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorSam.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Accept answer' }));
    await waitFor(() => {
      const acceptedSection = screen.getByText('Accepted answer').closest('[data-slot="card"]');
      expect(acceptedSection?.textContent).toContain('Answer two');
    });

    // Remove answer 1
    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorMaya.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Remove answer' }));
    expect(
      await screen.findByText(
        `${contributorMaya.displayName}'s answer is gone for everyone, and they can't answer this question again. They are not told.`,
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove answer' }));
    await waitFor(() => expect(screen.queryByText('Answer one')).not.toBeInTheDocument());

    // Withdraw question
    await user.click(screen.getByRole('button', { name: 'Options for this question' }));
    expect(await screen.findByText('You asked this. Only you see this.')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Withdraw question' }));
    expect(
      await screen.findByText(
        'This erases the question and its 1 answer for everyone. The question in the room stays. You can put it on the board again.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Withdraw question' }));

    await waitFor(() => expect(window.location.pathname).toBe('/board'));
  });

  it('reports a question with the board privacy text', async () => {
    const user = userEvent.setup();
    const q = makeBoardQuestion({ id: BOARD_Q1_ID, isMine: false, isAnonymous: true, author: null });
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, []),
    });
    stub.setRoute('POST', '/api/reports', { status: 201, body: { ok: true } });

    renderAt(`/board/${BOARD_Q1_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Options for this question' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));

    expect(
      await screen.findByText(
        'The admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves. When several people report a text, it is covered, and readers see it only after a click.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Spam' }));
    await user.click(screen.getByRole('button', { name: 'Send report' }));

    await waitFor(() => {
      const reportCall = stub.calls.find((c) => c.method === 'POST' && c.path === '/api/reports');
      expect(reportCall?.jsonBody).toEqual({
        boardQuestionId: BOARD_Q1_ID,
        reason: 'Spam',
      });
    });
  });

  it('covers reported question and covered accepted answer until clicked', async () => {
    const user = userEvent.setup();
    const accepted = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Hidden accepted body',
      isAccepted: true,
      isCovered: true,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: 'Hidden question body',
      isCovered: true,
      answerCount: 1,
      acceptedAnswer: accepted,
    });
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, [accepted]),
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    expect(await screen.findAllByText('Reported by several people.')).toHaveLength(2);
    expect(screen.queryByText('Hidden question body')).not.toBeInTheDocument();
    expect(screen.queryByText('Hidden accepted body')).not.toBeInTheDocument();

    const showButtons = screen.getAllByRole('button', { name: 'Show anyway' });
    await user.click(showButtons[0]);
    expect(await screen.findByText('Hidden question body')).toBeInTheDocument();
    expect(screen.queryByText('Hidden accepted body')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show anyway' }));
    expect(await screen.findByText('Hidden accepted body')).toBeInTheDocument();
  });

  it('shows not-found message with Back to board on QUESTION_NOT_FOUND and malformed id', async () => {
    renderAt('/board/not-a-valid-uuid');
    expect(await screen.findByText('We could not find this question.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to board' })).toHaveAttribute('href', '/board');
    cleanup();

    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 404,
      body: { ok: false, code: 'QUESTION_NOT_FOUND', message: 'Question not found.' },
    });
    renderAt(`/board/${BOARD_Q1_ID}`);
    expect(await screen.findByText('We could not find this question.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to board' })).toHaveAttribute('href', '/board');
  });

  it('reloads on ANSWER_NOT_FOUND and keeps answer draft during window focus refetch', async () => {
    const user = userEvent.setup();
    const a1 = makeBoardAnswer({ id: BOARD_A1_ID, body: 'Soon gone', author: contributorMaya });
    const q = makeBoardQuestion({ id: BOARD_Q1_ID, isMine: true, answerCount: 1 });
    let calls = 0;
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => {
      calls += 1;
      return {
        status: 200,
        body: calls === 1 ? makeBoardDetail(q, [a1]) : makeBoardDetail({ ...q, answerCount: 0 }, []),
      };
    });
    stub.setRoute('PUT', `/api/board/questions/${BOARD_Q1_ID}/accepted`, {
      status: 404,
      body: { ok: false, code: 'ANSWER_NOT_FOUND', message: 'Gone.' },
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    const textarea = await screen.findByRole('textbox', { name: /your answer/i });
    await user.type(textarea, 'Still typing my reply');

    // Focus refetch preserves draft
    await act(async () => {
      fireEvent(window, new Event('focus'));
    });
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));
    expect(textarea).toHaveValue('Still typing my reply');

    // Reset with answer present and trigger ANSWER_NOT_FOUND on accept
    cleanup();
    calls = 0;
    renderAt(`/board/${BOARD_Q1_ID}`);
    await user.click(
      await screen.findByRole('button', {
        name: `Options for the answer by ${contributorMaya.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Accept answer' }));
    expect(await screen.findByText('This answer is no longer there.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Soon gone')).not.toBeInTheDocument());
  });

  it('does not let an older held GET overwrite the server answer of an action', async () => {
    const user = userEvent.setup();
    const a1 = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Candidate answer',
      author: contributorMaya,
      isAccepted: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      isMine: true,
      answerCount: 1,
      acceptedAnswer: null,
    });
    const acceptedA1 = { ...a1, isAccepted: true };
    const acceptedQ = { ...q, acceptedAnswer: acceptedA1 };

    let getCount = 0;
    let resolveHeldGet!: (val: { status: number; body: unknown }) => void;
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => {
      getCount += 1;
      if (getCount === 1) {
        return { status: 200, body: makeBoardDetail(q, [a1]) };
      }
      if (getCount === 2) {
        // Held older GET triggered by window focus before the action
        return new Promise((resolve) => {
          resolveHeldGet = resolve;
        });
      }
      // Subsequent invalidation GET returns fresh accepted state
      return { status: 200, body: makeBoardDetail(acceptedQ, [acceptedA1]) };
    });
    stub.setRoute('PUT', `/api/board/questions/${BOARD_Q1_ID}/accepted`, {
      status: 200,
      body: { ok: true, question: acceptedQ },
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    expect(await screen.findByText('Candidate answer')).toBeInTheDocument();

    // Trigger focus refetch -> GET #2 is now in flight and held
    await act(async () => {
      fireEvent(window, new Event('focus'));
    });
    await waitFor(() => expect(getCount).toBe(2));

    // Accept the answer while GET #2 is still in flight
    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorMaya.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Accept answer' }));
    expect(await screen.findByText('Accepted answer')).toBeInTheDocument();

    // Now resolve the older held GET #2 with stale (unaccepted) data
    await act(async () => {
      resolveHeldGet({ status: 200, body: makeBoardDetail(q, [a1]) });
    });

    // The accepted state must NOT be overwritten by the stale held GET!
    await waitFor(() => {
      expect(screen.getByText('Accepted answer')).toBeInTheDocument();
    });
    expect(within(document.body).getByText('Accepted answer')).toBeInTheDocument();
  });
});
