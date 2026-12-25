import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import {
  BOARD_A1_ID,
  BOARD_A2_ID,
  BOARD_Q1_ID,
  contributorMaya,
  contributorSam,
  makeBoardAnswer,
  makeBoardDetail,
  makeBoardQuestion,
} from '../helpers/board';

describe('AC6: Board question lone accepted answer heading', () => {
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

  it('hides the empty "Other answers" heading when there is only an accepted answer', async () => {
    const accepted = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Use Dijkstra with a min-heap.',
      author: contributorMaya,
      isAccepted: true,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      answerCount: 1,
      acceptedAnswer: accepted,
    });

    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, [accepted], null),
    });

    renderAt(`/board/${BOARD_Q1_ID}`);

    expect(await screen.findByText('Use Dijkstra with a min-heap.')).toBeInTheDocument();
    expect(screen.getByText('Accepted answer')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Other answers' })).not.toBeInTheDocument();
    expect(screen.queryByText('No answers yet.')).not.toBeInTheDocument();
  });

  it('keeps "Other answers" heading when additional answers exist', async () => {
    const accepted = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'Accepted solution',
      author: contributorMaya,
      isAccepted: true,
    });
    const other = makeBoardAnswer({
      id: BOARD_A2_ID,
      body: 'Alternative solution',
      author: contributorSam,
      isAccepted: false,
    });
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      answerCount: 2,
      acceptedAnswer: accepted,
    });

    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, [accepted, other], null),
    });

    renderAt(`/board/${BOARD_Q1_ID}`);

    expect(await screen.findByText('Accepted solution')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Other answers' })).toBeInTheDocument();
    expect(screen.getByText('Alternative solution')).toBeInTheDocument();
  });

  it('keeps the normal empty state when there are no answers at all', async () => {
    const q = makeBoardQuestion({
      id: BOARD_Q1_ID,
      answerCount: 0,
      acceptedAnswer: null,
    });

    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(q, [], null),
    });

    renderAt(`/board/${BOARD_Q1_ID}`);

    expect(await screen.findByRole('heading', { name: 'Answers' })).toBeInTheDocument();
    expect(screen.getByText('No answers yet.')).toBeInTheDocument();
  });
});
