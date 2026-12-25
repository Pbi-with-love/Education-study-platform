import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminReport } from '@nexus/contracts';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminPerson, installAdminRoutes, person, report } from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;
const list = '/api/admin/reports?status=open';
const page = (reports: AdminReport[], hasMore = false) => ({ status: 200, body: { ok: true, reports, hasMore } });
const refusal = (status: number, code: string) => ({ status, body: { ok: false, code } });
const done = { status: 200, body: { ok: true, report: report() } };
const listCalls = () => stub.calls.filter((call) => call.method === 'GET' && call.path.startsWith('/api/admin/reports'));
const sent = (path: string) => stub.calls.find((call) => call.path === path && call.method !== 'GET')?.jsonBody;

// The lazy chunk is compiled once here: under load it would outlast the first wait.
beforeAll(() => import('../../src/app/AdminPages'), 60_000);

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => {
  stub.restore();
  vi.useRealTimers();
});

const rows = async () => within(await screen.findByRole('list')).getAllByRole('listitem');

async function openWith(reports: AdminReport[] = [report()], after: AdminReport[] = []) {
  stub.setRoute('GET', list, page(reports), page(after));
  const user = userEvent.setup();
  const view = renderAt('/admin');
  await screen.findByRole('list');
  return { user, view };
}

async function fill(user: ReturnType<typeof userEvent.setup>, confirm: string, text = 'Because', label = 'Reason') {
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByRole('textbox', { name: label }), text);
  await user.click(within(dialog).getByRole('button', { name: confirm }));
}

describe('the list', () => {
  it('always says what is not shown, and shows everything about a report', async () => {
    await openWith([
      report({ group: { id: 'group-1', name: 'Night owls' } }),
      report({
        id: 'report-2',
        targetType: 'user',
        content: null,
        contentState: null,
        reportedUser: null,
        room: { ...report().room!, status: 'archived', visibility: 'public' },
      }),
    ]);
    expect(screen.getByText('Reports about you are not shown here. Nobody sees who sent a report.')).toBeInTheDocument();
    const [first, second] = await rows();
    for (const text of ['Message', 'Still visible', 'The text when it was reported', 'Buy my course now', 'Reason: Spam', 'Person 2', 'DSA - Graph Sprint', 'Private', 'Night owls', '20 Dec 2026']) {
      expect(first).toHaveTextContent(text);
    }
    expect(first).not.toHaveTextContent('Closed');
    expect(within(first).getByRole('link')).toHaveAttribute('href', '/rooms/dsa-graph-sprint');
    expect(second).toHaveTextContent('Person');
    expect(second).toHaveTextContent('Deleted account');
    expect(second).toHaveTextContent('Closed');
    expect(second).not.toHaveTextContent('Private');
    expect(second).not.toHaveTextContent('The text when it was reported');
    expect(within(second).queryByRole('link')).not.toBeInTheDocument();
    expect(within(second).queryByRole('button', { name: /Close room|Suspend/ })).not.toBeInTheDocument();
  });

  it('shows who handled a report, when, and the note', async () => {
    stub.setRoute('GET', '/api/admin/reports?status=resolved', page([
      report({ status: 'resolved', handledBy: adminPerson, handledAt: '2026-12-21T09:00:00.000Z', note: 'Warned them', contentState: 'hidden' }),
    ]));
    renderAt('/admin?status=resolved');
    const [row] = await rows();
    for (const text of ['Hidden by an admin', 'Handled by', 'Alex Rivera', '21 Dec 2026', 'Warned them']) {
      expect(row).toHaveTextContent(text);
    }
    expect(within(row).queryByRole('button', { name: /^Resolve|^Dismiss/ })).not.toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /^Restore text/ })).toBeInTheDocument();
  });

  it('keeps the choice in the address, over F5 and Back', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/reports?status=resolved', page([]));
    stub.setRoute('GET', '/api/admin/reports?status=dismissed', page([]));
    const view = renderAt('/admin');
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Resolved' }));
    expect(await screen.findByText('No resolved reports.')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Dismissed' }));
    expect(await screen.findByText('No dismissed reports.')).toBeInTheDocument();
    await act(async () => window.history.back());
    expect(await screen.findByText('No resolved reports.')).toBeInTheDocument();
    view.unmount();
    renderAt(`/admin${window.location.search}`);
    expect(await screen.findByRole('tab', { name: 'Resolved' })).toHaveAttribute('aria-selected', 'true');
  });

  it('loads more, and shows a repeated id once', async () => {
    stub.setRoute('GET', list, page([report({ id: 'a' }), report({ id: 'b' })], true));
    stub.setRoute('GET', `${list}&before=b`, page([report({ id: 'b' }), report({ id: 'c' })]));
    const user = userEvent.setup();
    renderAt('/admin');
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    await vi.waitFor(async () => expect(await rows()).toHaveLength(3));
  });

  it('starts again from the top when the report behind "Load more" is gone', async () => {
    stub.setRoute('GET', list, page([report({ id: 'a' })], true), page([report({ id: 'z', content: 'Fresh top' })]));
    stub.setRoute('GET', `${list}&before=a`, refusal(404, 'REPORT_NOT_FOUND'));
    const user = userEvent.setup();
    renderAt('/admin');
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Fresh top')).toBeInTheDocument();
    expect(await rows()).toHaveLength(1);
  });

  it('has its own failed state', async () => {
    stub.setRoute('GET', list, refusal(500, 'INTERNAL'), page([]));
    const user = userEvent.setup();
    renderAt('/admin');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  });

  it('folds a long text', async () => {
    const { user } = await openWith([report({ content: 'x'.repeat(401) })]);
    const more = screen.getByRole('button', { name: 'Show more' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('anonymous questions', () => {
  const anonymous = (asker: number) =>
    report({ targetType: 'question', content: 'Why?', isAnonymous: true, reportedUser: person(asker) });

  it('look the same whoever asked, and offer no suspension', async () => {
    const html: string[] = [];
    for (const asker of [2, 3]) {
      const { view } = await openWith([anonymous(asker)]);
      html.push((await rows())[0].innerHTML);
      expect(screen.getByRole('listitem')).toHaveTextContent('Anonymous question. The person who asked is not shown, to admins either.');
      expect(screen.queryByRole('button', { name: /Suspend/ })).not.toBeInTheDocument();
      expect(screen.queryByText(`Person ${asker}`)).not.toBeInTheDocument();
      view.unmount();
    }
    expect(html[0]).toBe(html[1]);
  });
});

describe('commands', () => {
  it.each([
    ['Resolve', 'Resolve report: Buy my course now', 'Resolve this report?', 'resolved', 'Report resolved.'],
    ['Dismiss', 'Dismiss report: Buy my course now', 'Dismiss this report?', 'dismissed', 'Report dismissed.'],
  ])('%s: note, request, status', async (confirm, opener, title, status, toast) => {
    const { user } = await openWith();
    stub.setRoute('PATCH', '/api/admin/reports/report-1', done);
    await user.click(screen.getByRole('button', { name: opener }));
    const dialog = screen.getByRole('dialog', { name: title });
    expect(dialog).toHaveTextContent('This is final. The text stays as it is.');
    expect(dialog).toHaveTextContent('Buy my course now');
    await fill(user, confirm, 'Handled', 'Note');
    expect(await screen.findByText(toast)).toBeInTheDocument();
    expect(sent('/api/admin/reports/report-1')).toEqual({ status, note: 'Handled' });
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  });

  it.each([
    ['message', 'visible', 'Hide text', 'Hide this text?', true, 'The text is hidden.'],
    ['question', 'visible', 'Hide text', 'Hide this text?', true, 'The text is hidden.'],
    ['message', 'hidden', 'Restore text', 'Restore this text?', false, 'The text is back.'],
  ] as const)('%s %s: %s', async (targetType, contentState, confirm, title, hidden, toast) => {
    const { user } = await openWith([report({ targetType, contentState })]);
    stub.setRoute('PUT', '/api/admin/reports/report-1/content', done);
    await user.click(screen.getByRole('button', { name: `${confirm}: Buy my course now` }));
    const dialog = screen.getByRole('dialog', { name: title });
    const extra = hidden ? 'For everyone it looks deleted. Nobody is told who did it.' : 'It is back for everyone the next time they load it.';
    expect(dialog).toHaveTextContent(extra);
    const warning = 'If you restore it later, its votes, its accepted answer and the links to its answers are gone.';
    expect(dialog.textContent?.includes(warning)).toBe(hidden && targetType === 'question');
    await fill(user, confirm);
    expect(await screen.findByText(toast)).toBeInTheDocument();
    expect(sent('/api/admin/reports/report-1/content')).toEqual({ hidden, reason: 'Because' });
  });

  it('suspends the reported person for 7 days, with the report id', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-25T12:00:00.000Z') });
    const { user } = await openWith();
    stub.setRoute('PUT', '/api/admin/users/user-2/suspension', { status: 200, body: { ok: true } });
    await user.click(screen.getByRole('button', { name: 'Suspend person: Person 2' }));
    const dialog = screen.getByRole('dialog', { name: 'Suspend Person 2?' });
    expect(dialog).toHaveTextContent('They are logged out everywhere at once and see the end date, not your reason.');
    expect(within(dialog).getByRole('radio', { name: '7 days' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: '7 days' })).toHaveFocus();
    await fill(user, 'Suspend');
    expect(await screen.findByText('Person 2 is suspended.')).toBeInTheDocument();
    const body = sent('/api/admin/users/user-2/suspension') as { until: string; reason: string; reportId: string };
    expect(body.until.slice(0, 13)).toBe('2027-01-01T12');
    expect(body).toMatchObject({ reason: 'Because', reportId: 'report-1' });
  });

  it('closes the reported room, and has a link to look into it', async () => {
    const { user } = await openWith();
    stub.setRoute('POST', '/api/admin/rooms/room-1/close', { status: 200, body: { ok: true } });
    expect(screen.getByRole('link', { name: 'Look into the room: DSA - Graph Sprint' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close room DSA - Graph Sprint' }));
    await fill(user, 'Close room');
    expect(await screen.findByText('The room is closed.')).toBeInTheDocument();
    expect(sent('/api/admin/rooms/room-1/close')).toEqual({ reason: 'Because' });
  });

  it('sends nothing for an empty or too long note, and once for two clicks', async () => {
    const { user } = await openWith();
    stub.setRoute('PATCH', '/api/admin/reports/report-1', done);
    await user.click(screen.getByRole('button', { name: /^Resolve report/ }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write a reason.');
    await user.click(within(dialog).getByRole('textbox'));
    await user.paste('x'.repeat(501));
    await user.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Use at most 500 characters.');
    expect(sent('/api/admin/reports/report-1')).toBeUndefined();
    await user.clear(within(dialog).getByRole('textbox'));
    await user.paste('ok');
    await user.dblClick(within(dialog).getByRole('button', { name: 'Resolve' }));
    expect(await screen.findByText('Report resolved.')).toBeInTheDocument();
    expect(stub.calls.filter((call) => call.method === 'PATCH')).toHaveLength(1);
  });

  it.each([
    ['REPORT_HANDLED', 409, 'Another admin has already handled this report.'],
    ['REPORT_NOT_FOUND', 404, 'This report is no longer there.'],
  ])('%s closes the dialog and loads the list again', async (code, status, text) => {
    const { user } = await openWith();
    stub.setRoute('PATCH', '/api/admin/reports/report-1', refusal(status, code));
    await user.click(screen.getByRole('button', { name: /^Dismiss report/ }));
    await fill(user, 'Dismiss', 'x', 'Note');
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
    expect(listCalls()).toHaveLength(2);
  });

  it('says that a text is deleted meanwhile, and loads again', async () => {
    const { user } = await openWith();
    stub.setRoute('PUT', '/api/admin/reports/report-1/content', refusal(404, 'MESSAGE_NOT_FOUND'));
    await user.click(screen.getByRole('button', { name: /^Hide text/ }));
    await fill(user, 'Hide text');
    expect(await screen.findByText('This text has been deleted.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(listCalls()).toHaveLength(2);
  });

  it.each([
    [refusal(500, 'INTERNAL'), 'Something went wrong on our side.'],
    [refusal(429, 'RATE_LIMITED'), 'Too many tries.'],
  ])('keeps the dialog and the note after another refusal', async (answer, text) => {
    const { user } = await openWith();
    stub.setRoute('PATCH', '/api/admin/reports/report-1', answer);
    await user.click(screen.getByRole('button', { name: /^Resolve report/ }));
    await fill(user, 'Resolve', 'Kept', 'Note');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveValue('Kept');
  });

  it('refuses to suspend an admin with the words of the spec', async () => {
    const { user } = await openWith();
    stub.setRoute('PUT', '/api/admin/users/user-2/suspension', refusal(403, 'INVALID_TARGET'));
    await user.click(screen.getByRole('button', { name: 'Suspend person: Person 2' }));
    await fill(user, 'Suspend');
    expect(await screen.findByRole('alert')).toHaveTextContent("Admins can't be suspended. Take the role away first.");
  });
});
