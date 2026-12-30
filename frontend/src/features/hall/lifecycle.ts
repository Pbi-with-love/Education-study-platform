import type { SceneLifecycle, SceneLifecycleHooks, SceneLifecycleState } from './types';

/**
 * Guards async scene loading, loop start/pause transitions, and disposal against stale callbacks.
 */
export function createSceneLifecycle(hooks: SceneLifecycleHooks): SceneLifecycle {
  let token = 0;
  let ready = false;
  let running = false;
  let hidden = false;
  let contextLost = false;
  let disposed = false;

  const stopLoop = (): boolean => {
    if (!running) return false;
    running = false;
    hooks.onStopLoop();
    return true;
  };

  const beginLoad = (): number => {
    if (disposed) return token;
    token += 1;
    ready = false;
    stopLoop();
    return token;
  };

  const isCurrent = (candidate: number): boolean => !disposed && candidate > 0 && candidate === token;

  const markReady = (candidate: number): boolean => {
    if (!isCurrent(candidate)) return false;
    ready = true;
    return true;
  };

  const startLoop = (): boolean => {
    if (disposed || !ready || hidden || contextLost || running) return false;
    running = true;
    hooks.onStartLoop();
    return true;
  };

  const resumeIfActive = (): void => {
    if (disposed || !ready || hidden || contextLost || running) return;
    running = true;
    (hooks.onResumeLoop ?? hooks.onStartLoop)();
  };

  const setHidden = (nextHidden: boolean): void => {
    if (disposed || hidden === nextHidden) return;
    hidden = nextHidden;
    if (hidden) {
      hooks.onClearInput();
      stopLoop();
    } else {
      resumeIfActive();
    }
  };

  const setContextLost = (lost: boolean): void => {
    if (disposed || contextLost === lost) return;
    contextLost = lost;
    if (contextLost) {
      hooks.onClearInput();
      stopLoop();
    } else {
      resumeIfActive();
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    ready = false;
    token += 1;
    hooks.onClearInput();
    stopLoop();
  };

  const getState = (): SceneLifecycleState => ({
    token,
    ready,
    running,
    hidden,
    contextLost,
    disposed,
  });

  return {
    beginLoad,
    isCurrent,
    markReady,
    setHidden,
    setContextLost,
    startLoop,
    stopLoop,
    dispose,
    getState,
  };
}
