import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import {
  BOARD_A1_ID,
  BOARD_A2_ID,
  BOARD_A3_ID,
  BOARD_Q1_ID,
  BOARD_Q2_ID,
  BOARD_Q3_ID,
  boardTopics,
  contributorMaya,
  contributorMe,
  contributorSam,
  makeBoardAnswer,
  makeBoardDetail,
  makeBoardQuestion,
  makePublishableQuestion,
} from '../helpers/board';
import { fixtureUser } from '../helpers/fixtures';

describe('Spec 047: Review round 1 (faults, focus/live regions, background errors, missing coverage)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
    stub.setRoute('GET', '/api/topics', { status: 200, body: { ok: true, topics: boardTopics } });
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.pushState(null, '', '/');
  });

  it('A1: removing or deleting the accepted answer on 500 does not announce removal, and live status always shows the latest message', async () => {
    const user = userEvent.setup();
    const accepted = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Accepted answer stays on 500',
      author: contributorMaya,
      isAccepted: true,
      isMine: false,
    });
    const other = makeBoardAnswer({
      id: BOARD_A2_ID,
      body: 'Other answer to remove',
      author: contributorSam,
      isAccepted: false,
      isMine: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      isMine: true,
      answerCount: 2,
      acceptedAnswer: accepted,
    });

    let detail = makeBoardDetail(q, [accepted, other]);
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => ({ status: 200, body: detail }));
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A1_ID}`, {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Server error' },
    });
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A2_ID}`, () => {
      detail = makeBoardDetail({ ...q, answerCount: 1 }, [accepted]);
      return { status: 200, body: { ok: true } };
    });
    stub.setRoute('POST', `/api/board/questions/${BOARD_Q1_ID}/answers`, () => {
      const myAns = makeBoardAnswer({
        id: BOARD_A3_ID,
        body: 'My new answer',
        author: contributorMe,
        isMine: true,
      });
      detail = makeBoardDetail({ ...q, answerCount: 2 }, [accepted, myAns]);
      return { status: 201, body: { ok: true, answer: myAns } };
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    expect(await screen.findByText('Accepted answer stays on 500')).toBeInTheDocument();

    // Try removing the ACCEPTED answer -> server 500 -> must NOT say "Answer removed."
    await user.click(
      screen.getByRole('button', {
        name: `Options for the answer by ${contributorMaya.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Remove answer' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove answer' }));
    expect(
      await within(dialog).findByText('Something went wrong on our side. Please try again.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Answer removed.')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Now remove the other answer (succeeds -> status becomes "Answer removed.")
    await user.click(
      screen.getByRole('button', {
        name: `Options for the answer by ${contributorSam.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Remove answer' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove answer' }));
    await waitFor(() => expect(screen.queryByText('Other answer to remove')).not.toBeInTheDocument());

    // Now post a new answer -> live status MUST update to "Answer posted.", not stay stuck on "Answer removed."
    const textarea = screen.getByRole('textbox', { name: /your answer/i });
    await user.type(textarea, 'My new answer');
    await user.click(screen.getByRole('button', { name: /post answer/i }));
    await waitFor(() => {
      const statuses = screen.getAllByRole('status').map((el) => el.textContent);
      expect(statuses).toContain('Answer posted.');
      expect(statuses).not.toContain('Answer removed.');
    });
  });

  it('A2 & A3: reports an answer, hides covered text in report previewText, and reloads on report error', async () => {
    const user = userEvent.setup();
    const coveredAnswer = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'SECRET_COVERED_ANSWER_TEXT',
      author: contributorMaya,
      isCovered: true,
      isMine: false,
    });
    const coveredQuestion = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: 'SECRET_COVERED_QUESTION_TEXT',
      isCovered: true,
      isMine: false,
      answerCount: 1,
    });

    let getCount = 0;
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => {
      getCount += 1;
      return { status: 200, body: makeBoardDetail(coveredQuestion, [coveredAnswer]) };
    });
    stub.setRoute(
      'POST',
      '/api/reports',
      { status: 404, body: { ok: false, code: 'ANSWER_NOT_FOUND', message: 'Gone.' } },
      { status: 201, body: { ok: true } },
    );

    renderAt(`/board/${BOARD_Q1_ID}`);
    await screen.findByRole('button', { name: 'Options for this question' });

    // Covered question -> report dialog previewText must NOT contain covered body
    await user.click(screen.getByRole('button', { name: 'Options for this question' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
    const qDialog = await screen.findByRole('dialog');
    expect(within(qDialog).queryByText('SECRET_COVERED_QUESTION_TEXT')).not.toBeInTheDocument();
    expect(within(qDialog).getByText('Reported by several people.')).toBeInTheDocument();
    await user.click(within(qDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Covered answer -> report dialog previewText must NOT contain covered body; error reloads question
    await user.click(
      screen.getByRole('button', {
        name: `Options for the answer by ${contributorMaya.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
    const aDialog = await screen.findByRole('dialog');
    expect(within(aDialog).queryByText('SECRET_COVERED_ANSWER_TEXT')).not.toBeInTheDocument();
    expect(within(aDialog).getByText('Reported by several people.')).toBeInTheDocument();

    const getsBefore = getCount;
    await user.click(within(aDialog).getByRole('radio', { name: 'Spam' }));
    await user.click(within(aDialog).getByRole('button', { name: 'Send report' }));
    expect(await within(aDialog).findByText('This answer is no longer there.')).toBeInTheDocument();
    await waitFor(() => expect(getCount).toBeGreaterThan(getsBefore));

    // Second submit succeeds with boardAnswerId payload
    await user.click(within(aDialog).getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const reportCalls = stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/reports');
    expect(reportCalls[reportCalls.length - 1]?.jsonBody).toEqual({
      boardAnswerId: BOARD_A1_ID,
      reason: 'Spam',
    });
  });

  it('B5: moves focus sensibly after Accept answer, announces status after withdraw, and mounts mine live region before publish', async () => {
    const user = userEvent.setup();

    // Live region exists on /board/mine before publishing anything
    renderAt('/board/mine');
    await screen.findByText('Only you see this page.');
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    cleanup();

    const a1 = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Answer to accept',
      author: contributorMaya,
      isAccepted: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      isMine: true,
      answerCount: 1,
      acceptedAnswer: null,
    });
    let detail = makeBoardDetail(q, [a1]);
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => ({ status: 200, body: detail }));
    stub.setRoute('PUT', `/api/board/questions/${BOARD_Q1_ID}/accepted`, () => {
      const accepted = { ...a1, isAccepted: true };
      const nextQ = { ...q, acceptedAnswer: accepted };
      detail = makeBoardDetail(nextQ, [accepted]);
      return { status: 200, body: { ok: true, question: nextQ } };
    });
    stub.setRoute('DELETE', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: { ok: true },
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    await user.click(
      await screen.findByRole('button', {
        name: `Options for the answer by ${contributorMaya.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Accept answer' }));
    await screen.findByText('Accepted answer');

    // Focus should not be lost to document.body after accepting
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement).not.toBeNull();
    });

    // Withdraw -> navigates to /board and announces status
    await user.click(screen.getByRole('button', { name: 'Options for this question' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Withdraw question' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Withdraw question' }));
    await waitFor(() => expect(window.location.pathname).toBe('/board'));
    await waitFor(() => {
      const statuses = screen.getAllByRole('status').map((el) => el.textContent);
      expect(statuses).toContain('Question withdrawn.');
    });
  });

  it('B6: shows one-line Try again on failed background reload (board, question, mine) and failed GET /api/topics in PublishDialog', async () => {
    const user = userEvent.setup();

    // 1. /board background reload failure
    let boardCalls = 0;
    stub.setRoute('GET', '/api/board/questions', () => {
      boardCalls += 1;
      if (boardCalls === 1) {
        return {
          status: 200,
          body: { ok: true, questions: [makeBoardQuestion({ body: 'Visible board item' })], nextCursor: null },
        };
      }
      return { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } };
    });
    renderAt('/board');
    expect(await screen.findByText('Visible board item')).toBeInTheDocument();
    await act(async () => {
      fireEvent(window, new Event('focus'));
    });
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText('Visible board item')).toBeInTheDocument();
    cleanup();

    // 2. /board/:id background reload failure
    let detailCalls = 0;
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => {
      detailCalls += 1;
      if (detailCalls === 1) {
        return {
          status: 200,
          body: makeBoardDetail(makeBoardQuestion({ body: 'Visible detail item' }), []),
        };
      }
      return { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } };
    });
    renderAt(`/board/${BOARD_Q1_ID}`);
    expect(await screen.findByText('Visible detail item')).toBeInTheDocument();
    await act(async () => {
      fireEvent(window, new Event('focus'));
    });
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    cleanup();

    // 3. Failed GET /api/topics in PublishDialog + retry
    let topicCalls = 0;
    stub.setRoute('GET', '/api/topics', () => {
      topicCalls += 1;
      if (topicCalls === 1) {
        return { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Topics down' } };
      }
      return { status: 200, body: { ok: true, topics: boardTopics } };
    });
    stub.setRoute('GET', '/api/board/publishable', {
      status: 200,
      body: { ok: true, questions: [makePublishableQuestion({ topic: null })] },
    });
    renderAt('/board/mine');
    await user.click(await screen.findByRole('button', { name: 'Put on the board' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Could not load this. Try again.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(within(dialog).queryByText('Could not load this. Try again.')).not.toBeInTheDocument());
  });

  it('C: handles refused delete/withdraw, double clicks on accept/remove/withdraw/publish, paging dedup & failed 2nd page, and withdrawn question while open', async () => {
    const user = userEvent.setup();

    // 1. Refused delete my answer (500) and refused withdraw (500)
    const myAns = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'My answer stays on 500',
      author: contributorMe,
      isMine: true,
    });
    const q = makeBoardQuestion({ id: BOARD_Q1_ID, isMine: true, answerCount: 1 });
    let detailCalls = 0;
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => {
      detailCalls += 1;
      if (detailCalls >= 4) {
        // Question withdrawn while page is open
        return { status: 404, body: { ok: false, code: 'QUESTION_NOT_FOUND', message: 'Gone' } };
      }
      return { status: 200, body: makeBoardDetail(q, [myAns], 'p2') };
    });
    stub.setRoute(
      'GET',
      `/api/board/questions/${BOARD_Q1_ID}?before=p2`,
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Page 2 fail' } },
      { status: 200, body: makeBoardDetail(q, [myAns, makeBoardAnswer({ id: BOARD_A2_ID, body: 'Page 2 ans' })], null) },
    );
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A1_ID}`, {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Delete failed' },
    });
    stub.setRoute('DELETE', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Withdraw failed' },
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    expect(await screen.findByText('My answer stays on 500')).toBeInTheDocument();

    // Failed second page on /board/:id then retry with repeated id dedup
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Page 2 ans')).toBeInTheDocument();
    expect(screen.getAllByText('My answer stays on 500')).toHaveLength(1);

    // Refused delete my answer
    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorMe.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Delete my answer' }));
    const delDialog = await screen.findByRole('dialog');
    await user.click(within(delDialog).getByRole('button', { name: 'Delete my answer' }));
    expect(
      await within(delDialog).findByText('Something went wrong on our side. Please try again.'),
    ).toBeInTheDocument();
    await user.click(within(delDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Refused withdraw
    await user.click(screen.getByRole('button', { name: 'Options for this question' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Withdraw question' }));
    const wdDialog = await screen.findByRole('dialog');
    await user.click(within(wdDialog).getByRole('button', { name: 'Withdraw question' }));
    expect(
      await within(wdDialog).findByText('Something went wrong on our side. Please try again.'),
    ).toBeInTheDocument();
    await user.click(within(wdDialog).getByRole('button', { name: 'Cancel' }));

    // Question withdrawn while page is open -> shows not found
    await act(async () => {
      fireEvent(window, new Event('focus'));
    });
    expect(await screen.findByText('We could not find this question.')).toBeInTheDocument();
    cleanup();

    // 2. Double-click guard on publish + paging dedup & failed 2nd page on /board/mine
    let resolvePublish!: (val: { status: number; body: unknown }) => void;
    stub.setRoute('GET', '/api/board/publishable', {
      status: 200,
      body: { ok: true, questions: [makePublishableQuestion({ questionId: BOARD_Q2_ID })] },
    });
    stub.setRoute('GET', '/api/board/questions?mine=true', {
      status: 200,
      body: { ok: true, questions: [makeBoardQuestion({ id: BOARD_Q1_ID, body: 'Mine 1', isMine: true })], nextCursor: 'mc1' },
    });
    stub.setRoute(
      'GET',
      '/api/board/questions?mine=true&before=mc1',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Fail' } },
      {
        status: 200,
        body: {
          ok: true,
          questions: [
            makeBoardQuestion({ id: BOARD_Q1_ID, body: 'Mine 1', isMine: true }),
            makeBoardQuestion({ id: BOARD_Q3_ID, body: 'Mine 2', isMine: true }),
          ],
          nextCursor: null,
        },
      },
    );
    stub.setRoute('POST', '/api/board/questions', () => new Promise((r) => { resolvePublish = r; }));

    renderAt('/board/mine');
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Could not load this. Try again.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Mine 2')).toBeInTheDocument();
    expect(screen.getAllByText('Mine 1')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Put on the board' }));
    const pubDialog = await screen.findByRole('dialog');
    const pubBtn = within(pubDialog).getByRole('button', {
      name: `Publish as ${fixtureUser.displayName}`,
    });
    await user.dblClick(pubBtn);
    expect(stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/board/questions')).toHaveLength(1);
    await act(async () => {
      resolvePublish({
        status: 201,
        body: { ok: true, question: makeBoardQuestion({ id: BOARD_Q2_ID, isMine: true }) },
      });
    });
  });

  it('C: removing an answer never leaks question text or "your question" into title, URL, storages, or console', async () => {
    const user = userEvent.setup();
    const secretText = 'SECRET_REMOVE_LEAK_CHECK_12345';
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const samAns = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Sam answer to remove',
      author: contributorSam,
      isMine: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: secretText,
      isAnonymous: true,
      author: null,
      isMine: true,
      answerCount: 1,
    });

    let detail = makeBoardDetail(q, [samAns]);
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => ({ status: 200, body: detail }));
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A1_ID}`, () => {
      detail = makeBoardDetail({ ...q, answerCount: 0 }, []);
      return { status: 200, body: { ok: true } };
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    await user.click(
      await screen.findByRole('button', {
        name: `Options for the answer by ${contributorSam.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Remove answer' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove answer' }));
    await waitFor(() => expect(screen.queryByText('Sam answer to remove')).not.toBeInTheDocument());

    const allLeaks = [
      document.title,
      window.location.href,
      JSON.stringify(localStorage),
      JSON.stringify(sessionStorage),
      ...logSpy.mock.calls.flat().map(String),
      ...warnSpy.mock.calls.flat().map(String),
      ...errorSpy.mock.calls.flat().map(String),
    ].join('\n');

    expect(allLeaks).not.toContain(secretText);
    expect(allLeaks.toLowerCase()).not.toContain('your question');
  });

  it('C: double-clicking accept, remove, and withdraw sends only one request each', async () => {
    const user = userEvent.setup();
    const samAns = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Sam answer for dblclick',
      author: contributorSam,
      isMine: false,
      isAccepted: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      isMine: true,
      answerCount: 1,
      acceptedAnswer: null,
    });

    let resolveAccept!: (val: { status: number; body: unknown }) => void;
    let resolveRemove!: (val: { status: number; body: unknown }) => void;
    let resolveWithdraw!: (val: { status: number; body: unknown }) => void;

    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, [samAns]),
    });
    stub.setRoute('PUT', `/api/board/questions/${BOARD_Q1_ID}/accepted`, () =>
      new Promise((r) => { resolveAccept = r; }),
    );
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A1_ID}`, () =>
      new Promise((r) => { resolveRemove = r; }),
    );
    stub.setRoute('DELETE', `/api/board/questions/${BOARD_Q1_ID}`, () =>
      new Promise((r) => { resolveWithdraw = r; }),
    );

    renderAt(`/board/${BOARD_Q1_ID}`);
    // Accept: rapid click disables menu while in flight
    await user.click(
      await screen.findByRole('button', {
        name: `Options for the answer by ${contributorSam.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Accept answer' }));
    expect(
      screen.getByRole('button', {
        name: `Options for the answer by ${contributorSam.displayName}`,
      }),
    ).toBeDisabled();
    expect(
      stub.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/accepted')),
    ).toHaveLength(1);
    await act(async () => {
      resolveAccept({
        status: 200,
        body: { ok: true, question: { ...q, acceptedAnswer: { ...samAns, isAccepted: true } } },
      });
    });

    // Remove: double click on confirm button sends 1 DELETE
    await user.click(
      screen.getByRole('button', {
        name: `Options for the answer by ${contributorSam.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Remove answer' }));
    const removeBtn = within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Remove answer',
    });
    await user.dblClick(removeBtn);
    expect(
      stub.calls.filter((c) => c.method === 'DELETE' && c.path === `/api/board/answers/${BOARD_A1_ID}`),
    ).toHaveLength(1);
    await act(async () => {
      resolveRemove({ status: 200, body: { ok: true } });
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Withdraw: double click on confirm button sends 1 DELETE
    await user.click(screen.getByRole('button', { name: 'Options for this question' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Withdraw question' }));
    const withdrawBtn = within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Withdraw question',
    });
    await user.dblClick(withdrawBtn);
    expect(
      stub.calls.filter((c) => c.method === 'DELETE' && c.path === `/api/board/questions/${BOARD_Q1_ID}`),
    ).toHaveLength(1);
    await act(async () => {
      resolveWithdraw({ status: 200, body: { ok: true } });
    });
  });
});
