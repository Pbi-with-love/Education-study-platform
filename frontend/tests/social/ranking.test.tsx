import { act, screen, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import type { Ranking } from '@nexus/contracts';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureRankingOff, socialMaya, socialMe, socialSam } from '../helpers/social';
import { held, ok, refuse } from '../helpers/groups-app';

const url = '/api/social/ranking';
const on: Ranking = {
  ...fixtureRankingOff.ranking,
  on: true,
  me: { minutes: 185, place: 2 },
  top: [
    { person: socialMaya, isMe: false, minutes: 200, place: 1 },
    { person: socialSam, isMe: false, minutes: 200, place: 1 },
    { person: socialMe, isMe: true, minutes: 185, place: 2 },
  ],
};

let api: ReturnType<typeof installAppStub>;
beforeEach(() => { api = installAppStub(); });
afterEach(() => {
  focusManager.setFocused(undefined);
  api.restore();
});

it('shows only the off state and the sharing link before switching on', async () => {
  renderAt('/people?tab=ranking');
  expect(await screen.findByText(/Compare focus time with friends/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'What I share' })).toHaveAttribute('href', '/settings#sharing');
  expect(screen.queryByText(/Your focus time this week/)).toBeNull();
  expect(screen.getByRole('tab', { name: 'Ranking' })).toHaveAttribute('aria-selected', 'true');
});

it('shows server order and ties, with the current person and all-room rules', async () => {
  api.setRoute('GET', url, ok({ ranking: on }));
  renderAt('/people?tab=ranking');
  expect(await screen.findByText('Your focus time this week: 3 h 5 min')).toBeInTheDocument();
  expect(screen.getByText('You are in place 2.')).toBeInTheDocument();
  const list = screen.getByText('Place 2 · You').closest('ol')!;
  const rows = within(list).getAllByRole('listitem');
  expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual(
    [socialMaya.displayName, socialSam.displayName, socialMe.displayName],
  );
  expect(within(list).getAllByText('Place 1')).toHaveLength(2);
  expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', `/people/${socialMaya.userId}`);
  expect(screen.getByText(/including|private and group rooms too/i)).toHaveTextContent('completed focus timers in all rooms');
  expect(screen.queryByText(/only public rooms/i)).toBeNull();
  expect(screen.getByText('This week: Mon 21 Dec to Sun 27 Dec. It starts for everyone on Monday 00:00 UTC.')).toBeInTheDocument();
});

it('shows no place for me when the server has none', async () => {
  api.setRoute('GET', url, ok({ ranking: { ...on, me: { minutes: 185, place: null }, top: [] } }));
  renderAt('/people?tab=ranking');
  expect(await screen.findByText(/No places this week yet/)).toBeInTheDocument();
  expect(screen.getByText('Your focus time this week: 3 h 5 min')).toBeInTheDocument();
  expect(screen.queryByText(/You are in place|last place|did not place/i)).toBeNull();
});

it('keeps current dates with current totals, then hides them on a failed reload', async () => {
  const next = held(ok({ ranking: {
    ...on, week: { startsAt: '2026-12-28T00:00:00Z', endsAt: '2027-01-04T00:00:00Z' },
    me: { minutes: 20, place: null }, top: [],
  } }));
  api.setRoute('GET', url, ok({ ranking: on }), () => next.promise, refuse(500, 'INTERNAL'));
  renderAt('/people?tab=ranking');
  expect(await screen.findByText('Your focus time this week: 3 h 5 min')).toBeInTheDocument();
  await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); });
  expect(screen.getByText(/Mon 21 Dec to Sun 27 Dec/)).toBeInTheDocument();
  await next.release();
  expect(await screen.findByText('Your focus time this week: 20 min')).toBeInTheDocument();
  expect(screen.getByText(/Mon 28 Dec to Sun 3 Jan/)).toBeInTheDocument();
  await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); });
  expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
  expect(screen.queryByText('Your focus time this week: 20 min')).toBeNull();
  expect(screen.queryByText(/Mon 28 Dec to Sun 3 Jan/)).toBeNull();
});
