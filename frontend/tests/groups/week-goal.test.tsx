import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../src/lib/queryClient';
import { GROUP_ID, calls, held, installGroupsApp, ok, refuse, renderPath } from '../helpers/groups-app';
import { makeGroup } from '../helpers/groups';

const query = createQueryClient();
vi.mock('../../src/lib/queryClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/queryClient')>();
  return { ...actual, createQueryClient: vi.fn(actual.createQueryClient) };
});

const at = `/api/groups/${GROUP_ID}`;
const path = `/groups/${GROUP_ID}?tab=about`;
let app: ReturnType<typeof installGroupsApp>;
afterEach(() => {
  app.api.restore();
  query.clear();
});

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
  await waitFor(async () => {
    expect(await screen.findByRole('heading', { name: 'This week' })).toBeVisible();
  });
  expect(screen.getByText(/Nobody's own minutes are shown/)).toBeVisible();
  expect(screen.queryByText(/of timer time together/)).toBeNull();
  await answer.release();
  expect(await screen.findByText('Could not load this.')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Study room' })).toBeVisible();
});

it('keeps the saved goal when an older week load finishes and clears its status in the next week', async () => {
  vi.mocked(createQueryClient).mockReturnValueOnce(query);
  app = installGroupsApp();
  const earlier = { ...app.server.week, minutes: 25 };
  const saved = { ...app.server.week, minutes: 650, goalMinutes: 600 };
  const next = {
    ...saved, startsAt: '2026-12-27T17:00:00Z', endsAt: '2027-01-03T17:00:00Z', minutes: 0,
  };
  const oldLoad = held(ok({ week: earlier }));
  const save = held(ok({ week: saved }));
  const reload = held(ok({ week: saved }));
  const queryKey = ['groups', GROUP_ID, 'week'];
  app.api.setRoute('GET', `${at}/week`, ok({ week: earlier }), () => oldLoad.promise,
    () => reload.promise, ok({ week: next }));
  app.api.setRoute('PUT', `${at}/weekly-goal`, () => save.promise);

  await renderPath(path);
  fireEvent.click(await screen.findByRole('button', { name: 'Set a weekly goal' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Minutes per week'), { target: { value: '600' } });
  let older: Promise<void> | undefined;
  act(() => { older = query.invalidateQueries({ queryKey, exact: true }); });
  await waitFor(() => expect(calls(app, 'GET', `${at}/week`)).toHaveLength(2));
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(calls(app, 'PUT', `${at}/weekly-goal`)).toHaveLength(1);
  await save.release();
  await waitFor(() => expect(calls(app, 'GET', `${at}/week`)).toHaveLength(3));
  expect(query.getQueryData(queryKey)).toEqual({ ok: true, week: saved });
  await oldLoad.release();
  await older;
  expect(query.getQueryData(queryKey)).toEqual({ ok: true, week: saved });
  await reload.release();
  const status = await screen.findByText('Goal saved.');
  expect(screen.getByText('Goal reached.')).toBeInTheDocument();

  await act(() => query.invalidateQueries({ queryKey, exact: true }));
  expect(await screen.findByText(/Mon 28 Dec to Sun 3 Jan/)).toBeInTheDocument();
  expect(status).toBeInTheDocument();
  expect(status).toBeEmptyDOMElement();
});
