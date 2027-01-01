import probes from '../fixtures/096/probes.json';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HallTableScene } from '../../src/features/hall';
import { seatingAt } from '../fixtures/088D3A/sampleData';

const mocks = vi.hoisted(() => ({
  createRenderer: vi.fn(),
  setAnimationLoop: vi.fn(),
  resize: vi.fn(),
  draw: vi.fn(),
  removeRenderer: vi.fn(),
  releaseContext: vi.fn(),
  createAvatar: vi.fn(),
  loadAvatarFactory: vi.fn(),
  loadWorld: vi.fn(),
  removeWorld: vi.fn(),
  removeFactory: vi.fn(),
  createLabels: vi.fn(),
  noWebGL: false,
}));

vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>();
  return {
    ...three,
    WebGLRenderer: class {
      shadowMap = {};
      constructor() {
        if (mocks.noWebGL) throw new Error('No WebGL');
        mocks.createRenderer();
      }
      getContext = () => ({ isContextLost: () => false });
      setAnimationLoop = mocks.setAnimationLoop;
      setPixelRatio = vi.fn();
      setSize = mocks.resize;
      render = mocks.draw;
      dispose = mocks.removeRenderer;
      forceContextLoss = mocks.releaseContext;
    },
  };
});

vi.mock('../../src/features/hall/worldLoader', () => ({
  ensureCustomToneMapping: vi.fn(),
  loadHallWorld: mocks.loadWorld,
}));

vi.mock('../../src/features/hall/avatarLoader', () => ({
  loadAvatarFactory: mocks.loadAvatarFactory,
}));

vi.mock('../../src/features/hall/effects', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/features/hall/effects')>(),
  createHallLabels: mocks.createLabels,
}));

const chairPositions = [[-3.59, -4.64, 0], [-2.85, -4.64, 180]];

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.noWebGL = false;
  const { Group, Mesh } = await import('three');
  mocks.createLabels.mockResolvedValue(new Mesh());
  mocks.loadWorld.mockResolvedValue({
    places: { ...probes, tables: { L1: [-2.85, -5.4] }, seats: { L1: chairPositions }, lamps: [] },
    cull: vi.fn(),
    dispose: mocks.removeWorld,
  });
  mocks.loadAvatarFactory.mockResolvedValue({
    createAvatar: mocks.createAvatar,
    dispose: mocks.removeFactory,
  });
  mocks.createAvatar.mockImplementation(() => ({
    root: new Group(),
    mesh: { skeleton: { dispose: vi.fn() } },
    play: vi.fn(),
    light: vi.fn(),
    mixer: { update: vi.fn() },
    dispose: vi.fn(),
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const props = { anchorId: 'L1', title: '', seating: null, reducedMotion: false } as const;

it('maps connected seat IDs to chair transforms and draws only saved occupants inside the layout', async () => {
  const onPhaseChange = vi.fn();
  const seating = seatingAt(1, [2, 1, 3]);
  seating.seats[1].connected = false;
  render(<HallTableScene {...props} seating={seating} title="Language lab" onPhaseChange={onPhaseChange} />);

  await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith('ready'));
  expect(mocks.createAvatar).toHaveBeenCalledExactlyOnceWith(seating.seats[0].look.appearance);
  const person = mocks.createAvatar.mock.results[0].value;
  expect(person.root.position.toArray()).toEqual([-2.85, 0, 4.64]);
  expect(person.root.rotation.y).toBeCloseTo(Math.PI);
  expect(person.play).toHaveBeenCalledWith('SitRead', { fade: 0 });
  expect(mocks.createLabels.mock.calls[0][0]).toEqual([expect.objectContaining({ text: 'Language lab' }), expect.objectContaining({ text: 'Language lab' })]);
});

it('moves, redresses, adds and removes occupants with one renderer, and clears on null', async () => {
  const onPhaseChange = vi.fn();
  const seating = seatingAt(1, [1, 2]);
  const { rerender } = render(<HallTableScene {...props} seating={seating} onPhaseChange={onPhaseChange} />);
  await waitFor(() => expect(mocks.createAvatar).toHaveBeenCalledTimes(2));
  const [first, second] = mocks.createAvatar.mock.results.map(({ value }) => value);

  const moved = seatingAt(2, [1]);
  moved.seats[0].seatId = 's02';
  rerender(<HallTableScene {...props} seating={moved} onPhaseChange={onPhaseChange} />);
  expect(first.root.position.x).toBe(-2.85);
  expect(first.dispose).not.toHaveBeenCalled();
  expect(second.dispose).toHaveBeenCalledOnce();
  expect(mocks.createAvatar).toHaveBeenCalledTimes(2);

  const redressed = seatingAt(3, [1, 2]);
  redressed.seats[0].seatId = 's02';
  redressed.seats[0].look.revision += 1;
  redressed.seats[0].look.appearance.topColor = 'berry';
  redressed.seats[1].seatId = 's01';
  rerender(<HallTableScene {...props} seating={redressed} onPhaseChange={onPhaseChange} />);
  expect(first.dispose).toHaveBeenCalledOnce();
  expect(mocks.createAvatar).toHaveBeenCalledTimes(4);
  expect(mocks.createAvatar).toHaveBeenCalledWith(redressed.seats[0].look.appearance);

  rerender(<HallTableScene {...props} seating={seating} onPhaseChange={onPhaseChange} />);
  expect(mocks.createAvatar).toHaveBeenCalledTimes(4);
  rerender(<HallTableScene {...props} onPhaseChange={onPhaseChange} />);
  for (const { value } of mocks.createAvatar.mock.results) expect(value.dispose).toHaveBeenCalledOnce();
  expect(mocks.createRenderer).toHaveBeenCalledOnce();
  expect(mocks.createLabels).not.toHaveBeenCalled();
});

it('pauses while hidden, resumes on restoration and releases each renderer on remount', async () => {
  const onPhaseChange = vi.fn();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const mount = () => render(
    <React.StrictMode><HallTableScene {...props} onPhaseChange={onPhaseChange} /></React.StrictMode>,
  );
  const first = mount();
  await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith('ready'));
  expect(mocks.createRenderer).toHaveBeenCalledOnce();

  hidden.mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  expect(mocks.setAnimationLoop).toHaveBeenLastCalledWith(null);
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  expect(mocks.setAnimationLoop).toHaveBeenLastCalledWith(expect.any(Function));

  const canvas = first.container.querySelector('canvas')!;
  const lost = new Event('webglcontextlost', { cancelable: true });
  fireEvent(canvas, lost);
  expect(lost.defaultPrevented).toBe(true);
  expect(onPhaseChange).toHaveBeenLastCalledWith('context-lost', expect.any(String));
  fireEvent(canvas, new Event('webglcontextrestored'));
  expect(onPhaseChange).toHaveBeenLastCalledWith('ready');

  first.unmount();
  const second = mount();
  await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith('ready'));
  expect(mocks.createRenderer).toHaveBeenCalledTimes(2);
  expect(mocks.removeRenderer).toHaveBeenCalledOnce();
  expect(mocks.releaseContext).toHaveBeenCalledOnce();
  expect(second.container.querySelectorAll('canvas')).toHaveLength(1);
});

it('keeps the approved pose still with reduced motion and starts it in place when enabled', async () => {
  const onPhaseChange = vi.fn();
  const seating = seatingAt(1, [1]);
  const { rerender } = render(<HallTableScene {...props} seating={seating} reducedMotion onPhaseChange={onPhaseChange} />);
  await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith('ready'));
  const person = mocks.createAvatar.mock.results[0].value;
  person.mixer.update.mockClear();
  const frame = () => mocks.setAnimationLoop.mock.lastCall?.[0];
  act(() => {
    frame()?.(100);
    frame()?.(120);
  });
  expect(person.mixer.update).not.toHaveBeenCalled();
  rerender(<HallTableScene {...props} seating={seating} onPhaseChange={onPhaseChange} />);
  act(() => {
    frame()(140);
    frame()(160);
  });
  expect(person.mixer.update).toHaveBeenCalledWith(expect.any(Number));
  expect(mocks.createRenderer).toHaveBeenCalledOnce();
});

it('reports missing WebGL and a world loading failure', async () => {
  const onPhaseChange = vi.fn();
  mocks.noWebGL = true;
  const first = render(<HallTableScene {...props} onPhaseChange={onPhaseChange} />);
  await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith('unsupported', expect.any(String)));
  first.unmount();

  mocks.noWebGL = false;
  mocks.loadWorld.mockRejectedValueOnce(new Error('World unavailable'));
  render(<HallTableScene {...props} onPhaseChange={onPhaseChange} />);
  await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith('error', 'World unavailable'));
  expect(mocks.removeRenderer).toHaveBeenCalledOnce();
});

it('releases assets that finish loading after unmount without reporting ready', async () => {
  const onPhaseChange = vi.fn();
  const world = await mocks.loadWorld();
  mocks.loadWorld.mockClear();
  let resolveWorld!: (value: typeof world) => void;
  mocks.loadWorld.mockReturnValueOnce(new Promise((resolve) => { resolveWorld = resolve; }));
  const { unmount } = render(<HallTableScene {...props} onPhaseChange={onPhaseChange} />);
  await waitFor(() => expect(mocks.loadWorld).toHaveBeenCalledOnce());
  unmount();
  await act(async () => { resolveWorld(world); });
  await waitFor(() => expect(mocks.removeWorld).toHaveBeenCalledOnce());
  expect(mocks.removeRenderer).toHaveBeenCalledOnce();
  expect(onPhaseChange).not.toHaveBeenCalledWith('ready');
});
