import { DEFAULT_HALL_LAYOUT } from './sampleLayout';
import type {
  CameraPose,
  CameraViewPreset,
  HallNavigation,
  MoveDirection,
  MovementState,
  MovementStepResult,
  Vec2,
  Vec3,
} from './types';

export const PACE = { walk: 1.6, fast: 2.8 } as const;
export const MAX_FRAME_DT = 0.1;
export const DRAG_THRESHOLD_PX = 7;
export const DRAG_YAW_PER_PX = 0.005;
export const TURN_BUTTON_STEP = 0.5;

const SPEED_EASE = (PACE.fast - PACE.walk) / 0.2;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function toward(current: number, target: number, step: number): number {
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}

function headingOf(dx: number, dy: number): number {
  return Math.atan2(dx, -dy);
}

function turnHeading(current: number, target: number, dt: number): number {
  const diff = ((target - current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return current + diff * Math.min(1, dt * 10);
}

function remainingRouteLength(pos: Vec2, route: readonly Vec2[]): number {
  let len = 0;
  let prev = pos;
  for (const pt of route) {
    len += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
    prev = pt;
  }
  return len;
}

/**
 * Initializes movement state at the given Blender spawn `[x, y, headingDeg]`.
 */
export function createMovementState(
  spawn: readonly [number, number, number] = DEFAULT_HALL_LAYOUT.spawn,
): MovementState {
  return {
    keys: new Set(),
    stick: [0, 0],
    yaw: 0,
    pos: [spawn[0], spawn[1]],
    heading: (spawn[2] * Math.PI) / 180,
    speed: 0,
    moving: false,
    rim: false,
    route: [],
    hurry: false,
    dir: [0, 0],
  };
}

/**
 * Clamps per-frame delta seconds to avoid tunneling spikes and zeroes paused/invalid frames.
 */
export function clampFrameDelta(rawSeconds: number, paused: boolean): number {
  if (paused || !Number.isFinite(rawSeconds) || rawSeconds <= 0) return 0;
  return Math.min(MAX_FRAME_DT, rawSeconds);
}

/**
 * Maps WASD and Arrow key codes to movement directions.
 */
export function mapMovementKey(code: string): MoveDirection | null {
  switch (code) {
    case 'KeyW':
    case 'ArrowUp':
      return 'up';
    case 'KeyS':
    case 'ArrowDown':
      return 'down';
    case 'KeyA':
    case 'ArrowLeft':
      return 'left';
    case 'KeyD':
    case 'ArrowRight':
      return 'right';
    default:
      return null;
  }
}

/**
 * Returns true when keyboard events belong to text entry or an open dialog.
 */
export function shouldIgnoreKeyboardTarget(
  tagName: string,
  isContentEditable = false,
  insideDialog = false,
): boolean {
  const upper = tagName.toUpperCase();
  return upper === 'INPUT' || upper === 'TEXTAREA' || upper === 'SELECT' || isContentEditable || insideDialog;
}

/**
 * Clears held keys and joystick input, and optionally clears any active click-to-walk route.
 */
export function resetMovementInput(
  state: MovementState,
  options: { clearRoute?: boolean } = {},
): void {
  state.keys.clear();
  state.stick = [0, 0];
  state.rim = false;
  if (options.clearRoute) {
    state.route = [];
    state.hurry = false;
  }
}

/**
 * Normalizes screen-space joystick offsets into a clamped `[-1, 1]` floor input vector.
 */
export function computeJoystickVector(dxPx: number, dyPx: number, radiusPx: number): Vec2 {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx) || !Number.isFinite(radiusPx) || radiusPx <= 0) {
    return [0, 0];
  }
  let nx = dxPx / radiusPx;
  let ny = -dyPx / radiusPx;
  const len = Math.hypot(nx, ny);
  if (len > 1) {
    nx /= len;
    ny /= len;
  }
  return [nx === 0 ? 0 : nx, ny === 0 ? 0 : ny];
}

/**
 * Plans an A* route from the avatar's current position to the target floor coordinate.
 */
export function setWalkRoute(
  state: MovementState,
  nav: HallNavigation,
  target: Vec2,
): Vec2[] {
  const planned = nav.path(state.pos, target);
  state.route = planned.map(([x, y]) => [x, y]);
  state.hurry = remainingRouteLength(state.pos, state.route) > 3.5;
  return state.route;
}

/**
 * Advances avatar movement for one clamped frame step.
 */
export function stepMovement(
  state: MovementState,
  nav: HallNavigation,
  dt: number,
): MovementStepResult {
  if (dt <= 0) {
    return {
      pos: [state.pos[0], state.pos[1]],
      deltaPos: [0, 0],
      heading: state.heading,
      speed: state.speed,
      moving: state.moving,
      startedMoving: false,
      stoppedMoving: false,
      arrived: false,
    };
  }

  let dx = 0;
  let dy = 0;
  if (state.keys.has('up')) dy += 1;
  if (state.keys.has('down')) dy -= 1;
  if (state.keys.has('left')) dx -= 1;
  if (state.keys.has('right')) dx += 1;

  const typed = Math.hypot(dx, dy) > 0;
  const push = Math.hypot(state.stick[0], state.stick[1]);
  state.rim = push > (state.rim ? 0.9 : 0.97);
  if (!typed) {
    dx = state.stick[0];
    dy = state.stick[1];
  }

  const inputLen = Math.hypot(dx, dy);
  let goal = 0;
  if (inputLen > 0.12) {
    if (state.route.length > 0) {
      state.route = [];
      state.hurry = false;
    }
    const c = Math.cos(state.yaw);
    const s = Math.sin(state.yaw);
    state.dir = [(dx * c - dy * s) / inputLen, (dx * s + dy * c) / inputLen];
    goal = typed
      ? state.keys.has('fast')
        ? PACE.fast
        : PACE.walk
      : state.rim
        ? PACE.fast
        : Math.min(1, push / 0.9) * PACE.walk;
  } else if (state.route.length > 0) {
    goal = state.hurry && remainingRouteLength(state.pos, state.route) > 1.3 ? PACE.fast : PACE.walk;
  }

  state.speed =
    state.speed < PACE.walk || (goal < 0.1 && state.speed <= PACE.walk)
      ? Math.min(goal, PACE.walk)
      : toward(state.speed, goal, SPEED_EASE * dt * (goal > 0 ? 1 : 2));

  const wasMoving = state.moving;
  if (state.speed < 0.05) {
    state.speed = 0;
    state.moving = false;
    return {
      pos: [state.pos[0], state.pos[1]],
      deltaPos: [0, 0],
      heading: state.heading,
      speed: 0,
      moving: false,
      startedMoving: false,
      stoppedMoving: wasMoving,
      arrived: false,
    };
  }

  const prevPos: Vec2 = [state.pos[0], state.pos[1]];
  let nextPos: Vec2 = [prevPos[0], prevPos[1]];
  let dist = state.speed * dt;
  let arrived = false;

  if (state.route.length > 0) {
    while (state.route.length > 0 && dist > 0) {
      const targetPt = state.route[0];
      const segLen = Math.hypot(targetPt[0] - nextPos[0], targetPt[1] - nextPos[1]);
      if (segLen > 1e-4) {
        state.dir = [(targetPt[0] - nextPos[0]) / segLen, (targetPt[1] - nextPos[1]) / segLen];
      }
      if (segLen <= dist) {
        nextPos = [targetPt[0], targetPt[1]];
        state.route.shift();
        dist -= segLen;
      } else {
        nextPos = [nextPos[0] + state.dir[0] * dist, nextPos[1] + state.dir[1] * dist];
        dist = 0;
      }
    }
    arrived = state.route.length === 0;
  } else {
    nextPos = nav.step(prevPos, state.dir[0] * dist, state.dir[1] * dist);
  }

  state.pos = nextPos;
  state.heading = turnHeading(state.heading, headingOf(state.dir[0], state.dir[1]), dt);

  const deltaX = nextPos[0] - prevPos[0];
  const deltaY = nextPos[1] - prevPos[1];
  const actualSpeed = Math.hypot(deltaX, deltaY) / Math.max(dt, 1e-4);

  if (arrived) {
    state.hurry = false;
    state.speed = 0;
    state.moving = false;
  } else if (actualSpeed > 0.1) {
    state.moving = true;
  } else {
    state.speed = Math.min(state.speed, PACE.walk);
    state.moving = false;
  }

  return {
    pos: [nextPos[0], nextPos[1]],
    deltaPos: [deltaX, deltaY],
    heading: state.heading,
    speed: arrived ? actualSpeed : state.speed,
    moving: state.moving,
    startedMoving: !wasMoving && state.moving,
    stoppedMoving: wasMoving && !state.moving,
    arrived,
  };
}

/**
 * Computes the follow camera pose in Three.js world coordinates with wall pull-in.
 */
export function computeFollowCamera(
  pos: Vec2,
  yaw: number,
  view: CameraViewPreset,
  spawn: Vec2,
  nav: HallNavigation,
): CameraPose {
  const [x, y] = pos;
  const back = spawn[1] - view.eye[1];
  const up = view.eye[2];
  const side = view.eye[0] - spawn[0];
  const fwd = view.look[1] - spawn[1];
  const lxOffset = view.look[0] - spawn[0];
  const lz = view.look[2];

  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const turn = (dx: number, dy: number): Vec2 => [x + dx * c - dy * s, y + dx * s + dy * c];
  const [ex, ey] = turn(side, -back);

  let k = 1;
  for (let i = 1; i <= 24; i++) {
    const t = i / 24;
    const cx = x + (ex - x) * t;
    const cy = y + (ey - y) * t;
    if (!nav.isCameraClear(cx, clamp(cy, -10.44, 99)) || cy < -10.66) {
      k = Math.max(0.08, (i - 1) / 24);
      break;
    }
  }
  if (Math.abs(ey + 10.62) < 0.02 && Math.abs(yaw) < 0.01) {
    k = 1;
  }

  const [lx, ly] = turn(lxOffset, fwd);
  return {
    pos: [x + (ex - x) * k, 1.45 + (up - 1.45) * k, -(y + (ey - y) * k)],
    look: [lx, lz, -ly],
    fov: view.fov,
  };
}

/**
 * Smoothly steps or immediately snaps the camera pose toward the target pose.
 */
export function stepCamera(
  current: CameraPose,
  target: CameraPose,
  deltaPos: Vec2,
  dt: number,
  reducedMotion: boolean,
): CameraPose {
  if (reducedMotion) {
    return {
      pos: [target.pos[0], target.pos[1], target.pos[2]],
      look: [target.look[0], target.look[1], target.look[2]],
      fov: target.fov,
    };
  }

  const basePos: Vec3 = [current.pos[0] + deltaPos[0], current.pos[1], current.pos[2] - deltaPos[1]];
  const baseLook: Vec3 = [current.look[0] + deltaPos[0], current.look[1], current.look[2] - deltaPos[1]];
  if (dt <= 0) {
    return { pos: basePos, look: baseLook, fov: current.fov };
  }

  const k = 1 - Math.exp(-dt * 9);
  return {
    pos: [
      basePos[0] + (target.pos[0] - basePos[0]) * k,
      basePos[1] + (target.pos[1] - basePos[1]) * k,
      basePos[2] + (target.pos[2] - basePos[2]) * k,
    ],
    look: [
      baseLook[0] + (target.look[0] - baseLook[0]) * k,
      baseLook[1] + (target.look[1] - baseLook[1]) * k,
      baseLook[2] + (target.look[2] - baseLook[2]) * k,
    ],
    fov: current.fov + (target.fov - current.fov) * k,
  };
}

/**
 * Identifies plants lying directly along the camera-to-avatar sightline for temporary cutaway hiding.
 */
export function findCutawayPlants(
  camPos: Vec2,
  avatarPos: Vec2,
  plants: readonly Vec2[],
): Vec2[] {
  const dx = avatarPos[0] - camPos[0];
  const dy = avatarPos[1] - camPos[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return [];

  return plants
    .filter(([x, y]) => {
      const t = clamp(((x - camPos[0]) * dx + (y - camPos[1]) * dy) / lenSq, 0, 1);
      return t > 0.04 && t < 0.97 && Math.hypot(camPos[0] + dx * t - x, camPos[1] + dy * t - y) < 0.55;
    })
    .map(([x, y]) => [x, y]);
}
