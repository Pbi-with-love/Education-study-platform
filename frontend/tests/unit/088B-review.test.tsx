import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import {
  AvatarEditor,
  DEFAULT_APPEARANCE,
  type AvatarAppearance,
  type AvatarPose,
  type AvatarStageController,
} from '../../src/features/hall-avatar';
import { AvatarEditorFixture } from '../fixtures/088B/AvatarEditorFixture';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function mockStage() {
  return {
    applyAppearance: vi.fn(async (_next: AvatarAppearance) => true),
    setPose: vi.fn<AvatarStageController['setPose']>(),
    turnBy: vi.fn(),
    resetView: vi.fn(),
    dispose: vi.fn(),
  };
}

const academy: AvatarAppearance = { ...DEFAULT_APPEARANCE, set: 'Academy', way: 0, cut: 0 };
const echoSave = async (next: AvatarAppearance) => next;
const ignoreCancel = () => {};

it('applies choices made while the base model is loading as soon as the stage is ready', async () => {
  const user = userEvent.setup();
  const pendingStage = deferred<AvatarStageController>();
  const stage = mockStage();

  render(
    <AvatarEditor
      value={DEFAULT_APPEARANCE}
      onSave={echoSave}
      onCancel={ignoreCancel}
      createStage={() => pendingStage.promise}
    />,
  );
  await user.click(screen.getByRole('radio', { name: /academy uniform/i }));
  await user.click(screen.getByRole('radio', { name: 'Sitting' }));
  await act(async () => pendingStage.resolve(stage));

  const pose: AvatarPose = 'sit';
  expect(stage.setPose).toHaveBeenLastCalledWith(pose);
  expect(stage.applyAppearance).toHaveBeenLastCalledWith(academy);
});

it('keeps the stage in sync with a new authoritative value and the confirmed save response', async () => {
  const user = userEvent.setup();
  const stage = mockStage();
  const createStage = async () => stage;
  const returned: AvatarAppearance = { ...academy, cut: 1 };
  const onSave = async () => returned;
  const { rerender } = render(
    <AvatarEditor
      value={DEFAULT_APPEARANCE}
      onSave={onSave}
      onCancel={ignoreCancel}
      createStage={createStage}
    />,
  );
  await act(async () => {});
  rerender(
    <AvatarEditor value={academy} onSave={onSave} onCancel={ignoreCancel} createStage={createStage} />,
  );
  const appliedValue = stage.applyAppearance.mock.lastCall?.[0];
  expect(screen.getByRole('radio', { name: /academy uniform/i })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: /cat onesie/i }));
  await user.click(screen.getByRole('button', { name: 'Save' }));

  expect(stage.applyAppearance).toHaveBeenLastCalledWith(returned);
  expect(appliedValue).toEqual(academy);
});

it('announces an initial outfit pack failure and lets the user retry that look', async () => {
  const user = userEvent.setup();
  const stage = mockStage();
  stage.applyAppearance.mockResolvedValueOnce(false);

  render(
    <AvatarEditor
      value={{ ...DEFAULT_APPEARANCE, set: 'AoDai', way: 0, cut: 0 }}
      onSave={echoSave}
      onCancel={ignoreCancel}
      createStage={async () => stage}
    />,
  );

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(/could not be loaded/i);
  await user.click(screen.getByRole('button', { name: /retry preview/i }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(stage.applyAppearance).toHaveBeenCalledTimes(2);
  expect(stage.applyAppearance).toHaveBeenLastCalledWith(
    expect.objectContaining({ set: 'AoDai' }),
  );
});

it('keeps failed-save feedback in the options scroller and both actions outside it', async () => {
  const user = userEvent.setup();
  render(
    <AvatarEditor
      value={DEFAULT_APPEARANCE}
      onSave={async () => { throw new Error('Try again'); }}
      onCancel={ignoreCancel}
      previewMode="static"
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.click(screen.getByRole('tab', { name: 'Hair' }));

  const scroll = screen.getByTestId('avatar-editor-scroll');
  const actions = screen.getByTestId('avatar-editor-actions');
  expect(scroll).toContainElement(screen.getByRole('alert'));
  expect(scroll).toContainElement(screen.getByRole('tabpanel', { name: 'Hair' }));
  expect(scroll).not.toContainElement(actions);
  expect(within(actions).getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('keeps the pending draft open through Escape and Cancel until Save confirms it', async () => {
  const user = userEvent.setup();
  const pendingSave = deferred<AvatarAppearance>();
  const onCancel = vi.fn();
  render(
    <AvatarEditor
      value={DEFAULT_APPEARANCE}
      onSave={() => pendingSave.promise}
      onCancel={onCancel}
      previewMode="static"
    />,
  );
  await user.click(screen.getByRole('radio', { name: /academy uniform/i }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  fireEvent.keyDown(document, { key: 'Escape' });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(onCancel).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(screen.getByRole('radio', { name: /academy uniform/i })).toBeChecked();
  await act(async () => pendingSave.resolve(academy));
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
});

it('prevents the fixture Close editor control from dismissing a slow Save', async () => {
  const user = userEvent.setup();
  window.history.replaceState(null, '', '?mode=static&save=slow');
  try {
    render(<AvatarEditorFixture />);
    await user.click(screen.getByRole('radio', { name: /academy uniform/i }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Close editor' }));
    expect(screen.getByRole('button', { name: 'Close editor' })).toBeDisabled();
    expect(screen.queryByRole('heading', { name: 'Confirmed avatar' })).not.toBeInTheDocument();

    await screen.findByText('Saved local fixture appearance.', {}, { timeout: 2000 });
    expect(screen.getByText(/^Academy Uniform ·/i)).toBeInTheDocument();
  } finally {
    window.history.replaceState(null, '', window.location.pathname);
  }
});
