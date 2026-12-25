import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import { held, ok, refuse } from '../helpers/groups-app';
import { fixtureRankingOff } from '../helpers/social';

const url = '/api/social/ranking';
const label = 'Ranking among friends';
const on = { ...fixtureRankingOff.ranking, on: true, me: { minutes: 0, place: null } };
let api: ReturnType<typeof installAppStub>;
beforeEach(() => { api = installAppStub(); });
afterEach(() => {
  focusManager.setFocused(undefined);
  api.restore();
});

it('loads and fails independently, without a switch position before an answer', async () => {
  const ranking = held(refuse(500, 'INTERNAL'));
  api.setRoute('GET', url, () => ranking.promise, ok(fixtureRankingOff));
  renderAt('/settings#sharing');
  const section = within((await screen.findByRole('heading', { name: 'What I share' })).closest('section')!);
  expect(await section.findByRole('switch', { name: 'Suggest me to others' })).toBeInTheDocument();
  expect(section.queryByRole('switch', { name: label })).toBeNull();
  await ranking.release();
  expect(await section.findByText(/Could not load this/)).toBeInTheDocument();
  expect(section.getAllByRole('switch')).toHaveLength(5);
  fireEvent.click(section.getByRole('button', { name: 'Try again' }));
  expect(await section.findByRole('switch', { name: label })).toHaveAttribute('aria-checked', 'false');
});

it('uses only the server value, sends one request and rejects an older load', async () => {
  const older = held(ok(fixtureRankingOff));
  const readAfterWrite = held(ok({ ranking: on }));
  const saved = held(ok({ on: true }));
  api.setRoute('GET', url, ok(fixtureRankingOff), () => older.promise, () => readAfterWrite.promise);
  api.setRoute('PUT', url, () => saved.promise);
  renderAt('/settings#sharing');
  const toggle = await screen.findByRole('switch', { name: label });
  await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); });
  await waitFor(() => expect(api.calls.filter((call) => call.method === 'GET' && call.path === url)).toHaveLength(2));
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-busy', 'true');
  expect(toggle).toBeDisabled();
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  const write = api.calls.filter((call) => call.method === 'PUT');
  expect(write.map((call) => [call.path, call.jsonBody])).toEqual([[url, { on: true }]]);
  await saved.release();
  await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
  await older.release();
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  await readAfterWrite.release();
  const sharing = within(toggle.closest('section')!);
  for (const other of sharing.getAllByRole('switch').filter((element) => element !== toggle)) {
    expect(other).toHaveAttribute('aria-checked', 'false');
  }
});

it('keeps the previous answer on refusal and reloads the switch', async () => {
  api.setRoute('GET', url, ok({ ranking: on }));
  api.setRoute('PUT', url, refuse(400, 'INVALID_INPUT'));
  renderAt('/settings#sharing');
  const toggle = await screen.findByRole('switch', { name: label });
  fireEvent.click(toggle);
  await waitFor(() => expect(api.calls.filter((call) => call.method === 'GET' && call.path === url)).toHaveLength(2));
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});
