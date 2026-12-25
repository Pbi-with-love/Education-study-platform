import type { GroupChallenge } from '@nexus/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../src/lib/queryClient';
import { makeGroup } from '../helpers/groups';
import { GROUP_ID, calls, held, installGroupsApp, ok, refuse, renderPath } from '../helpers/groups-app';

const query = createQueryClient();
vi.mock('../../src/lib/queryClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/queryClient')>();
  return { ...actual, createQueryClient: vi.fn(actual.createQueryClient) };
});

const at = `/api/groups/${GROUP_ID}/challenge`;
const path = `/groups/${GROUP_ID}?tab=about`;
const code = 'partner-code-49321';
const partner = { name: 'Other group', icon: 'book', color: 'blue' } as const;
const startsAt = '2026-12-21T18:30:00Z';
const challenge: GroupChallenge = {
  startsAt, endsAt: '2026-12-28T18:30:00Z', asOf: startsAt, state: 'running',
  ourMinutesNow: 0, outcome: null, us: { minutes: 0 }, them: { ...partner, minutes: 0 },
};

let app: ReturnType<typeof installGroupsApp>;
afterEach(() => {
  app.api.restore();
  query.clear();
  vi.restoreAllMocks();
});

async function open(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: label }));
  return within(screen.getByRole('dialog'));
}

it('makes one code for two clicks, copies it, and withdraws it', async () => {
  app = installGroupsApp();
  const link = { code: 'our-code', expiresAt: '2026-12-27T18:30:00Z' };
  const make = held(ok({ link }, 201));
  app.api.setRoute('POST', `${at}/link`, () => {
    app.server.link = link;
    return make.promise;
  });
  app.api.setRoute('DELETE', `${at}/link`, () => {
    app.server.link = null;
    return ok();
  });
  const clipboard = vi.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboard },
  });
  try {
    await renderPath(path);
    const dialog = await open('Invite a group');
    expect(dialog.getByText(/pass on yourself/)).toBeInTheDocument();
    expect(calls(app, 'POST', `${at}/link`)).toHaveLength(0);
    const button = dialog.getByRole('button', { name: 'Make a code' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(calls(app, 'POST', `${at}/link`)).toHaveLength(1);
    await make.release();
    const copy = await dialog.findByRole('button', { name: 'Copy code' });
    await waitFor(() => expect(copy).toHaveFocus());
    fireEvent.click(copy);
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(link.code));
    fireEvent.click(dialog.getByRole('button', { name: 'Withdraw' }));
    expect(await dialog.findByText('Code withdrawn.')).toBeInTheDocument();
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Make a code' })).toHaveFocus());
    expect(dialog.queryByDisplayValue(link.code)).toBeNull();
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});

it('previews a trimmed code, preserves it on refusal and starts only on confirmation', async () => {
  vi.mocked(createQueryClient).mockReturnValueOnce(query);
  app = installGroupsApp();
  app.api.setRoute('GET', `${at}/preview?code=${code}`, ok({ from: partner }));
  app.api.setRoute('POST', `${at}/accept`, refuse(403, 'CHALLENGE_INVALID'), () => {
    app.server.challenge = challenge;
    return ok({ challenge }, 201);
  });
  const log = vi.spyOn(console, 'log');
  const error = vi.spyOn(console, 'error');
  const warn = vi.spyOn(console, 'warn');
  await renderPath(path);
  const dialog = await open('I have a code');
  const check = () => fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
  const start = () => fireEvent.click(dialog.getByRole('button', { name: 'Start challenge' }));
  fireEvent.change(dialog.getByLabelText('Challenge code'), { target: { value: `  ${code}  ` } });
  check();
  const preview = await dialog.findByText('Other group would like a challenge with DSA Club.');
  await waitFor(() => expect(preview).toHaveFocus());
  const cached = query.getQueryCache().getAll();
  expect(cached.some((entry) => entry.state.data !== undefined)).toBe(true);
  expect(JSON.stringify(cached.map((entry) => entry.state.data))).not.toContain(code);
  expect(calls(app, 'POST', `${at}/accept`)).toHaveLength(0);
  start();
  expect(await dialog.findByText('This code does not work. Ask the other group for a new one.')).toBeInTheDocument();
  expect(dialog.getByLabelText('Challenge code')).toHaveValue(code);
  await waitFor(() => expect(dialog.getByLabelText('Challenge code')).toHaveFocus());
  check();
  await dialog.findByRole('button', { name: 'Start challenge' });
  start();
  expect(await screen.findByText('Challenge started.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Challenge' })).toHaveFocus());
  expect(calls(app, 'POST', `${at}/accept`).map((call) => call.jsonBody)).toEqual([{ code }, { code }]);
  expect(window.location.href).not.toContain(code);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(code);
  const finalCache = query.getQueryCache().getAll();
  expect(JSON.stringify(finalCache.map((entry) => entry.queryKey))).not.toContain(code);
  expect(JSON.stringify(finalCache.map((entry) => entry.state.data))).not.toContain(code);
  for (const method of [log, error, warn]) {
    expect(method.mock.calls.flat().map(String).join(' ')).not.toContain(code);
  }
});

it('lets the owner decline the preview or confirm an early stop', async () => {
  vi.mocked(createQueryClient).mockReturnValueOnce(query);
  app = installGroupsApp();
  app.api.setRoute('GET', `${at}/preview?code=${code}`, ok({ from: partner }));
  app.api.setRoute('POST', `${at}/accept`, () => {
    app.server.challenge = challenge;
    return ok({ challenge }, 201);
  });
  app.api.setRoute('POST', `${at}/stop`, () => {
    app.server.challenge = { ...challenge, state: 'stopped', ourMinutesNow: null };
    return ok({ challenge: app.server.challenge });
  });
  await renderPath(path);
  for (const action of ['Not now', 'Start challenge']) {
    const dialog = await open('I have a code');
    fireEvent.change(dialog.getByLabelText('Challenge code'), { target: { value: code } });
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await dialog.findByRole('button', { name: action }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls(app, 'POST', `${at}/accept`)).toHaveLength(action === 'Not now' ? 0 : 1);
  }
  const dialog = await open('Stop challenge');
  expect(dialog.getByText('It ends now for both groups, without a result. This cannot be undone.')).toBeInTheDocument();
  expect(calls(app, 'POST', `${at}/stop`)).toHaveLength(0);
  fireEvent.click(dialog.getByRole('button', { name: 'Stop challenge' }));
  expect(await screen.findByText('Challenge stopped.')).toBeInTheDocument();
  expect(screen.getByText(/stopped early, so there is no result/)).toBeInTheDocument();
  const status = screen.getByText('Challenge stopped.');
  app.server.challenge = { ...challenge, state: 'ended', outcome: 'won', ourMinutesNow: null };
  await act(() => query.invalidateQueries({ queryKey: ['groups', GROUP_ID, 'challenge'] }));
  expect(await screen.findByText(/Your group had more/)).toBeInTheDocument();
  expect(status).toBeInTheDocument();
  expect(status).toBeEmptyDOMElement();
});

it('retries a failed code reload without replacing the code already made', async () => {
  app = installGroupsApp();
  const link = { code: 'already-made', expiresAt: '2026-12-27T18:30:00Z' };
  const failed = held(refuse(500, 'INTERNAL'));
  app.api.setRoute('GET', at, ok({ challenge: null, link: null }), () => failed.promise, () =>
    ok({ challenge: null, link: app.server.link }),
  );
  app.api.setRoute('POST', `${at}/link`, () => {
    app.server.link = link;
    return ok({ link }, 201);
  });
  await renderPath(path);
  const dialog = await open('Invite a group');
  fireEvent.click(dialog.getByRole('button', { name: 'Make a code' }));
  await waitFor(() => expect(calls(app, 'GET', at)).toHaveLength(2));
  await failed.release();
  expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load this.');
  expect(dialog.queryByRole('button', { name: 'Make a code' })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Try again' }));
  expect(await dialog.findByLabelText('Code to share')).toHaveValue(link.code);
  expect(dialog.queryByRole('alert')).toBeNull();
  expect(calls(app, 'POST', `${at}/link`)).toHaveLength(1);
});

it('closes the code dialog after the owner loses their role', async () => {
  vi.mocked(createQueryClient).mockReturnValueOnce(query);
  app = installGroupsApp();
  await renderPath(path);
  const dialog = await open('I have a code');
  fireEvent.change(dialog.getByLabelText('Challenge code'), { target: { value: code } });
  app.server.group = makeGroup('moderator');
  await act(() => query.invalidateQueries({ queryKey: ['groups', GROUP_ID], exact: true }));
  expect(await screen.findByText('Your role in this group has changed.')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'I have a code' })).toBeNull();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Challenge' })).toHaveFocus());
});

it('reports when the challenge has already ended by the time stop is confirmed', async () => {
  app = installGroupsApp({ challenge });
  app.api.setRoute('POST', `${at}/stop`, () => {
    app.server.challenge = { ...challenge, state: 'ended', outcome: 'tie', ourMinutesNow: null };
    return refuse(409, 'INVALID_STATE');
  });
  await renderPath(path);
  const dialog = await open('Stop challenge');
  fireEvent.click(dialog.getByRole('button', { name: 'Stop challenge' }));
  expect(await screen.findByText('This challenge is over.')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Challenge stopped.')).toBeNull();
  expect(screen.getByText(/Neither group completed a timer together/)).toBeInTheDocument();
  expect(calls(app, 'POST', `${at}/stop`)).toHaveLength(1);
});

it.each([
  ['INVALID_TARGET', 403, "This is your own group's code. Give it to another group."],
  ['CHALLENGE_RUNNING', 409, 'Your group is in a challenge already.'],
] as const)('shows the %s refusal and keeps the submitted code', async (error, status, message) => {
  app = installGroupsApp();
  app.api.setRoute('GET', `${at}/preview?code=${code}`, refuse(status, error));
  await renderPath(path);
  const dialog = await open('I have a code');
  fireEvent.change(dialog.getByLabelText('Challenge code'), { target: { value: code } });
  fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent(message);
  expect(dialog.getByLabelText('Challenge code')).toHaveValue(code);
  expect(dialog.queryByRole('button', { name: 'Start challenge' })).toBeNull();
  expect(calls(app, 'POST', `${at}/accept`)).toHaveLength(0);
});

it('selects the code for manual copying when the browser refuses clipboard access', async () => {
  const link = { code: 'copy-by-hand', expiresAt: '2026-12-27T18:30:00Z' };
  app = installGroupsApp({ link });
  const clipboard = vi.fn().mockRejectedValue(new Error('Clipboard unavailable'));
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboard },
  });
  try {
    await renderPath(path);
    const dialog = await open('Invite a group');
    fireEvent.click(dialog.getByRole('button', { name: 'Copy code' }));
    expect(await dialog.findByText(/Press (Command|Ctrl)\+C to copy/)).toBeInTheDocument();
    const field = dialog.getByLabelText<HTMLInputElement>('Code to share');
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(link.code.length);
    expect(clipboard).toHaveBeenCalledWith(link.code);
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
