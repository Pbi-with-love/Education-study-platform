import React from 'react';
import { MemoryRouter } from 'react-router';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import Profile from '../../src/pages/Profile';
import { installAppStub, renderAt } from '../helpers/app';
import type { StubResponse } from '../helpers/fetch-stub';
import { fixtureUserAchievements, fixtureUserMetrics } from '../helpers/fixtures';
import { render } from '../helpers/render';
import { madeFixture, shareList } from '../helpers/profile';

const path = '/api/users/shares';
let stub: ReturnType<typeof installAppStub>;
afterEach(() => {
  focusManager.setFocused(undefined);
  stub.restore();
});

it('starts blank, previews choices, and uses the server answer after a single POST', async () => {
  stub = installAppStub();
  stub.setRoute('GET', path, { body: shareList }, { body: { shares: [madeFixture] } });
  let answer!: (result: StubResponse) => void;
  stub.setRoute('POST', path, () => new Promise(resolve => { answer = resolve; }));
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByRole('button', { name: 'New link' }));
  const dialog = within(screen.getByRole('dialog', { name: 'New link' }));
  const make = dialog.getByRole('button', { name: 'Make link' });
  expect(make).toBeDisabled();
  const name = dialog.getByRole('checkbox', { name: 'My name' });
  expect(name).toHaveFocus();
  expect(name).not.toBeChecked();
  fireEvent.click(name);
  expect(make).toBeDisabled();
  const study = await dialog.findByRole('checkbox', { name: 'Study time' });
  await waitFor(() => expect(study).toBeEnabled());
  fireEvent.click(study);
  expect(dialog.getByText('This is what visitors see')).toBeVisible();
  expect(dialog.getAllByText('6 h').length).toBeGreaterThan(1);
  fireEvent.click(make);
  fireEvent.click(make);
  expect(stub.calls.filter(call => call.method === 'POST').map(call => call.jsonBody)).toEqual([
    { showName: true, badges: [], studyMinutes: true, focusMinutes: false, streakDays: false },
  ]);
  expect(dialog.queryByText('12 h 5 min')).toBeNull();
  await act(async () => answer({ status: 201, body: { link: madeFixture } }));
  expect(await dialog.findByText('12 h 5 min')).toBeVisible();
  expect(dialog.getByText(`${window.location.origin}/share/${madeFixture.code}`)).toBeVisible();
  expect(dialog.getByRole('button', { name: 'Copy link' })).toHaveFocus();
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'New link' })).toHaveFocus());
});

it('keeps badge choices available if numbers fail and keeps the choice on the limit refusal', async () => {
  stub = installAppStub();
  stub.setRoute('GET', '/api/users/metrics', { body: fixtureUserMetrics }, { status: 500, body: {} });
  stub.setRoute('POST', path, { status: 409, body: { code: 'SHARE_LIMIT' } });
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByRole('button', { name: 'New link' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(await dialog.findByText('Could not load your numbers.')).toBeVisible();
  expect(dialog.getByRole('checkbox', { name: 'Study time' })).toBeDisabled();
  const badge = dialog.getByRole('checkbox', { name: fixtureUserAchievements.achievements[0].name });
  fireEvent.click(badge);
  fireEvent.click(dialog.getByRole('button', { name: 'Make link' }));
  expect(await dialog.findByText('You have 10 links, the most possible. Take one back first.')).toBeVisible();
  expect(badge).toBeChecked();
  expect(stub.calls.filter(call => call.path === path && call.method === 'GET')).toHaveLength(2);
});

it('offers a selected fallback when copying fails, confirms revocation, then focuses the next row', async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
  stub = installAppStub();
  const next = { ...madeFixture, code: 'next' };
  stub.setRoute('GET', path, { body: { shares: [madeFixture, next] } }, { body: { shares: [next] } });
  stub.setRoute('DELETE', `${path}/${madeFixture.code}`, { body: { ok: true } });
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  const [copy] = await screen.findAllByRole('button', { name: 'Copy link' });
  await user.click(copy);
  const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Share link address' });
  expect(field).toHaveFocus();
  expect(field.selectionEnd).toBe(field.value.length);
  const [take] = screen.getAllByRole('button', { name: 'Take back' });
  await user.click(take);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('The link stops working at once for everyone. Copies and screenshots stay. This cannot be undone.')).toBeVisible();
  expect(stub.calls.some(call => call.method === 'DELETE')).toBe(false);
  await user.click(dialog.getByRole('button', { name: 'Take back' }));
  expect(await screen.findByText('The link was taken back.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Copy link' })).toHaveFocus());
  expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', `${window.location.origin}/share/next`);
});

it('uses the same text in a preview and on the visitor page', async () => {
  stub = installAppStub();
  const view = render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByRole('button', { name: 'New link' }));
  const dialog = within(screen.getByRole('dialog'));
  const badge = fixtureUserAchievements.achievements[0];
  fireEvent.click(await dialog.findByRole('checkbox', { name: badge.name }));
  const title = dialog.getByRole('heading', { name: 'A learner on Nexus' });
  const preview = title.parentElement!.textContent;
  view.unmount();
  stub.setRoute('GET', '/api/shares/preview', { body: { share: {
    name: null, badges: [{ name: badge.name, description: badge.description, rarity: badge.rarity }],
    studyMinutes: null, focusMinutes: null, streakDays: null, asOf: new Date().toISOString().slice(0, 10),
  } } });
  renderAt('/share/preview');
  const visitorTitle = await screen.findByRole('heading', { name: 'A learner on Nexus' });
  expect(visitorTitle.parentElement!.textContent).toBe(preview);
});

it('sends badges in preview order when they are checked in reverse order', async () => {
  stub = installAppStub();
  stub.setRoute('POST', path, { status: 201, body: { link: madeFixture } });
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByRole('button', { name: 'New link' }));
  const dialog = within(screen.getByRole('dialog'));
  const [first, second] = fixtureUserAchievements.achievements;
  fireEvent.click(await dialog.findByRole('checkbox', { name: second.name }));
  fireEvent.click(dialog.getByRole('checkbox', { name: first.name }));
  expect(dialog.getAllByRole('listitem').map(item => item.firstElementChild?.firstElementChild?.textContent))
    .toEqual([first.name, second.name]);
  fireEvent.click(dialog.getByRole('button', { name: 'Make link' }));
  expect(stub.calls.find(call => call.method === 'POST' && call.path === path)?.jsonBody)
    .toMatchObject({ badges: [first.code, second.code] });
  expect(await dialog.findByRole('button', { name: 'Done' })).toBeVisible();
});

it('clears number selections after an error even when metrics recover automatically', async () => {
  stub = installAppStub();
  stub.setRoute('GET', '/api/users/metrics',
    { body: fixtureUserMetrics },
    { body: fixtureUserMetrics },
    { status: 500, body: {} },
    { body: fixtureUserMetrics });
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  await screen.findByText('6 h');
  fireEvent.click(await screen.findByRole('button', { name: 'New link' }));
  const dialog = within(screen.getByRole('dialog'));
  const numbers = ['Study time', 'Focus time', 'Current streak'].map(name =>
    dialog.getByRole('checkbox', { name }));
  await waitFor(() => expect(numbers[0]).toBeEnabled());
  for (const number of numbers) {
    fireEvent.click(number);
    expect(number).toBeChecked();
  }
  const refocus = () => {
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
  };
  refocus();
  expect(await dialog.findByText('Could not load your numbers.')).toBeVisible();
  for (const number of numbers) expect(number).toBeDisabled();
  refocus();
  await waitFor(() => expect(numbers[0]).toBeEnabled());
  for (const number of numbers) expect(number).not.toBeChecked();
  expect(dialog.getByRole('button', { name: 'Make link' })).toBeDisabled();
});
