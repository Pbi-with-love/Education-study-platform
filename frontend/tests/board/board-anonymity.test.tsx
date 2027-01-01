import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import {
  BOARD_A1_ID,
  BOARD_Q1_ID,
  BOARD_Q2_ID,
  boardTopics,
  contributorMaya,
  contributorMe,
  makeBoardAnswer,
  makeBoardDetail,
  makeBoardQuestion,
  makePublishableQuestion,
} from '../helpers/board';
import { createFakeSocket, type FakeSocket } from '../helpers/fake-socket';
import { emitNotificationNew, makeNotification } from '../helpers/notifications';

const sockets: FakeSocket[] = [];
vi.mock('socket.io-client', () => ({
  io: () => {
    const sock = createFakeSocket();
    sockets.push(sock);
    return sock;
  },
}));

const normalizeIds = (html: string) =>
  html
    .replace(/radix-[^"'\s]+/g, 'radix-id')
    .replace(/style="opacity:\s*[^"]+"/g, 'style="opacity: 1"');

describe('Spec 047: Board anonymity, privacy links, delete warning, and silent notifications', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    sockets.length = 0;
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

  it('renders identical HTML on /board and /board/:id for isMine true vs false (anonymous and named) when menus are closed', async () => {
    for (const isAnonymous of [true, false]) {
      const base = makeBoardQuestion({
        id: BOARD_Q1_ID,
        body: 'Exact same question body',
        isAnonymous,
        author: isAnonymous ? null : contributorMaya,
        answerCount: 1,
      });
      const ans = makeBoardAnswer({
        id: BOARD_A1_ID,
        body: 'Exact same answer body',
        author: contributorMaya,
        isMine: false,
      });

      // /board
      stub.setRoute('GET', '/api/board/questions', {
        status: 200,
        body: { ok: true, questions: [{ ...base, isMine: true }], nextCursor: null },
      });
      const v1 = renderAt('/board');
      await screen.findByText('Exact same question body');
      const boardHtmlMine = v1.container.innerHTML;
      cleanup();

      stub.setRoute('GET', '/api/board/questions', {
        status: 200,
        body: { ok: true, questions: [{ ...base, isMine: false }], nextCursor: null },
      });
      const v2 = renderAt('/board');
      await screen.findByText('Exact same question body');
      const boardHtmlOther = v2.container.innerHTML;
      cleanup();

      expect(normalizeIds(boardHtmlMine)).toBe(normalizeIds(boardHtmlOther));

      // /board/:id
      stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
        status: 200,
        body: makeBoardDetail({ ...base, isMine: true }, [ans]),
      });
      const d1 = renderAt(`/board/${BOARD_Q1_ID}`);
      await screen.findByText('Exact same answer body');
      const detailHtmlMine = d1.container.innerHTML;
      cleanup();

      stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
        status: 200,
        body: makeBoardDetail({ ...base, isMine: false }, [ans]),
      });
      const d2 = renderAt(`/board/${BOARD_Q1_ID}`);
      await screen.findByText('Exact same answer body');
      const detailHtmlOther = d2.container.innerHTML;
      cleanup();

      expect(normalizeIds(detailHtmlMine)).toBe(normalizeIds(detailHtmlOther));
    }
  });

  it('shows My questions link on session summary and My notes without calling GET /api/board/publishable', async () => {
    const expectedLine =
      'A question found no answer? After the session, the person who asked can put it on the board.';

    // Session summary
    renderAt('/sessions/session-1/summary');
    expect(await screen.findByText(expectedLine)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My questions' })).toHaveAttribute('href', '/board/mine');
    expect(stub.calls.filter((c) => c.path.includes('/api/board/publishable'))).toHaveLength(0);
    cleanup();

    // My notes
    renderAt('/notes');
    expect(await screen.findByText(expectedLine)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My questions' })).toHaveAttribute('href', '/board/mine');
    expect(stub.calls.filter((c) => c.path.includes('/api/board/publishable'))).toHaveLength(0);
    cleanup();

    // Only /board/mine requests /api/board/publishable
    renderAt('/board/mine');
    await screen.findByText('Only you see this page.');
    await waitFor(() =>
      expect(stub.calls.filter((c) => c.path === '/api/board/publishable').length).toBeGreaterThan(0),
    );
  });

  it('shows board retention sentence in Delete account dialog', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'Questions and answers on the board stay too, without your name. Withdraw or delete them first if you want them gone.',
      ),
    ).toBeInTheDocument();
  });

  it('never leaks question text or "your question" into title, URL, storages, or console across publish/answer/accept/withdraw', async () => {
    const user = userEvent.setup();
    const secretText = 'SUPER_SECRET_ANON_QUESTION_98765';
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const pub = makePublishableQuestion({
      questionId: BOARD_Q2_ID,
      body: secretText,
      isAnonymous: true,
    });
    const published = makeBoardQuestion({
      id: BOARD_Q1_ID,
      body: secretText,
      isAnonymous: true,
      author: null,
      isMine: true,
    });
    const myAns = makeBoardAnswer({
      id: BOARD_A1_ID,
      body: 'My own answer',
      author: contributorMe,
      isMine: true,
    });

    let detailState = makeBoardDetail(published, []);
    stub.setRoute('GET', '/api/board/publishable', { status: 200, body: { ok: true, questions: [pub] } });
    stub.setRoute('POST', '/api/board/questions', { status: 201, body: { ok: true, question: published } });
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, () => ({
      status: 200,
      body: detailState,
    }));
    stub.setRoute('POST', `/api/board/questions/${BOARD_Q1_ID}/answers`, () => {
      detailState = makeBoardDetail({ ...published, answerCount: 1 }, [myAns]);
      return { status: 201, body: { ok: true, answer: myAns } };
    });
    stub.setRoute('PUT', `/api/board/questions/${BOARD_Q1_ID}/accepted`, () => {
      const acceptedAns = { ...myAns, isAccepted: true };
      const acceptedQ = { ...published, answerCount: 1, acceptedAnswer: acceptedAns };
      detailState = makeBoardDetail(acceptedQ, [acceptedAns]);
      return { status: 200, body: { ok: true, question: acceptedQ } };
    });
    stub.setRoute('DELETE', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: { ok: true },
    });

    // Publish
    renderAt('/board/mine');
    await user.click(await screen.findByRole('button', { name: 'Put on the board' }));
    await user.click(await screen.findByRole('button', { name: 'Publish anonymously' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    cleanup();

    // Answer, accept, withdraw
    renderAt(`/board/${BOARD_Q1_ID}`);
    const textarea = await screen.findByRole('textbox', { name: /your answer/i });
    await user.type(textarea, 'My own answer');
    await user.click(screen.getByRole('button', { name: /post answer/i }));
    await screen.findByText('My own answer');

    await user.click(
      screen.getByRole('button', { name: `Options for the answer by ${contributorMe.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Accept answer' }));
    await screen.findByText('Accepted answer');

    await user.click(screen.getByRole('button', { name: 'Options for this question' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Withdraw question' }));
    await user.click(screen.getByRole('button', { name: 'Withdraw question' }));
    await waitFor(() => expect(window.location.pathname).toBe('/board'));

    const allLeaks = [
      document.title,
      window.location.href,
      JSON.stringify(localStorage),
      JSON.stringify(sessionStorage),
      ...logSpy.mock.calls.flat().map(String),
      ...infoSpy.mock.calls.flat().map(String),
      ...warnSpy.mock.calls.flat().map(String),
      ...errorSpy.mock.calls.flat().map(String),
    ].join('\n');

    expect(allLeaks).not.toContain(secretText);
    expect(allLeaks.toLowerCase()).not.toContain('your question');
  });

  it('delivers board_question_answered silently (no toast, no Something new for you) and links to /board/:id', async () => {
    const user = userEvent.setup();
    const customSpy = vi.spyOn(toast, 'custom');
    const toastSpy = vi.spyOn(toast, 'message');
    const notif = makeNotification({
      id: 'notif-board-1',
      type: 'board_question_answered',
      actor: {
        userId: contributorMaya.userId!,
        username: 'maya',
        displayName: contributorMaya.displayName,
        avatarUrl: null,
      },
      room: null,
      group: null,
      boardQuestionId: BOARD_Q1_ID,
    });

    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [notif], hasMore: false, unread: 1 },
    });

    renderAt('/explore');
    await screen.findByText('Explore the Network');
    const live = await waitFor(() => {
      const socket = sockets[sockets.length - 1];
      expect(socket?.listenerCount('notification:new')).toBeGreaterThan(0);
      return socket;
    });
    live.connect();

    await emitNotificationNew(live, notif, 1);

    const bell = await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(bell).toBeInTheDocument();
    expect(customSpy).not.toHaveBeenCalled();
    expect(toastSpy).not.toHaveBeenCalled();
    expect(screen.queryByText('Something new for you.')).not.toBeInTheDocument();

    await user.click(bell);
    const link = await screen.findByRole('link', {
      name: new RegExp(`${contributorMaya.displayName} answered your question on the board\\.`),
    });
    expect(link).toHaveAttribute('href', `/board/${BOARD_Q1_ID}`);
  });
});
