import probes from '../fixtures/096/probes.json';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HallScene,
  type CreateHallRuntimeOptions,
  type HallDebugSnapshot,
  type HallPhase,
  type HallRuntime,
  type HallRuntimeModule,
  type MoveKey,
} from '../../src/features/hall';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFakeRuntime(
  initialPhase: HallPhase = 'ready',
): HallRuntime & {
  phaseValue: HallPhase;
  startCalls: number;
  pauseCalls: number;
  resumeCalls: number;
  disposeCalls: number;
  clearInputCalls: number;
  clickPoints: Array<[number, number]>;
  joystickCalls: Array<[number, number]>;
  keyEvents: Array<[MoveKey, boolean]>;
} {
  const rt = {
    phaseValue: initialPhase,
    startCalls: 0,
    pauseCalls: 0,
    resumeCalls: 0,
    disposeCalls: 0,
    clearInputCalls: 0,
    clickPoints: [] as Array<[number, number]>,
    joystickCalls: [] as Array<[number, number]>,
    keyEvents: [] as Array<[MoveKey, boolean]>,
    start() {
      rt.startCalls += 1;
    },
    pause() {
      rt.pauseCalls += 1;
    },
    resume() {
      rt.resumeCalls += 1;
    },
    dispose() {
      rt.disposeCalls += 1;
    },
    setKey(key: MoveKey, down: boolean) {
      rt.keyEvents.push([key, down]);
    },
    clearInput() {
      rt.clearInputCalls += 1;
    },
    setJoystick(x: number, y: number) {
      rt.joystickCalls.push([x, y]);
    },
    turn() {},
    recenter() {},
    walkToClientPoint(clientX: number, clientY: number) {
      rt.clickPoints.push([clientX, clientY]);
      return true;
    },
    setReducedMotion() {},
    getSnapshot(): HallDebugSnapshot {
      return {
        phase: rt.phaseValue,
        pos: [-0.1, -6.3],
        yaw: 0,
        speed: 0,
        moving: false,
        activeRouteLength: 0,
        frameCount: 1,
        running: rt.phaseValue === 'ready',
        drawCalls: rt.phaseValue === 'ready' ? 59 : 0,
        triangles: rt.phaseValue === 'ready' ? 140450 : 0,
        geometries: 45,
        textures: 13,
        width: 1280,
        height: 720,
        reducedMotion: false,
      };
    },
    simulateContextLoss() {},
    projectFloorPoint() {
      return { x: 100, y: 100, visible: true };
    },
  };
  return rt;
}

const originalHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
const originalInnerWidth = window.innerWidth;
const originalResizeObserver = globalThis.ResizeObserver;
const originalWebGLRenderingContext = (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext;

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
  delete (document as unknown as { hidden?: boolean }).hidden;
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: originalInnerWidth,
  });
  globalThis.ResizeObserver = originalResizeObserver;
  if (originalWebGLRenderingContext === undefined) {
    delete (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext;
  } else {
    (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext =
      originalWebGLRenderingContext;
  }
  vi.restoreAllMocks();
});

describe('088A review regressions: early WebGL context loss during async load', () => {
  it('keeps HallScene in context-lost alert with Retry when context is lost while load is pending', async () => {
    const firstGate = deferred<HallRuntime>();
    const lostRuntime = makeFakeRuntime('context-lost');
    const recoveredRuntime = makeFakeRuntime('ready');
    const phases: HallPhase[] = [];
    let attempt = 0;
    let firstOpts: CreateHallRuntimeOptions | null = null;

    const runtimeLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async (opts) => {
          attempt += 1;
          if (attempt === 1) {
            firstOpts = opts;
            return firstGate.promise;
          }
          opts.onPhaseChange('ready');
          return recoveredRuntime;
        },
      }),
    );

    const { container } = render(
      <HallScene
        runtimeLoader={runtimeLoader}
        onPhaseChange={(phase) => {
          phases.push(phase);
        }}
      />,
    );

    await waitFor(() => expect(firstOpts).not.toBeNull());
    const canvasBefore = container.querySelector('canvas');
    expect(canvasBefore).not.toBeNull();

    // Context loss fires while avatar.glb / createHallRuntime is still pending
    act(() => {
      firstOpts?.onPhaseChange('context-lost', 'WebGL context lost');
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/3d view interrupted|context/i);
    expect(screen.getByRole('button', { name: /retry 3d/i })).toBeInTheDocument();

    // Pending load later resolves with the lost runtime — must NOT overwrite context-lost with ready or start loop
    await act(async () => {
      firstGate.resolve(lostRuntime);
      await firstGate.promise;
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/3d view interrupted|context/i);
    expect(screen.getByRole('button', { name: /retry 3d/i })).toBeInTheDocument();
    expect(lostRuntime.startCalls).toBe(0);
    expect(phases[phases.length - 1]).toBe('context-lost');

    // Retry 3D mounts a fresh canvas, disposes the lost runtime, and recovers to ready
    fireEvent.click(screen.getByRole('button', { name: /retry 3d/i }));
    await waitFor(() => expect(recoveredRuntime.startCalls).toBe(1));
    expect(lostRuntime.disposeCalls).toBe(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const canvasAfter = container.querySelector('canvas');
    expect(canvasAfter).not.toBe(canvasBefore);
  });

  it('guards webglcontextlost in sceneRuntime from renderer creation through pending avatar.glb load', async () => {
    vi.resetModules();

    const avatarGate = deferred<unknown>();
    let contextLostFlag = false;
    let animationLoopCalls = 0;
    let renderCalls = 0;
    let compileCalls = 0;

    (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext = function FakeGL() {};

    vi.doMock('three', async () => {
      const actual = await vi.importActual<typeof import('three')>('three');
      class FakeWebGLRenderer {
        toneMapping = 0;
        toneMappingExposure = 1;
        shadowMap = { enabled: false, type: 0 };
        info = {
          autoReset: true,
          render: { calls: 0, triangles: 0 },
          memory: { geometries: 0, textures: 0 },
          reset: vi.fn(),
        };
        setPixelRatio = vi.fn();
        setSize = vi.fn();
        setAnimationLoop = vi.fn((cb: (() => void) | null) => {
          if (cb) animationLoopCalls += 1;
        });
        compileAsync = vi.fn(async () => {
          compileCalls += 1;
        });
        render = vi.fn(() => {
          renderCalls += 1;
        });
        dispose = vi.fn();
        getContext = () => ({
          isContextLost: () => contextLostFlag,
          getExtension: () => null,
        });
      }
      return {
        ...actual,
        WebGLRenderer: FakeWebGLRenderer,
      };
    });

    vi.doMock('../../src/features/hall/worldLoader', () => ({
      ensureCustomToneMapping: vi.fn(),
      loadHallWorld: vi.fn(async () => ({
        root: { removeFromParent: vi.fn() },
        sun: {},
        env: {},
        places: { ...probes,
          lamps: [],
          sign: [[-4.81, 0, 3.3, 1.3]],
          plants: [],
          props: {},
          tables: { L1: [-2.85, -5.4] },
          seats: {},
          grid: [1, 1, 1, 0, 0, 1],
          v: [1, 1, 1],
        },
        palette: {},
        probeAt: vi.fn(),
        cull: vi.fn(),
        hidePlants: vi.fn(),
        dispose: vi.fn(),
      })),
    }));

    vi.doMock('../../src/features/hall/avatarLoader', () => ({
      loadAvatarFactory: vi.fn(async () => avatarGate.promise),
    }));

    try {
      const { createHallRuntime } = await import('../../src/features/hall/sceneRuntime');
      const stage = document.createElement('div');
      const canvas = document.createElement('canvas');
      stage.appendChild(canvas);

      const phases: HallPhase[] = [];
      const runtimePromise = createHallRuntime({
        canvas,
        stage,
        onPhaseChange: (phase) => {
          phases.push(phase);
        },
      });

      // Wait until loadAvatarFactory is awaiting avatar.glb
      await waitFor(() => expect(phases).toEqual([]));
      await Promise.resolve();
      await Promise.resolve();

      // Lose WebGL context while avatar.glb is still pending
      contextLostFlag = true;
      const lostEvent = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(lostEvent);

      expect(lostEvent.defaultPrevented).toBe(true);
      expect(phases).toContain('context-lost');

      // Now let avatar.glb finish resolving
      avatarGate.resolve({
        createAvatar: () => ({
          root: { position: { copy: vi.fn(), set: vi.fn(), x: 0, y: 0, z: 0 }, rotation: { y: 0 } },
          mesh: {},
          mixer: { update: vi.fn() },
          play: vi.fn(),
          stride: vi.fn(),
          light: vi.fn(),
          lod: vi.fn(),
          dispose: vi.fn(),
        }),
        dispose: vi.fn(),
      });

      const runtime = await runtimePromise;
      expect(runtime.getSnapshot().phase).toBe('context-lost');
      expect(runtime.getSnapshot().running).toBe(false);
      expect(runtime.getSnapshot().drawCalls).toBe(0);
      expect(phases).not.toContain('ready');
      expect(compileCalls).toBe(0);
      expect(renderCalls).toBe(0);

      // Starting loop while lost must remain a no-op
      runtime.start();
      expect(runtime.getSnapshot().running).toBe(false);
      expect(animationLoopCalls).toBe(0);

      runtime.dispose();
    } finally {
      vi.doUnmock('three');
      vi.doUnmock('../../src/features/hall/worldLoader');
      vi.doUnmock('../../src/features/hall/avatarLoader');
      vi.resetModules();
    }
  });
});

describe('088A review regressions: gesture cancellation on focus transfer, blur, hide and resize', () => {
  it('cancels captured canvas pointer and does not walk on release after focusing List view, blur or hide', async () => {
    const runtime = makeFakeRuntime('ready');
    const runtimeLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async (opts) => {
          opts.onPhaseChange('ready');
          return runtime;
        },
      }),
    );

    const { container } = render(<HallScene runtimeLoader={runtimeLoader} />);
    await waitFor(() => expect(runtime.startCalls).toBe(1));

    const canvas = container.querySelector('canvas');
    expect(canvas).not.toBeNull();
    const stage = screen.getByRole('application', { name: /reading hall/i });
    const listBtn = screen.getByRole('button', { name: /list view/i });

    const captured = new Set<number>();
    const releaseSpy = vi.fn((id: number) => {
      captured.delete(id);
    });
    canvas!.setPointerCapture = vi.fn((id: number) => {
      captured.add(id);
    });
    canvas!.hasPointerCapture = vi.fn((id: number) => captured.has(id));
    canvas!.releasePointerCapture = releaseSpy;

    // 1. Canvas press -> focus List view -> release must NOT walk
    fireEvent.pointerDown(canvas!, { pointerId: 11, button: 0, clientX: 320, clientY: 320 });
    expect(captured.has(11)).toBe(true);

    act(() => {
      listBtn.focus();
    });
    fireEvent.blur(stage);
    expect(releaseSpy).toHaveBeenCalledWith(11);

    fireEvent.pointerUp(canvas!, { pointerId: 11, button: 0, clientX: 320, clientY: 320 });
    expect(runtime.clickPoints).toHaveLength(0);

    // 2. Canvas press -> window blur -> release must NOT walk
    fireEvent.pointerDown(canvas!, { pointerId: 12, button: 0, clientX: 340, clientY: 340 });
    fireEvent(window, new Event('blur'));
    expect(releaseSpy).toHaveBeenCalledWith(12);
    fireEvent.pointerUp(canvas!, { pointerId: 12, button: 0, clientX: 340, clientY: 340 });
    expect(runtime.clickPoints).toHaveLength(0);

    // 3. Canvas press -> document hidden -> release must NOT walk
    fireEvent.pointerDown(canvas!, { pointerId: 13, button: 0, clientX: 360, clientY: 360 });
    setDocumentHidden(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(releaseSpy).toHaveBeenCalledWith(13);
    setDocumentHidden(false);
    fireEvent(document, new Event('visibilitychange'));
    fireEvent.pointerUp(canvas!, { pointerId: 13, button: 0, clientX: 360, clientY: 360 });
    expect(runtime.clickPoints).toHaveLength(0);
  });

  it('stops joystick movement when joystick unmounts during resize from 375px to 1024px', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 375,
    });

    const resizeCallbacks: ResizeObserverCallback[] = [];
    class ControllableResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        resizeCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = ControllableResizeObserver as unknown as typeof ResizeObserver;

    const runtime = makeFakeRuntime('ready');
    const runtimeLoader = vi.fn(
      async (): Promise<HallRuntimeModule> => ({
        createHallRuntime: async (opts) => {
          opts.onPhaseChange('ready');
          return runtime;
        },
      }),
    );

    render(<HallScene runtimeLoader={runtimeLoader} />);
    await waitFor(() => expect(runtime.startCalls).toBe(1));

    const joystick = screen.getByRole('application', { name: /joystick/i });
    joystick.getBoundingClientRect = () => ({
      left: 100,
      top: 600,
      width: 80,
      height: 80,
      right: 180,
      bottom: 680,
      x: 100,
      y: 600,
      toJSON: () => ({}),
    });

    const captured = new Set<number>();
    joystick.setPointerCapture = vi.fn((id: number) => {
      captured.add(id);
    });
    joystick.hasPointerCapture = vi.fn((id: number) => captured.has(id));
    joystick.releasePointerCapture = vi.fn((id: number) => {
      captured.delete(id);
    });

    // Hold joystick at full rim (fast 2.8 m/s)
    fireEvent.pointerDown(joystick, { pointerId: 21, clientX: 140, clientY: 560 });
    expect(runtime.joystickCalls[runtime.joystickCalls.length - 1]).toEqual([0, 1]);

    // Resize from 375px to 1024px while joystick is still held -> joystick unmounts
    const clearsBefore = runtime.clearInputCalls;
    act(() => {
      for (const cb of resizeCallbacks) {
        cb(
          [
            {
              contentRect: { width: 1024, height: 768 } as DOMRectReadOnly,
            } as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        );
      }
    });

    await waitFor(() => {
      expect(screen.queryByRole('application', { name: /joystick/i })).not.toBeInTheDocument();
    });

    // Joystick input must be zeroed immediately so avatar cannot stay stuck moving at 2.8 m/s
    expect(runtime.joystickCalls[runtime.joystickCalls.length - 1]).toEqual([0, 0]);
    expect(runtime.clearInputCalls).toBeGreaterThan(clearsBefore);
  });
});
