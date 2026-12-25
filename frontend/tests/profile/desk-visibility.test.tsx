import React from 'react';
import { MemoryRouter } from 'react-router';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import Profile from '../../src/pages/Profile';
import { installAppStub, renderAt } from '../helpers/app';
import { render } from '../helpers/render';
import { deskFixture } from '../helpers/profile';
import { makeSocialProfile, socialMaya } from '../helpers/social';

const path = `/api/social/people/${socialMaya.userId}`;
let stub: ReturnType<typeof installAppStub>;
afterEach(() => stub.restore());

it.each([false, true])('shows the returned places on the person page (own page: %s)', async isMe => {
  stub = installAppStub();
  stub.setRoute('GET', path, { body: makeSocialProfile({ isMe, desk: deskFixture.desk.slots }) });
  renderAt(`/people/${socialMaya.userId}`);
  const heading = await screen.findByRole('heading', { name: 'Desk' });
  const card = within(heading.parentElement!);
  await waitFor(() => expect(card.getByText('Mug')).toBeVisible());
  await waitFor(() => expect(card.getByText('Globe')).toBeVisible());
  expect(card.queryByRole('button')).toBeNull();
  expect(card.getAllByText('Empty')).toHaveLength(4);
  expect(card.getAllByText('Empty').every(node => node.closest('[aria-hidden=true]'))).toBe(true);
  expect(stub.calls.filter(call => call.path === path)).toHaveLength(1);
});

it.each([false, true])('leaves no desk hint when unavailable (failed: %s)', async failed => {
  stub = installAppStub();
  stub.setRoute('GET', path, failed ? { status: 500, body: {} } : { body: makeSocialProfile({ desk: null }) });
  renderAt(`/people/${socialMaya.userId}`);
  expect(screen.queryByRole('heading', { name: 'Desk' })).toBeNull();
  await screen.findByText(failed ? 'Could not load this.' : socialMaya.displayName, failed ? undefined : { selector: 'h2' });
  expect(screen.queryByText('Desk')).toBeNull();
});

it('explains who can see the desk and writes its visibility', async () => {
  stub = installAppStub();
  const shown = { ...deskFixture, desk: { ...deskFixture.desk, isVisible: true } };
  stub.setRoute('GET', '/api/users/desk', { body: deskFixture }, { body: shown });
  stub.setRoute('PUT', '/api/users/desk', { body: shown });
  render(<Profile currentUser={null} />, { wrapper: MemoryRouter });
  const toggle = await screen.findByRole('switch', { name: 'Show my desk on my page' });
  expect(toggle).toHaveAccessibleDescription(/Everyone with an account.*only while you share at least one thing/);
  expect(screen.getByRole('link', { name: 'What I share' })).toHaveAttribute('href', '/settings#sharing');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(await screen.findByRole('switch', { name: 'Show my desk on my page', checked: true })).toBe(toggle);
  expect(stub.calls.find(call => call.method === 'PUT')?.jsonBody).toEqual({ isVisible: true });
});
