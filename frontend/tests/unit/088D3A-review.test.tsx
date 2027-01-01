import probes from '../fixtures/096/probes.json';
import { act, render, waitFor } from '@testing-library/react';
import { Mesh } from 'three';
import { beforeEach, expect, it, vi } from 'vitest';

import { HallTableScene } from '../../src/features/hall';
import { seatingAt } from '../fixtures/088D3A/sampleData';

const mocks = vi.hoisted(() => ({
  createAvatar: vi.fn(),
  createLabels: vi.fn(),
  disposeRenderer: vi.fn(),
}));

vi.mock('three', async (importOriginal) => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class {
    shadowMap = {};
    getContext = () => ({ isContextLost: () => false });
    setAnimationLoop = vi.fn();
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    render = vi.fn();
    forceContextLoss = vi.fn();
    dispose = mocks.disposeRenderer;
  },
}));

vi.mock('../../src/features/hall/worldLoader', () => ({
  ensureCustomToneMapping: vi.fn(),
  loadHallWorld: async () => ({
    places: { ...probes, tables: { L1: [-2.85, -5.4] }, seats: { L1: [[-3.59, -4.64, 0]] } },
    cull: vi.fn(),
    dispose: vi.fn(),
  }),
}));

vi.mock('../../src/features/hall/avatarLoader', () => ({
  loadAvatarFactory: async () => ({ createAvatar: mocks.createAvatar, dispose: vi.fn() }),
}));

vi.mock('../../src/features/hall/effects', () => ({
  createHallLabels: mocks.createLabels,
}));

const props = { anchorId: 'L1', title: '', seating: null, reducedMotion: false } as const;

beforeEach(() => {
  vi.resetAllMocks();
});

it('reports an avatar creation failure during a seating update without throwing into React', async () => {
  const onPhaseChange = vi.fn();
  const view = render(<HallTableScene {...props} onPhaseChange={onPhaseChange} />);
  await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith('ready'));

  mocks.createAvatar.mockImplementationOnce(() => {
    throw new Error('Avatar could not be created');
  });
  expect(() => view.rerender(
    <HallTableScene {...props} onPhaseChange={onPhaseChange} seating={seatingAt(1, [1])} />,
  )).not.toThrow();

  expect(view.container.querySelector('canvas')).not.toBeNull();
  expect(onPhaseChange).toHaveBeenLastCalledWith('error', 'Avatar could not be created');
  expect(mocks.disposeRenderer).toHaveBeenCalledOnce();
});

it('leaves the plate blank and the scene ready when a replacement nameplate fails', async () => {
  const onPhaseChange = vi.fn();
  const plate = new Mesh();
  mocks.createLabels.mockResolvedValueOnce(plate);
  const view = render(<HallTableScene {...props} onPhaseChange={onPhaseChange} title="Language lab" />);
  await waitFor(() => {
    expect(onPhaseChange).toHaveBeenLastCalledWith('ready');
    expect(plate.parent).not.toBeNull();
  });

  mocks.createLabels.mockRejectedValueOnce(new Error('Nameplate could not be painted'));
  await act(async () => {
    view.rerender(<HallTableScene {...props} onPhaseChange={onPhaseChange} title="Evening study" />);
  });

  expect(mocks.createLabels).toHaveBeenCalledTimes(2);
  expect(plate.parent).toBeNull();
  expect(onPhaseChange).toHaveBeenLastCalledWith('ready');
  expect(mocks.disposeRenderer).not.toHaveBeenCalled();
});
