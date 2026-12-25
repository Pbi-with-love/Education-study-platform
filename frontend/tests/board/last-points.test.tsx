import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import {
  BOARD_A1_ID,
  BOARD_A2_ID,
  BOARD_Q1_ID,
  boardTopics,
  contributorMaya,
  contributorSam,
  makeBoardAnswer,
  makeBoardDetail,
  makeBoardQuestion,
} from '../helpers/board';

describe('Spec 047: Last points before merge', () => {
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

  it('1: clears Question withdrawn. from history state so reload and Back do not show it in HTML', async () => {
    const user = userEvent.setup();
    const q = makeBoardQuestion({ id: BOARD_Q1_ID, isMine: true, answerCount: 0 });
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, []),
    });
    stub.setRoute('DELETE', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: { ok: true },
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Options for this question' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Withdraw question' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Withdraw question' }),
    );

    await waitFor(() => expect(window.location.pathname).toBe('/board'));
    await waitFor(() => {
      const statuses = screen.getAllByRole('status').map((el) => el.textContent);
      expect(statuses).toContain('Question withdrawn.');
    });

    // History state was replaced/cleared immediately
    await waitFor(() => {
      expect(JSON.stringify(window.history.state)).not.toContain('Question withdrawn.');
    });

    // Simulate reload (F5) at /board keeping current window.history.state
    cleanup();
    renderAt('/board');
    await screen.findByRole('heading', { level: 2, name: 'Question board' });
    expect(document.body.innerHTML).not.toContain('Question withdrawn.');

    // Navigate forward to /board/mine and go Back -> still not in HTML
    await user.click(screen.getByRole('link', { name: 'My questions' }));
    await screen.findByRole('heading', { level: 2, name: 'My questions' });
    window.history.back();
    await screen.findByRole('heading', { level: 2, name: 'Question board' });
    expect(document.body.innerHTML).not.toContain('Question withdrawn.');
  });

  it('2: MyQuestions live region sits outside the space-y-8 block so there is no extra gap above Not on the board', async () => {
    renderAt('/board/mine');
    const heading = await screen.findByRole('heading', { level: 3, name: 'Not on the board' });
    const section = heading.closest('section')!;
    const spacedParent = section.parentElement!;
    // First child of the space-y-8 container must be the "Not on the board" section, not an empty status wrapper
    expect(spacedParent.firstElementChild).toBe(section);
  });

  it('3: removing an answer that returns ANSWER_NOT_FOUND moves focus to the next sensible element after reload', async () => {
    const user = userEvent.setup();
    const a1 = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Already gone answer',
      author: contributorMaya,
      isMine: false,
    });
    const a2 = makeBoardAnswer({
      id: BOARD_A2_ID,
      body: 'Remaining answer',
      author: contributorSam,
      isMine: false,
    });
    const q = makeBoardQuestion({ id: BOARD_Q1_ID, isMine: true, answerCount: 2 });

    let gets = 0;
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => {
      gets += 1;
      if (gets === 1) return { status: 200, body: makeBoardDetail(q, [a1, a2]) };
      return { status: 200, body: makeBoardDetail({ ...q, answerCount: 1 }, [a2]) };
    });
    stub.setRoute('DELETE', `/api/board/answers/${BOARD_A1_ID}`, {
      status: 404,
      body: { ok: false, code: 'ANSWER_NOT_FOUND', message: 'Gone' },
    });

    renderAt(`/board/${BOARD_Q1_ID}`);
    await user.click(
      await screen.findByRole('button', {
        name: `Options for the answer by ${contributorMaya.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Remove answer' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove answer' }),
    );

    expect(await screen.findByText('This answer is no longer there.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Already gone answer')).not.toBeInTheDocument());

    const nextMenuBtn = screen.getByRole('button', {
      name: `Options for the answer by ${contributorSam.displayName}`,
    });
    await waitFor(() => expect(document.activeElement).toBe(nextMenuBtn));
  });
});
