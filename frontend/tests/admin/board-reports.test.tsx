import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminReport } from '@nexus/contracts';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAdminRoutes, person, report } from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;
const list = '/api/admin/reports?status=open';
const page = (reports: AdminReport[], hasMore = false) => ({
  status: 200,
  body: { ok: true, reports, hasMore },
});

beforeAll(() => import('../../src/app/AdminPages'), 60_000);

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => {
  cleanup();
  stub.restore();
});

describe('Spec 047: Admin board reports', () => {
  it('shows Board question and Board answer kinds with exact hide warnings (no votes text)', async () => {
    const user = userEvent.setup();
    const boardQ = report({
      id: 'rep-bq',
      targetType: 'board_question',
      content: 'Reported board question text',
      contentState: 'visible',
      isAnonymous: false,
      reportedUser: person(2),
      room: null,
      group: null,
    });
    const boardA = report({
      id: 'rep-ba',
      targetType: 'board_answer',
      content: 'Reported board answer text',
      contentState: 'visible',
      isAnonymous: false,
      reportedUser: person(3),
      room: null,
      group: null,
    });

    stub.setRoute('GET', list, page([boardQ, boardA]));
    renderAt('/admin');

    const items = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Board question');
    expect(items[1]).toHaveTextContent('Board answer');

    // Hiding a board question says "Its answers are hidden with it." and NOT votes
    await user.click(within(items[0]).getByRole('button', { name: /Hide text/ }));
    const qDialog = await screen.findByRole('dialog');
    expect(within(qDialog).getByText('Its answers are hidden with it.')).toBeInTheDocument();
    expect(within(qDialog).queryByText(/votes/i)).not.toBeInTheDocument();
    await user.click(within(qDialog).getByRole('button', { name: 'Cancel' }));

    // Hiding a board answer says "If you restore it later, it is not the accepted one any more." and NOT votes
    await user.click(within(items[1]).getByRole('button', { name: /Hide text/ }));
    const aDialog = await screen.findByRole('dialog');
    expect(
      within(aDialog).getByText('If you restore it later, it is not the accepted one any more.'),
    ).toBeInTheDocument();
    expect(within(aDialog).queryByText(/votes/i)).not.toBeInTheDocument();
  });

  it('renders identical HTML for anonymous board questions from two different askers and never offers Suspend', async () => {
    const anonReportA = report({
      id: 'rep-anon-same',
      targetType: 'board_question',
      content: 'Same anonymous board question',
      contentState: 'visible',
      isAnonymous: true,
      reportedUser: null,
      room: null,
      group: null,
    });
    const anonReportB = report({
      id: 'rep-anon-same',
      targetType: 'board_question',
      content: 'Same anonymous board question',
      contentState: 'visible',
      isAnonymous: true,
      reportedUser: null,
      room: null,
      group: null,
    });

    stub.setRoute('GET', list, page([anonReportA]));
    const v1 = renderAt('/admin');
    const row1 = within(await screen.findByRole('list')).getAllByRole('listitem')[0];
    expect(row1).toHaveTextContent('Board question');
    expect(within(row1).queryByRole('button', { name: /Suspend/ })).not.toBeInTheDocument();
    const html1 = v1.container.innerHTML;
    cleanup();

    stub.setRoute('GET', list, page([anonReportB]));
    const v2 = renderAt('/admin');
    await screen.findByRole('list');
    const html2 = v2.container.innerHTML;
    cleanup();

    expect(html1.replace(/radix-[^"'\s]+/g, 'radix-id')).toBe(
      html2.replace(/radix-[^"'\s]+/g, 'radix-id'),
    );
  });
});
