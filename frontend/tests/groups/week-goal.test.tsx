import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { GROUP_ID, calls, held, installGroupsApp, ok, refuse, renderPath } from '../helpers/groups-app';
import { makeGroup } from '../helpers/groups';

const at = `/api/groups/${GROUP_ID}`;
const path = `/groups/${GROUP_ID}?tab=about`;
let app: ReturnType<typeof installGroupsApp>;
afterEach(() => app.api.restore());

it.each(['member', 'moderator'] as const)('shows the same goal information to a %s', async (role) => {
  app = installGroupsApp({ group: makeGroup(role) });
  await renderPath(path);
  await waitFor(async () => {
    expect(await screen.findByText('No weekly goal. The owner can set one.')).toBeVisible();
  });
  expect(screen.queryByRole('button', { name: 'Set a weekly goal' })).toBeNull();
});

it('keeps the input after a refusal and applies the saved and removed answers', async () => {
  app = installGroupsApp();
  app.api.setRoute('PUT', `${at}/weekly-goal`, refuse(403, 'NOT_OWNER'), () => {
    app.server.week = { ...app.server.week, minutes: 650, goalMinutes: 600 };
    return ok({ week: app.server.week });
  }, () => {
    app.server.week = { ...app.server.week, goalMinutes: null };
    return ok({ week: app.server.week });
  });
  await renderPath(path);
  fireEvent.click(await screen.findByRole('button', { name: 'Set a weekly goal' }));
  const dialog = within(screen.getByRole('dialog'));
  const field = dialog.getByLabelText('Minutes per week');
  fireEvent.change(field, { target: { value: '29' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(dialog.getByText('Enter a whole number from 30 to 2400.')).toBeVisible();
  expect(calls(app, 'PUT', `${at}/weekly-goal`)).toHaveLength(0);
  fireEvent.change(field, { target: { value: '600' } });
  expect(dialog.getByText('That is 10 h.')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await dialog.findByText('Only the owner can do this.')).toBeVisible();
  expect(field).toHaveValue('600');
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Goal saved.')).toBeVisible();
  expect(screen.getByText('Goal reached.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Change goal' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove goal' }));
  expect(await screen.findByText('Goal removed.')).toBeVisible();
  expect(screen.queryByText('Goal reached.')).toBeNull();
});

it('shows the rules during the first load and keeps the room visible on failure', async () => {
  app = installGroupsApp();
  const answer = held(refuse(500, 'INTERNAL'));
  app.api.setRoute('GET', `${at}/week`, () => answer.promise);
  await renderPath(path);
  expect(await screen.findByRole('heading', { name: 'This week' })).toBeVisible();
  expect(screen.getByText(/Nobody's own minutes are shown/)).toBeVisible();
  expect(screen.queryByText(/of timer time together/)).toBeNull();
  await answer.release();
  expect(await screen.findByText('Could not load this.')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Study room' })).toBeVisible();
});
