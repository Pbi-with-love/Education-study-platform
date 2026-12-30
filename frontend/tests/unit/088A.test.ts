import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_HALL_LAYOUT,
  DEFAULT_LOCAL_AVATAR,
  HALL_LIGHT,
  HallScene,
  MAX_FRAME_DT,
  PACE,
  clampFrameDelta,
  computeFollowCamera,
  computeJoystickVector,
  createHallNavigation,
  createMovementState,
  createSceneLifecycle,
  findCutawayPlants,
  mapMovementKey,
  resetMovementInput,
  setWalkRoute,
  shouldIgnoreKeyboardTarget,
  stepCamera,
  stepMovement,
  type CreateHallRuntimeOptions,
  type HallDebugSnapshot,
  type HallPhase,
  type HallPlaces,
  type HallRuntime,
  type HallRuntimeModule,
  type MoveKey,
  type Vec2,
} from '../../src/features/hall';

const SAMPLE_PLACES: Pick<HallPlaces, 'tables' | 'plants'> = {
  tables: {
    T1: [-2.85, -5.4],
    T2: [-2.85, -1.8],
    T3: [-2.85, 1.8],
    T4: [-2.85, 5.4],
    T5: [2.95, -3.9],
    T6: [2.95, 0.1],
    T7: [2.95, 4.1],
    T8: [2.95, 8.0],
  },
  plants: [
    [-2.05, -8.22],
    [2.2, -7.55],
    [-4.35, -7.45],
    [-4.45, -3.55],
    [-4.45, 0.05],
    [-4.45, 3.65],
    [4.35, -6.4],
    [4.45, -1.75],
    [4.45, 2.2],
    [4.45, 6.1],
    [-2.45, 10.2],
    [2.45, 10.2],
  ],
};

function makeFakeRuntime(
  overrides: Partial<HallRuntime> = {},
): HallRuntime & {
  startCalls: number;
  pauseCalls: number;
  resumeCalls: number;
  disposeCalls: number;
  keyEvents: Array<[MoveKey, boolean]>;
  clearInputCalls: number;
  turnDeltas: number[];
  recenterCalls: number;
  joystickCalls: Array<[number, number]>;
  clickPoints: Array<[number, number]>;
  reducedChanges: boolean[];
} {
  const state = {
    startCalls: 0,
    pauseCalls: 0,
    resumeCalls: 0,
    disposeCalls: 0,
    keyEvents: [] as Array<[MoveKey, boolean]>,
    clearInputCalls: 0,
    turnDeltas: [] as number[],
    recenterCalls: 0,
    joystickCalls: [] as Array<[number, number]>,
    clickPoints: [] as Array<[number, number]>,
    reducedChanges: [] as boolean[],
  };

  const snapshot: HallDebugSnapshot = {
    phase: 'ready',
    pos: [-0.1, -6.3],
    yaw: 0,
    speed: 0,
    moving: false,
    activeRouteLength: 0,
    frameCount: 1,
    running: true,
    drawCalls: 12,
    triangles: 4000,
    geometries: 10,
    textures: 4,
    width: 1280,
    height: 720,
    reducedMotion: false,
  };

  return {
    ...state,
    start() {
      this.startCalls += 1;
    },
    pause() {
      this.pauseCalls += 1;
    },
    resume() {
      this.resumeCalls += 1;
    },
    dispose() {
      this.disposeCalls += 1;
    },
    setKey(key: MoveKey, down: boolean) {
      this.keyEvents.push([key, down]);
    },
    clearInput() {
      this.clearInputCalls += 1;
    },
    setJoystick(x: number, y: number) {
      this.joystickCalls.push([x, y]);
    },
    turn(deltaYaw: number) {
      this.turnDeltas.push(deltaYaw);
    },
    recenter() {
      this.recenterCalls += 1;
    },
    walkToClientPoint(clientX: number, clientY: number) {
      this.clickPoints.push([clientX, clientY]);
      return true;
    },
    setReducedMotion(reduced: boolean) {
      this.reducedChanges.push(reduced);
    },
    getSnapshot() {
      return snapshot;
    },
    simulateContextLoss() {},
    projectFloorPoint() {
      return { x: 100, y: 100, visible: true };
    },
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const originalHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

afterEach(() => {
  if (originalHiddenDesc) {
    Object.defineProperty(Document.prototype, 'hidden', originalHiddenDesc);
  }
  // Remove instance override if set on document
  delete (document as unknown as { hidden?: boolean }).hidden;
});

describe('088A approved scene constants and neutral local avatar', () => {
  it('preserves approved lighting, camera framing and neutral local avatar defaults', () => {
    expect(PACE.walk).toBe(1.6);
    expect(PACE.fast).toBe(2.8);
    expect(MAX_FRAME_DT).toBe(0.1);
    expect(HALL_LIGHT.exposure).toBeCloseTo(0.64, 3);
    expect(HALL_LIGHT.sat).toBeCloseTo(0.84, 3);
    expect(DEFAULT_HALL_LAYOUT.spawn).toEqual([-0.1, -6.3, 180]);
    expect(DEFAULT_HALL_LAYOUT.views.hero.fov).toBe(45);
    expect(DEFAULT_HALL_LAYOUT.views.heroPhone.fov).toBe(62);
    expect(DEFAULT_LOCAL_AVATAR.hair).toBe('Tousled');
    expect(DEFAULT_LOCAL_AVATAR.top).toBe('Sweater');
    expect(DEFAULT_LOCAL_AVATAR.acc).toContain('Backpack');
  });
});

describe('088A navigation and obstacle avoidance', () => {
  const nav = createHallNavigation(SAMPLE_PLACES);

  it('distinguishes open aisle floor from tables, plants, columns and outer walls', () => {
    expect(nav.free(-0.1, -6.3)).toBe(true);
    expect(nav.free(0, 0)).toBe(true);
    expect(nav.free(0.4, 8.5)).toBe(true);

    // Table center and chair zone
    expect(nav.free(-2.85, -5.4)).toBe(false);
    expect(nav.free(2.95, 0.1)).toBe(false);
    // Plant
    expect(nav.free(-2.05, -8.22)).toBe(false);
    // Column along x = 5
    expect(nav.free(5, 0)).toBe(false);
    // Outside west/south walls
    expect(nav.free(-5.1, 0)).toBe(false);
    expect(nav.free(0, -10.9)).toBe(false);
  });

  it('slides along furniture without tunneling even on large movement steps', () => {
    const start: Vec2 = [-1.2, -5.4];
    expect(nav.free(start[0], start[1])).toBe(true);

    const moved = nav.step(start, -4.0, 0);
    expect(nav.free(moved[0], moved[1])).toBe(true);
    expect(moved[0]).toBeGreaterThan(-1.75);

    const diagonal = nav.step([-1.2, -5.4], -2.0, 1.5);
    expect(nav.free(diagonal[0], diagonal[1])).toBe(true);
    expect(diagonal[1]).toBeGreaterThan(-5.4);
  });

  it('computes an obstacle-free A* path around furniture', () => {
    const route = nav.path([-0.1, -6.3], [0.2, 2.0]);
    expect(route.length).toBeGreaterThan(0);
    const last = route[route.length - 1];
    expect(Math.hypot(last[0] - 0.2, last[1] - 2.0)).toBeLessThan(0.25);

    // Path target inside a table still resolves to a reachable free cell nearby
    const nearTable = nav.path([-0.1, -6.3], [-2.85, -5.4]);
    expect(nearTable.length).toBeGreaterThan(0);
    const end = nearTable[nearTable.length - 1];
    expect(nav.free(end[0], end[1])).toBe(true);
  });

  it('allows camera clearance over tables while blocking walls and columns', () => {
    expect(nav.isCameraClear(-2.85, -5.4)).toBe(true);
    expect(nav.isCameraClear(-5.1, 0)).toBe(false);
    expect(nav.isCameraClear(5.0, 0)).toBe(false);
  });
});

describe('088A movement, speed easing, joystick and click-to-walk', () => {
  const nav = createHallNavigation(SAMPLE_PLACES);

  it('walks at 1.6 m/s with WASD and eases to 2.8 m/s with Shift without overshooting', () => {
    const state = createMovementState(DEFAULT_HALL_LAYOUT.spawn);
    state.keys.add('up');

    const first = stepMovement(state, nav, 0.05);
    expect(first.moving).toBe(true);
    expect(first.startedMoving).toBe(true);
    expect(first.speed).toBeCloseTo(PACE.walk, 2);
    expect(first.pos[1]).toBeGreaterThan(-6.3);

    // Hold Shift: eases from 1.6 to 2.8 m/s over ~0.2 s
    state.keys.add('fast');
    let maxSpeed = 0;
    let timeToFast = 0;
    for (let i = 0; i < 40; i++) {
      const r = stepMovement(state, nav, 0.01);
      maxSpeed = Math.max(maxSpeed, r.speed);
      if (timeToFast === 0 && r.speed >= 2.795) {
        timeToFast = (i + 1) * 0.01;
      }
    }
    expect(maxSpeed).toBeLessThanOrEqual(PACE.fast + 0.001);
    expect(timeToFast).toBeGreaterThanOrEqual(0.15);
    expect(timeToFast).toBeLessThanOrEqual(0.25);

    // Release Shift: eases back down to 1.6 m/s
    state.keys.delete('fast');
    for (let i = 0; i < 30; i++) {
      stepMovement(state, nav, 0.01);
    }
    expect(state.speed).toBeCloseTo(PACE.walk, 2);

    // Release direction: stops promptly
    state.keys.clear();
    const stop = stepMovement(state, nav, 0.05);
    expect(stop.moving).toBe(false);
    expect(stop.stoppedMoving).toBe(true);
    expect(stop.speed).toBe(0);
  });

  it('rotates movement relative to camera yaw', () => {
    const state = createMovementState([0, 0, 180]);
    state.yaw = Math.PI / 2;
    state.keys.add('up');

    const res = stepMovement(state, nav, 0.1);
    expect(res.pos[0]).toBeLessThan(-0.1);
    expect(Math.abs(res.pos[1])).toBeLessThan(0.05);
  });

  it('supports analog joystick walking and full-rim fast movement with hysteresis', () => {
    expect(computeJoystickVector(0, -18, 36)).toEqual([0, 0.5]);
    const clamped = computeJoystickVector(0, -100, 36);
    expect(Math.hypot(clamped[0], clamped[1])).toBeCloseTo(1, 5);
    expect(clamped[1]).toBeCloseTo(1, 5);

    const state = createMovementState([0, -5, 180]);
    // Partial push -> walking pace (<= 1.6)
    state.stick = [0, 0.6];
    const slow = stepMovement(state, nav, 0.05);
    expect(slow.moving).toBe(true);
    expect(slow.speed).toBeLessThan(PACE.walk);

    // Full rim deflection (> 0.97) -> accelerates to 2.8 m/s
    state.stick = [0, 1];
    for (let i = 0; i < 30; i++) {
      stepMovement(state, nav, 0.01);
    }
    expect(state.rim).toBe(true);
    expect(state.speed).toBeCloseTo(PACE.fast, 2);

    // Slight pullback to 0.92 stays in fast rim via hysteresis (> 0.90)
    state.stick = [0, 0.92];
    stepMovement(state, nav, 0.05);
    expect(state.rim).toBe(true);

    // Pull back inside 0.85 exits rim and returns to walk pace
    state.stick = [0, 0.85];
    for (let i = 0; i < 30; i++) {
      stepMovement(state, nav, 0.01);
    }
    expect(state.rim).toBe(false);
    expect(state.speed).toBeLessThanOrEqual(PACE.walk + 0.01);

    // Release joystick stops
    state.stick = [0, 0];
    const stopped = stepMovement(state, nav, 0.05);
    expect(stopped.moving).toBe(false);
  });

  it('walks click-to-walk routes, hurries on long paths, slows near destination and cancels on key input', () => {
    const state = createMovementState([0, -6, 180]);
    const route = setWalkRoute(state, nav, [0, 0]);
    expect(route.length).toBeGreaterThan(0);
    expect(state.hurry).toBe(true);

    // Should accelerate above walk speed on a 6m route
    for (let i = 0; i < 30; i++) {
      stepMovement(state, nav, 0.01);
    }
    expect(state.speed).toBeGreaterThan(PACE.walk + 0.5);

    // Complete the route and check arrival + slowdown in the last metre
    let arrived = false;
    let speedNearGoal = 0;
    for (let i = 0; i < 200 && !arrived; i++) {
      const r = stepMovement(state, nav, 0.05);
      if (r.pos[1] > -0.6 && !r.arrived) {
        speedNearGoal = r.speed;
      }
      arrived = r.arrived;
    }
    expect(arrived).toBe(true);
    expect(speedNearGoal).toBeLessThanOrEqual(PACE.walk + 0.1);
    expect(Math.hypot(state.pos[0], state.pos[1])).toBeLessThan(0.15);

    // Manual input cancels an active click-to-walk route
    setWalkRoute(state, nav, [0, -6]);
    expect(state.route.length).toBeGreaterThan(0);
    state.keys.add('right');
    stepMovement(state, nav, 0.05);
    expect(state.route).toHaveLength(0);
  });
});

describe('088A timing, camera clipping, reduced motion and input guards', () => {
  const nav = createHallNavigation(SAMPLE_PLACES);

  it('clamps frame delta to 0.1s and zeroes paused or invalid deltas', () => {
    expect(clampFrameDelta(0.016, false)).toBeCloseTo(0.016, 5);
    expect(clampFrameDelta(2.4, false)).toBe(MAX_FRAME_DT);
    expect(clampFrameDelta(0.016, true)).toBe(0);
    expect(clampFrameDelta(-0.5, false)).toBe(0);
    expect(clampFrameDelta(Number.NaN, false)).toBe(0);
  });

  it('matches approved hero framing at spawn and pulls camera inward near walls', () => {
    const spawn2d: Vec2 = [DEFAULT_HALL_LAYOUT.spawn[0], DEFAULT_HALL_LAYOUT.spawn[1]];
    const heroPose = computeFollowCamera(
      spawn2d,
      0,
      DEFAULT_HALL_LAYOUT.views.hero,
      spawn2d,
      nav,
    );
    expect(heroPose.pos[0]).toBeCloseTo(0.28, 2);
    expect(heroPose.pos[1]).toBeCloseTo(1.9, 2);
    expect(heroPose.pos[2]).toBeCloseTo(10.62, 2);
    expect(heroPose.fov).toBe(45);

    const phonePose = computeFollowCamera(
      spawn2d,
      0,
      DEFAULT_HALL_LAYOUT.views.heroPhone,
      spawn2d,
      nav,
    );
    expect(phonePose.pos[1]).toBeCloseTo(2.05, 2);
    expect(phonePose.fov).toBe(62);

    // Near the west wall facing east: behind the avatar is outside the wall, so camera must pull in
    const nearWall = computeFollowCamera(
      [-4.2, 0],
      -Math.PI / 2,
      DEFAULT_HALL_LAYOUT.views.hero,
      spawn2d,
      nav,
    );
    expect(nearWall.pos[0]).toBeGreaterThan(-4.72);
  });

  it('snaps camera immediately under reduced motion and identifies cutaway plants', () => {
    const current = {
      pos: [0, 2, 10] as [number, number, number],
      look: [0, 0.6, 0] as [number, number, number],
      fov: 45,
    };
    const target = {
      pos: [2, 2, 8] as [number, number, number],
      look: [1, 0.6, -2] as [number, number, number],
      fov: 62,
    };

    const smooth = stepCamera(current, target, [0, 0], 0.016, false);
    expect(smooth.pos[0]).toBeGreaterThan(0);
    expect(smooth.pos[0]).toBeLessThan(2);

    const snapped = stepCamera(current, target, [0, 0], 0.016, true);
    expect(snapped.pos).toEqual(target.pos);
    expect(snapped.look).toEqual(target.look);
    expect(snapped.fov).toBe(target.fov);

    const cut = findCutawayPlants([0, -10], [0, -5], [
      [0.1, -7.5],
      [3.5, -7.5],
    ]);
    expect(cut).toEqual([[0.1, -7.5]]);
  });

  it('maps movement keys, ignores typing targets and resets all active input cleanly', () => {
    expect(mapMovementKey('KeyW')).toBe('up');
    expect(mapMovementKey('ArrowUp')).toBe('up');
    expect(mapMovementKey('KeyS')).toBe('down');
    expect(mapMovementKey('ArrowDown')).toBe('down');
    expect(mapMovementKey('KeyA')).toBe('left');
    expect(mapMovementKey('ArrowLeft')).toBe('left');
    expect(mapMovementKey('KeyD')).toBe('right');
    expect(mapMovementKey('ArrowRight')).toBe('right');
    expect(mapMovementKey('KeyE')).toBeNull();

    expect(shouldIgnoreKeyboardTarget('INPUT')).toBe(true);
    expect(shouldIgnoreKeyboardTarget('TEXTAREA')).toBe(true);
    expect(shouldIgnoreKeyboardTarget('SELECT')).toBe(true);
    expect(shouldIgnoreKeyboardTarget('DIV', true)).toBe(true);
    expect(shouldIgnoreKeyboardTarget('DIV', false, true)).toBe(true);
    expect(shouldIgnoreKeyboardTarget('DIV', false, false)).toBe(false);

    const state = createMovementState([0, 0, 180]);
    state.keys.add('up');
    state.keys.add('fast');
    state.stick = [0.5, 0.8];
    state.rim = true;
    state.route = [[0, 2]];
    resetMovementInput(state, { clearRoute: true });
    expect(state.keys.size).toBe(0);
    expect(state.stick).toEqual([0, 0]);
    expect(state.rim).toBe(false);
    expect(state.route).toEqual([]);
  });
});

describe('088A scene lifecycle guard', () => {
  it('invalidates stale loads, avoids duplicate frame loops and pauses on hide or context loss', () => {
    let starts = 0;
    let stops = 0;
    let clears = 0;
    const life = createSceneLifecycle({
      onStartLoop: () => {
        starts += 1;
      },
      onStopLoop: () => {
        stops += 1;
      },
      onClearInput: () => {
        clears += 1;
      },
    });

    const t1 = life.beginLoad();
    const t2 = life.beginLoad();
    expect(life.isCurrent(t1)).toBe(false);
    expect(life.isCurrent(t2)).toBe(true);
    expect(life.markReady(t1)).toBe(false);
    expect(life.markReady(t2)).toBe(true);

    // Idempotent start: no duplicate loops
    expect(life.startLoop()).toBe(true);
    expect(life.startLoop()).toBe(false);
    expect(starts).toBe(1);

    // Hide stops loop and clears input
    life.setHidden(true);
    expect(stops).toBe(1);
    expect(clears).toBe(1);
    expect(life.startLoop()).toBe(false);

    // Becoming visible restarts loop once
    life.setHidden(false);
    expect(starts).toBe(2);

    // Context loss pauses loop and clears input
    life.setContextLost(true);
    expect(stops).toBe(2);
    expect(clears).toBe(2);
    expect(life.startLoop()).toBe(false);

    // Dispose invalidates current token and prevents future starts
    life.dispose();
    expect(life.isCurrent(t2)).toBe(false);
    life.setContextLost(false);
    expect(life.startLoop()).toBe(false);
    expect(starts).toBe(2);
  });
});

describe('088A HallScene React component lifecycle and accessibility', () => {
  it('renders accessible loading + 2D exit, puts List view before the 3D stage and shows no fake presence', async () => {
    const gate = deferred<HallRuntime>();
    const runtime = makeFakeRuntime();
    const onExit2D = vi.fn();

    const runtimeLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async (opts) => {
          const r = await gate.promise;
          opts.onPhaseChange('ready');
          return r;
        },
      }),
    );

    render(React.createElement(HallScene, { runtimeLoader, onExit2D }));

    // Loading state is accessible and offers immediate 2D exit
    expect(screen.getByRole('status')).toHaveTextContent(/loading/i);
    const loadingExit = screen.getByRole('button', { name: /2d|list/i });
    fireEvent.click(loadingExit);
    expect(onExit2D).toHaveBeenCalledTimes(1);

    await act(async () => {
      gate.resolve(runtime);
      await gate.promise;
    });

    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    const stage = screen.getByRole('application', { name: /reading hall/i });
    const listBtn = screen.getByRole('button', { name: /list view/i });
    expect(listBtn.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // No fake live presence in rendered DOM
    const bodyText = document.body.textContent ?? '';
    expect(bodyText).not.toMatch(/\b\d+\s+online\b/i);
    expect(bodyText).not.toMatch(/\b(Minh|Linh|Mai|Friends)\b/);
  });

  it('prevents stale load callbacks on unmount and disposes cleanly on remount', async () => {
    const staleGate = deferred<HallRuntime>();
    const staleRuntime = makeFakeRuntime();

    const firstLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async () => staleGate.promise,
      }),
    );

    const { unmount } = render(React.createElement(HallScene, { runtimeLoader: firstLoader }));
    unmount();

    await act(async () => {
      staleGate.resolve(staleRuntime);
      await staleGate.promise;
    });

    expect(staleRuntime.disposeCalls).toBe(1);
    expect(staleRuntime.startCalls).toBe(0);

    // Mount -> unmount -> remount disposes first runtime and creates a clean second one
    const r1 = makeFakeRuntime();
    const r2 = makeFakeRuntime();
    let count = 0;
    const remountLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async (opts) => {
          const r = count++ === 0 ? r1 : r2;
          opts.onPhaseChange('ready');
          return r;
        },
      }),
    );

    const first = render(React.createElement(HallScene, { runtimeLoader: remountLoader }));
    await waitFor(() => expect(r1.startCalls).toBe(1));
    first.unmount();
    expect(r1.disposeCalls).toBe(1);

    const second = render(React.createElement(HallScene, { runtimeLoader: remountLoader }));
    await waitFor(() => expect(r2.startCalls).toBe(1));
    expect(r1.startCalls).toBe(1);
    second.unmount();
    expect(r2.disposeCalls).toBe(1);
  });

  it('handles focused WASD/Shift, accessible turn/recenter buttons, blur, hide and focus transfer', async () => {
    const runtime = makeFakeRuntime();
    const runtimeLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async (opts) => {
          opts.onPhaseChange('ready');
          return runtime;
        },
      }),
    );

    render(React.createElement(HallScene, { runtimeLoader }));
    await waitFor(() => expect(runtime.startCalls).toBe(1));

    const stage = screen.getByRole('application', { name: /reading hall/i });

    // Unfocused button keydown should NOT walk
    const listBtn = screen.getByRole('button', { name: /list view/i });
    listBtn.focus();
    fireEvent.keyDown(listBtn, { code: 'KeyW', key: 'w' });
    expect(runtime.keyEvents).toHaveLength(0);

    // Focused stage walks and supports Shift
    stage.focus();
    fireEvent.keyDown(stage, { code: 'KeyW', key: 'w', shiftKey: true });
    expect(runtime.keyEvents).toContainEqual(['up', true]);
    expect(runtime.keyEvents).toContainEqual(['fast', true]);

    // Accessible turn and recenter controls work and clear walk input on focus transfer
    const turnLeft = screen.getByRole('button', { name: /turn left/i });
    const turnRight = screen.getByRole('button', { name: /turn right/i });
    const recenter = screen.getByRole('button', { name: /recenter/i });
    fireEvent.blur(stage);
    expect(runtime.clearInputCalls).toBeGreaterThanOrEqual(1);

    fireEvent.click(turnLeft);
    fireEvent.click(turnRight);
    fireEvent.click(recenter);
    expect(runtime.turnDeltas.length).toBe(2);
    expect(runtime.turnDeltas[0]).toBeGreaterThan(0);
    expect(runtime.turnDeltas[1]).toBeLessThan(0);
    expect(runtime.recenterCalls).toBe(1);

    // Window blur clears input
    const clearsBeforeBlur = runtime.clearInputCalls;
    fireEvent(window, new Event('blur'));
    expect(runtime.clearInputCalls).toBeGreaterThan(clearsBeforeBlur);

    // Document hide pauses rendering and clears input; becoming visible resumes
    setDocumentHidden(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(runtime.pauseCalls).toBeGreaterThanOrEqual(1);

    setDocumentHidden(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(runtime.resumeCalls).toBeGreaterThanOrEqual(1);
  });

  it('shows accessible error and context-loss recovery with Retry and 2D exit', async () => {
    const onExit2D = vi.fn();
    let attempt = 0;
    let savedOpts: CreateHallRuntimeOptions | null = null;
    const goodRuntime = makeFakeRuntime();
    const phases: HallPhase[] = [];

    const flakyLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async (opts) => {
          attempt += 1;
          savedOpts = opts;
          if (attempt === 1) {
            throw new Error('Asset fetch failed');
          }
          opts.onPhaseChange('ready');
          return goodRuntime;
        },
      }),
    );

    render(
      React.createElement(HallScene, {
        runtimeLoader: flakyLoader,
        onExit2D,
        onPhaseChange: (p: HallPhase) => {
          phases.push(p);
        },
      }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/couldn.?t load|unavailable|error/i);

    fireEvent.click(screen.getByRole('button', { name: /continue in 2d|2d|list/i }));
    expect(onExit2D).toHaveBeenCalledTimes(1);

    // Retry recovers cleanly
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(goodRuntime.startCalls).toBe(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Context loss shows accessible alert and allows retry
    act(() => {
      savedOpts?.onPhaseChange('context-lost');
    });
    const lostAlert = await screen.findByRole('alert');
    expect(lostAlert).toHaveTextContent(/interrupted|context|unavailable/i);
    expect(phases).toContain('context-lost');
  });
});
