import React from 'react';
import { MemoryRouter } from 'react-router';
import { act, fireEvent, render as renderWithClient, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider, useIsFetching } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import Profile from '../../src/pages/Profile';
import { createQueryClient } from '../../src/lib/queryClient';
import { installAppStub } from '../helpers/app';
import type { StubResponse } from '../helpers/fetch-stub';
import { render } from '../helpers/render';
import { deskFixture, emptyDesk, globe, mug } from '../helpers/profile';

let stub: ReturnType<typeof installAppStub>;
afterEach(() => stub.restore());

it('shows only owned options and saves a keyboard swap with focus and all slots', async () => {
  stub = installAppStub();
  stub.setRoute('GET', '/api/users/desk', { body: deskFixture }, { body: { ...deskFixture, desk: { ...deskFixture.desk, slots: [globe, null, mug, null, null, null] } } });
  let answer!: (result: StubResponse) => void;
  stub.setRoute('PUT', '/api/users/desk', () => new Promise(resolve => { answer = resolve; }));
  const user = userEvent.setup();
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  const tile = await screen.findByRole('button', { name: 'Place 3 of 6: Globe' });
  expect(screen.getByText('With 5 achievements')).toBeVisible();
  expect(screen.getByText('Found on 24 Dec 2026')).toBeVisible();
  expect(screen.getByText(/1 is left/)).toBeVisible();
  tile.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('menuitem', { name: /Mug On place 1/ })).toHaveFocus();
  expect(screen.getByRole('menuitem', { name: /Globe Here now/ })).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: /Lamp/ })).toBeNull();
  await user.keyboard('{Enter}');
  expect(tile).toHaveFocus();
  expect(tile).toHaveAttribute('aria-disabled', 'true');
  expect(tile).toHaveAccessibleName('Place 3 of 6: Globe');
  fireEvent.click(screen.getByRole('switch', { name: 'Surprise items' }));
  expect(stub.calls.filter(call => call.method === 'PUT').map(call => call.jsonBody)).toEqual([
    { slots: ['globe', null, 'mug', null, null, null] },
  ]);
  await act(async () => answer({ body: { ...deskFixture, desk: { ...deskFixture.desk, slots: [globe, null, mug, null, null, null] } } }));
  expect(await screen.findByText('Mug and Globe changed places.')).toBeVisible();
  expect(tile).toHaveAccessibleName('Place 3 of 6: Mug');
});

it('reloads a refused surprise toggle, preserving server state until the answer', async () => {
  stub = installAppStub();
  stub.setRoute('GET', '/api/users/desk', { body: emptyDesk });
  stub.setRoute('PUT', '/api/users/desk', { status: 400, body: { code: 'INVALID_INPUT' } });
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  const toggle = await screen.findByRole('switch', { name: 'Surprise items' });
  fireEvent.click(toggle);
  expect(await screen.findByRole('alert')).toHaveTextContent('This could not be saved. Your desk was loaded again.');
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(stub.calls.filter(call => call.path === '/api/users/desk').map(call => call.method)).toEqual(['GET', 'PUT', 'GET']);
  expect(stub.calls.find(call => call.method === 'PUT')?.jsonBody).toEqual({ surprisesOn: false });
  expect(screen.getByText('None found yet.')).toBeVisible();
  expect(screen.queryByText(/almost|come back|missed/i)).toBeNull();
});

it('isolates a first desk failure from the rest of Profile', async () => {
  stub = installAppStub();
  stub.setRoute('GET', '/api/users/desk', { status: 500, body: {} });
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  expect(await screen.findByRole('heading', { name: 'Desk' })).toBeVisible();
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
  expect(await screen.findByRole('heading', { name: 'Achievements' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Place 1 of 6/ })).toBeNull();
});

it.each(['during', 'after'])('keeps the correct desk when an old GET resolves %s a write', async when => {
  stub = installAppStub();
  const url = '/api/users/desk';
  const key = ['me', 'desk'];
  const updated = { ...deskFixture, desk: { ...deskFixture.desk, slots: [globe, null, mug, null, null, null] } };
  let resolveOld!: (result: StubResponse) => void;
  let resolveWrite!: (result: StubResponse) => void;
  let resolveRefresh!: (result: StubResponse) => void;
  stub.setRoute('GET', url,
    { body: deskFixture },
    () => new Promise(resolve => { resolveOld = resolve; }),
    () => new Promise(resolve => { resolveRefresh = resolve; }));
  stub.setRoute('PUT', url, () => new Promise(resolve => { resolveWrite = resolve; }));
  const client = createQueryClient();
  function DeskLoading() {
    return <span>{useIsFetching({ queryKey: key }) ? 'Desk GET pending' : 'Desk GET settled'}</span>;
  }
  const user = userEvent.setup();
  renderWithClient(
    <QueryClientProvider client={client}>
      <MemoryRouter><Profile currentUser={null} /></MemoryRouter>
      <DeskLoading />
    </QueryClientProvider>,
  );
  const tile = await screen.findByRole('button', { name: 'Place 3 of 6: Globe' });
  act(() => { void client.refetchQueries({ queryKey: key }); });
  await screen.findByText('Desk GET pending');
  const oldSignal = stub.fetchMock.mock.calls.filter(([input, init]) =>
    String(input).endsWith(url) && (!init?.method || init.method === 'GET')).at(-1)?.[1]?.signal;
  expect(resolveOld).toBeTypeOf('function');
  tile.focus();
  await user.keyboard('{Enter}{Enter}');
  expect(resolveWrite).toBeTypeOf('function');
  expect(tile).toHaveAttribute('aria-disabled', 'true');

  if (when === 'during') {
    await act(async () => resolveOld({ body: emptyDesk }));
    await screen.findByText('Desk GET settled');
    expect(tile).toHaveAccessibleName('Place 3 of 6: Globe');
  }

  await act(async () => resolveWrite({ body: updated }));
  await waitFor(() => expect(tile).toHaveAccessibleName('Place 3 of 6: Mug'));
  expect(resolveRefresh).toBeTypeOf('function');
  if (when === 'after') {
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => resolveOld({ body: emptyDesk }));
    expect(tile).toHaveAccessibleName('Place 3 of 6: Mug');
  }
  await act(async () => resolveRefresh({ body: updated }));
  await screen.findByText('Desk GET settled');
  expect(tile).toHaveAccessibleName('Place 3 of 6: Mug');
});

it('closes the menu and sends no write when picking the current item', async () => {
  stub = installAppStub();
  stub.setRoute('GET', '/api/users/desk', { body: deskFixture });
  const user = userEvent.setup();
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  const tile = await screen.findByRole('button', { name: 'Place 3 of 6: Globe' });
  tile.focus();
  await user.keyboard('{Enter}');
  const current = screen.getByRole('menuitem', { name: 'Globe Here now' });
  await user.keyboard('{ArrowDown}');
  expect(current).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(tile).toHaveFocus();
  expect(tile).toHaveAccessibleName('Place 3 of 6: Globe');
  expect(stub.calls.filter(call => call.method === 'PUT')).toHaveLength(0);
});
