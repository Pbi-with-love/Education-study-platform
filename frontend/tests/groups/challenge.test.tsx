import type { GroupChallenge } from '@nexus/contracts';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { makeGroup } from '../helpers/groups';
import { GROUP_ID, held, installGroupsApp, refuse, renderPath } from '../helpers/groups-app';

const path = `/groups/${GROUP_ID}?tab=about`;
const start = '2026-12-21T18:30:00Z';
const running: GroupChallenge = {
  startsAt: start, endsAt: '2026-12-28T18:30:00Z', asOf: '2026-12-22T18:30:00Z',
  state: 'running', ourMinutesNow: 245, outcome: null,
  us: { minutes: 210 }, them: { name: 'Other group', icon: 'book', color: 'blue', minutes: 240 },
};

let app: ReturnType<typeof installGroupsApp>;
afterEach(() => app.api.restore());

it('shows only our private total on the first day', async () => {
  app = installGroupsApp({ group: makeGroup('member'), challenge: { ...running, asOf: start } });
  await renderPath(path);
  const firstTotals = await screen.findByText('The first totals come 24 hours after the start.');
  await waitFor(() => expect(firstTotals).toBeVisible());
  expect(screen.getByText('Your group so far: 4 h 5 min. Only your group sees this.')).toBeInTheDocument();
  expect(screen.queryByText('3 h 30 min')).toBeNull();
  expect(screen.queryByText('4 h')).toBeNull();
  expect(screen.queryByText(/Both totals are from/)).toBeNull();
});

it('shows the same rows in order while running', async () => {
  app = installGroupsApp({ challenge: running });
  await renderPath(path);
  const ours = await screen.findByTitle('DSA Club');
  expect(ours.compareDocumentPosition(screen.getByTitle('Other group')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('3 h 30 min')).toBeInTheDocument();
  expect(screen.getByText('4 h')).toBeInTheDocument();
  expect(screen.getByText(/updated once a day/)).toBeInTheDocument();
});

it.each(['won', 'lost', 'stopped'] as const)('shows the %s state with totals', async (outcome) => {
  const challenge: GroupChallenge = {
    ...running, state: outcome === 'stopped' ? 'stopped' : 'ended',
    outcome: outcome === 'stopped' ? null : outcome, ourMinutesNow: null,
  };
  app = installGroupsApp({ challenge });
  await renderPath(path);
  const state = await screen.findByText(outcome === 'stopped' ? /was stopped early/ : /had more timer time together/);
  expect(state).toBeInTheDocument();
  expect(screen.getByText('3 h 30 min')).toBeInTheDocument();
  expect(screen.getByText('4 h')).toBeInTheDocument();
  expect(screen.queryByText(/Only your group sees this/)).toBeNull();
});

it('loads and fails independently of the week card', async () => {
  app = installGroupsApp();
  const response = held(refuse(500, 'INTERNAL'));
  app.api.setRoute('GET', `/api${path.split('?')[0]}/challenge`, () => response.promise);
  await renderPath(path);
  expect(await screen.findByText(/Two groups compare/)).toBeInTheDocument();
  expect(await screen.findByText('0 min of timer time together')).toBeInTheDocument();
  expect(screen.queryByText('No challenge right now.')).toBeNull();
  await response.release();
  expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
  expect(screen.getByText('0 min of timer time together')).toBeInTheDocument();
});
