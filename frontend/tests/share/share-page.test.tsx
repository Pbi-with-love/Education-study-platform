import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { Share } from '@nexus/contracts';
import { renderAt } from '../helpers/app';
import { installFetchStub, type StubResponse } from '../helpers/fetch-stub';
import { setAccessToken } from '../../src/lib/http';

const socket = vi.hoisted(() => vi.fn());
vi.mock('socket.io-client', () => ({ io: socket }));

const sample: Share = {
  name: '<img onerror> **x**',
  badges: [{ name: 'Goal Getter', rarity: 'rare', description: 'Reached a goal' }],
  studyMinutes: 725, focusMinutes: 480, streakDays: 7, asOf: '2026-12-24',
};
let stub: ReturnType<typeof installFetchStub>;
afterEach(() => {
  stub.restore();
  setAccessToken(null);
  focusManager.setFocused(undefined);
  socket.mockClear();
});

function checkHead() {
  expect(document.head.querySelector('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow');
  expect(document.head.querySelector('meta[name=referrer]')).toHaveAttribute('content', 'no-referrer');
}

it.each([null, 'existing-token'])('uses a single anonymous request and plain text with token %s', async token => {
  stub = installFetchStub({ 'GET /api/shares/code': { body: { ok: true, share: sample } } });
  setAccessToken(token);
  renderAt('/share/code');
  expect(screen.getByText('Loading...')).toBeVisible();
  checkHead();
  const heading = await screen.findByRole('heading', { name: '<img onerror> **x** on Nexus' });
  expect(heading.querySelector('img')).toBeNull();
  expect(screen.getByText('Goal Getter')).toBeVisible();
  expect(screen.getByText('12 h 5 min')).toBeVisible();
  expect(screen.getByText('8 h')).toBeVisible();
  expect(screen.getByText('7 days')).toBeVisible();
  expect(screen.getByText('As of 24 Dec 2026. Measured by Nexus in study rooms.')).toBeVisible();
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'What is Nexus?' })).toHaveAttribute('href', '/');
  expect(stub.calls.map(({ method, path, headers }) => [method, path, headers.authorization])).toEqual([['GET', '/api/shares/code', undefined]]);
  expect(stub.fetchMock.mock.calls[0][1]?.credentials).toBe('omit');
  expect(socket).not.toHaveBeenCalled();
  checkHead();
});

it('hides null fields, and erases the prior result on a visible-tab refusal', async () => {
  stub = installFetchStub();
  stub.setRoute('GET', '/api/shares/code',
    { body: { share: { ...sample, name: null, studyMinutes: null, focusMinutes: null, streakDays: null } } },
    { status: 404, body: { code: 'SHARE_NOT_FOUND' } });
  renderAt('/share/code');
  expect(await screen.findByRole('heading', { name: 'A learner on Nexus' })).toBeVisible();
  expect(screen.queryByText(/study time|focus time|streak/i)).toBeNull();
  act(() => focusManager.setFocused(false));
  act(() => focusManager.setFocused(true));
  expect(await screen.findByText('This link does not work.')).toBeVisible();
  expect(screen.queryByText('Goal Getter')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(stub.calls).toHaveLength(2);
  checkHead();
});

it('makes unknown, malformed and revoked links indistinguishable and removes meta on leaving', async () => {
  stub = installFetchStub();
  const outputs: string[] = [];
  for (const code of ['unknown', 'abc', 'revoked']) {
    stub.setRoute('GET', `/api/shares/${code}`, { status: 404, body: { code: 'SHARE_NOT_FOUND', message: code } });
    const view = renderAt(`/share/${code}`);
    await screen.findByText('This link does not work.');
    checkHead();
    outputs.push(screen.getByRole('main').innerHTML);
    view.unmount();
  }
  expect(outputs).toHaveLength(3);
  expect(new Set(outputs).size).toBe(1);
  renderAt('/');
  expect(document.head.querySelector('meta[name=robots], meta[name=referrer]')).toBeNull();
});

it('offers a retry for rate limits and uses the generic copy for other errors', async () => {
  stub = installFetchStub();
  stub.setRoute('GET', '/api/shares/code',
    { status: 429, body: { code: 'RATE_LIMITED' } },
    { status: 500, body: { code: 'SUSPENDED', message: 'private' } });
  renderAt('/share/code');
  expect(await screen.findByText('Too many requests. Wait a minute and try again.')).toBeVisible();
  checkHead();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.getByText('Could not load this.')).toBeVisible());
  expect(screen.queryByText(/private|suspended/i)).toBeNull();
  checkHead();
});

it('keeps focus on Try again during a first-load retry', async () => {
  stub = installFetchStub();
  let answer!: (result: StubResponse) => void;
  stub.setRoute('GET', '/api/shares/code',
    { status: 500, body: {} },
    () => new Promise(resolve => { answer = resolve; }));
  renderAt('/share/code');
  const retry = await screen.findByRole('button', { name: 'Try again' });
  retry.focus();
  fireEvent.click(retry);
  expect(await screen.findByText('Loading...')).toBeVisible();
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(retry);
  expect(stub.calls).toHaveLength(2);
  await act(async () => answer({ status: 500, body: {} }));
  expect(await screen.findByRole('button', { name: 'Try again' })).toBe(retry);
  expect(retry).toHaveFocus();
});
