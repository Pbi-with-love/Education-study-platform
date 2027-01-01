import * as THREE from 'three';

import { loadAvatarFactory, type HallAvatarInstance, type LoadedAvatarFactory } from './avatarLoader';
import {
  createContactShadow,
  createHallLabels,
  createLampHalos,
  createSunShafts,
  createTargetRing,
  type HallLabelEntry,
} from './effects';
import {
  PACE,
  clampFrameDelta,
  computeFollowCamera,
  createMovementState,
  findCutawayPlants,
  resetMovementInput,
  setWalkRoute,
  stepCamera,
  stepMovement,
} from './movement';
import { isHallPhone, rankSeatedDraws, seatedDrawLimits } from './drawnSeats';
import { createHallNavigation } from './navigation';
import { DEFAULT_HALL_LAYOUT, DEFAULT_LOCAL_AVATAR } from './sampleLayout';
import type {
  CameraPose,
  CreateHallRuntimeOptions,
  HallAvatarAppearance,
  HallDebugSnapshot,
  HallBox,
  HallSolid,
  HallFrameProjection,
  HallPhase,
  HallPlaces,
  HallProjectedAnchor,
  HallScreenBox,
  HallRuntime,
  HallSeatedPerson,
  MoveKey,
  MovementState,
  Vec2,
  Vec3,
} from './types';
import { DRAWN_CHAIRS } from './seatIndex';
import { tableSignEntries } from './signs';
import { distanceToSolid, tableApproaches, tableSolids } from './tableGeometry';
import { loadHallWorld, type LoadedHallWorld } from './worldLoader';

class HallUnsupportedError extends Error {
  readonly code = 'UNSUPPORTED';

  constructor(message: string) {
    super(message);
    this.name = 'HallUnsupportedError';
  }
}

// Every free spot around a table is within this distance of its top.
const BESIDE_M = 0.6;

function disposeAvatar(avatar: HallAvatarInstance): void {
  // avatar.dispose() keeps the bone texture of the skeleton.
  avatar.mesh.skeleton?.dispose();
  avatar.dispose();
}

function tablesKey(tables: Record<string, string | null>): string {
  return JSON.stringify(Object.entries(tables).sort());
}

function normalizeBaseUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

function setSolidBox(box: THREE.Box3, [x, y, hx, hy = hx]: HallSolid, height: number): void {
  box.min.set(x - hx, 0, -y - hy);
  box.max.set(x + hx, height, -y + hy);
}

function floorElevation(x: number): number {
  return Math.abs(x) < 1.2 ? 0.014 : 0;
}

function blenderToThree(x: number, y: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

function disposeMeshResources(obj: THREE.Object3D): void {
  if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.InstancedMesh) {
    obj.geometry.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      if ('map' in m && m.map instanceof THREE.Texture) {
        m.map.dispose();
      }
      m.dispose();
    }
  }
}

/**
 * Creates the interactive Three.js reading hall runtime attached to the supplied canvas and stage.
 */
export async function createHallRuntime(options: CreateHallRuntimeOptions): Promise<HallRuntime> {
  const { canvas, stage, signal, onPhaseChange } = options;
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const layout = options.layout ?? DEFAULT_HALL_LAYOUT;
  const avatarAppearance = options.avatar ?? DEFAULT_LOCAL_AVATAR;
  const baseUrl = normalizeBaseUrl(options.assetBaseUrl ?? '/hall/');

  if (typeof WebGLRenderingContext === 'undefined') {
    onPhaseChange('unsupported', 'WebGL is unavailable in this browser.');
    throw new HallUnsupportedError('WebGL is unavailable in this browser.');
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to initialize WebGL renderer.';
    onPhaseChange('unsupported', message);
    throw new HallUnsupportedError(message);
  }

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe9d9a8);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);

  let world: LoadedHallWorld | null = null;
  let avatarFactory: LoadedAvatarFactory | null = null;
  let localAvatar: HallAvatarInstance | null = null;
  const seatedPeople = new Map<string, { anchorId: string; avatar: HallAvatarInstance; detailed: boolean; lookKey: string }>();
  const spareAvatars: { avatar: HallAvatarInstance; lookKey: string }[] = [];
  let paintedTables = tablesKey(layout.tables);
  let skippedSeconds = 0;
  let requestedSeated: readonly HallSeatedPerson[] = [];
  let maxSeated = Infinity;
  let tableBoxes: Record<string, HallBox[]> = {};
  let halosMesh: THREE.Points | null = null;
  let shaftsMesh: THREE.Mesh | null = null;
  let contactsMesh: THREE.InstancedMesh | null = null;
  let labelsMesh: THREE.Mesh | null = null;
  let ringMesh: THREE.Mesh | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let nav: ReturnType<typeof createHallNavigation> | null = null;
  let places: HallPlaces | null = null;
  const timer = new THREE.Timer();
  let timerConnected = false;

  let disposed = false;
  let contextLost = false;
  let contextLostNotified = false;
  let initialized = false;
  let movement: MovementState | null = null;
  let tableWalk: { route: Vec2[]; done: (arrived: boolean) => void } | null = null;
  let phase: HallPhase = 'loading';
  let running = false;
  let paused = false;
  let frameCount = 0;
  let reducedMotion = Boolean(options.reducedMotion);
  let width = Math.max(1, stage.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024));
  let height = Math.max(1, stage.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720));

  let frameCb: ((projection: HallFrameProjection) => void) | null = null;
  let tablePickCb: ((anchorId: string) => void) | null = null;
  let nearestChangeCb: ((anchorId: string | null) => void) | null = null;
  let currentNearestAnchor: string | null = null;
  let nearestCheckElapsed = 0;
  let roomAnchors: ReadonlySet<string> | null = null;
  let idleSeconds = 0;
  let idleSkipToggle = false;
  let slowSeconds = 0;
  let slowStep1Applied = false;
  let slowStep2Notified = false;
  let labelRevision = 0;
  let syncSizeFn: (() => void) | null = null;
  let snapCameraFn: (() => void) | null = null;
  let emitProjectionFn: ((cameraMoved: boolean) => void) | null = null;
  let rebuildSeatedFn: (() => void) | null = null;
  let checkNearestFn: (() => void) | null = null;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const tableBox = new THREE.Box3();
  const occluderBox = new THREE.Box3();
  const hitPoint = new THREE.Vector3();
  const occludeDir = new THREE.Vector3();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const lastCamPos = new THREE.Vector3(NaN, NaN, NaN);
  const lastCamQuat = new THREE.Quaternion(NaN, NaN, NaN, NaN);
  let tickHandler: (() => void) | null = null;

  // Sitting down (spec 100). The pose is held after `done` until the learner walks again.
  const PULL_S = 0.32;
  const SIT_S = 2; // the SitDown clip
  const PULL_M = 0.24;
  let sit: { key: string; pose: Vec3; from: Vec2; heading: number; started: number; down: boolean; done: (() => void) | null } | null = null;
  const endSit = (): void => {
    const done = sit?.done;
    if (sit) sit.done = null;
    done?.();
  };

  const isContextLostNow = (): boolean =>
    contextLost || Boolean(renderer.getContext?.()?.isContextLost?.());

  // Any other input replaces or empties the route array; walking it through empties the same one.
  const settleTableWalk = (): void => {
    if (!tableWalk || !movement) return;
    const { route, done } = tableWalk;
    const replaced = movement.route !== route;
    if (!replaced && route.length > 0) return;
    tableWalk = null;
    done(!replaced);
  };

  const showRing = (route: Vec2[]): void => {
    const dest = route[route.length - 1];
    if (!ringMesh) return;
    ringMesh.position.copy(blenderToThree(dest[0], dest[1], floorElevation(dest[0]) + 0.012));
    ringMesh.visible = true;
  };

  const enterContextLost = (notifyIfNeeded: boolean): void => {
    contextLost = true;
    phase = 'context-lost';
    paused = true;
    running = false;
    renderer.setAnimationLoop(null);
    if (movement) {
      resetMovementInput(movement, { clearRoute: true });
    }
    settleTableWalk();
    endSit();
    if (notifyIfNeeded && !contextLostNotified) {
      contextLostNotified = true;
      onPhaseChange('context-lost', 'WebGL context lost');
    }
  };

  const onContextLost = (event: Event): void => {
    event.preventDefault();
    if (disposed) return;
    contextLostNotified = true;
    enterContextLost(false);
    onPhaseChange('context-lost', 'WebGL context lost');
  };

  const onContextRestored = (): void => {
    if (disposed || !initialized || phase !== 'context-lost') return;
    contextLost = false;
    contextLostNotified = false;
    phase = 'ready';
    paused = false;
    onPhaseChange('ready');
  };

  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const tick = (): void => {
    if (disposed || paused || isContextLostNow()) return;
    tickHandler?.();
  };

  const cleanupPartial = (): void => {
    if (disposed) return;
    disposed = true;
    endSit();
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    resizeObserver?.disconnect();
    if (timerConnected) {
      timer.disconnect();
      timerConnected = false;
    }
    timer.dispose();
    renderer.setAnimationLoop(null);
    if (halosMesh) disposeMeshResources(halosMesh);
    if (shaftsMesh) disposeMeshResources(shaftsMesh);
    if (contactsMesh) disposeMeshResources(contactsMesh);
    if (labelsMesh) disposeMeshResources(labelsMesh);
    if (ringMesh) disposeMeshResources(ringMesh);
    for (const s of seatedPeople.values()) disposeAvatar(s.avatar);
    seatedPeople.clear();
    for (const { avatar } of spareAvatars.splice(0)) disposeAvatar(avatar);
    if (localAvatar) disposeAvatar(localAvatar);
    avatarFactory?.dispose();
    world?.dispose();
    scene.clear();
    renderer.dispose();
  };

  const paintLabels = (tables: Record<string, string | null>, activePlaces: HallPlaces) => {
    const entries: HallLabelEntry[] = tableSignEntries(activePlaces, tables);
    const hanging = activePlaces.sign[0];
    if (hanging) {
      const [x, y, z, scale] = hanging;
      entries.push({
        text: layout.subject,
        width: 0.86 * scale,
        matrix: new THREE.Matrix4().setPosition(
          blenderToThree(x + 0.62 * scale, y - 0.034 * scale, z - 0.14 * scale),
        ),
      });
    }
    return createHallLabels(entries, { color: activePlaces.light.sign });
  };

  const createRuntimeHandle = (): HallRuntime => ({
    start() {
      if (disposed || running || !initialized || phase === 'context-lost' || isContextLostNow()) {
        return;
      }
      running = true;
      paused = false;
      timer.reset();
      renderer.setAnimationLoop(tick);
    },
    pause() {
      if (disposed) return;
      paused = true;
      running = false;
      renderer.setAnimationLoop(null);
    },
    resume() {
      if (disposed || running || !initialized || phase === 'context-lost' || isContextLostNow()) {
        return;
      }
      paused = false;
      running = true;
      idleSeconds = 0;
      skippedSeconds = 0;
      syncSizeFn?.();
      snapCameraFn?.();
      timer.reset();
      renderer.setAnimationLoop(tick);
    },
    dispose() {
      cleanupPartial();
    },
    setKey(key: MoveKey, down: boolean) {
      if (!movement) return;
      if (down) movement.keys.add(key);
      else movement.keys.delete(key);
    },
    clearInput(clearRoute = false) {
      if (!movement) return;
      resetMovementInput(movement, { clearRoute });
      settleTableWalk();
    },
    setJoystick(x: number, y: number) {
      if (!movement) return;
      movement.stick = [x, y];
    },
    turn(deltaYaw: number) {
      if (!movement) return;
      movement.yaw += deltaYaw;
    },
    recenter() {
      if (!movement) return;
      movement.yaw = 0;
    },
    walkToClientPoint(clientX: number, clientY: number): boolean {
      if (disposed || phase !== 'ready' || isContextLostNow() || !movement || !nav || !places) {
        return false;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;

      pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2,
      );
      raycaster.setFromCamera(pointerNdc, camera);

      let nearestObstacleDist = Infinity;
      for (const solid of Object.values(tableBoxes).flat()) {
        setSolidBox(tableBox, solid, 0.8);
        const hit = raycaster.ray.intersectBox(tableBox, hitPoint);
        if (hit) {
          nearestObstacleDist = Math.min(nearestObstacleDist, hit.distanceTo(camera.position));
        }
      }

      const floorHit = raycaster.ray.intersectPlane(floorPlane, hitPoint);
      if (!floorHit) return false;
      if (floorHit.distanceTo(camera.position) >= nearestObstacleDist) return false;

      const targetX = floorHit.x;
      const targetY = -floorHit.z;
      if (!nav.free(targetX, targetY, 0.05)) return false;

      const route = setWalkRoute(movement, nav, [targetX, targetY]);
      if (route.length === 0) return false;

      showRing(route);
      return true;
    },
    handleCanvasTap(clientX: number, clientY: number): boolean {
      if (disposed || phase !== 'ready' || isContextLostNow() || !movement || !nav || !places) {
        return false;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;

      pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2,
      );
      raycaster.setFromCamera(pointerNdc, camera);

      let hitTableId: string | null = null;
      let nearestTableDist = Infinity;
      for (const [anchorId, solids] of Object.entries(tableBoxes)) {
        const chairs = (places.seats[anchorId] ?? []).slice(0, DRAWN_CHAIRS);
        for (const solid of [...solids, ...chairs.map(([x, y]): HallBox => [x, y, 0.24, 0.24])]) {
          setSolidBox(tableBox, solid, 0.8);
          const hit = raycaster.ray.intersectBox(tableBox, hitPoint);
          if (!hit) continue;
          const distance = hit.distanceTo(camera.position);
          if (distance < nearestTableDist) {
            nearestTableDist = distance;
            hitTableId = anchorId;
          }
        }
      }

      const floorHit = raycaster.ray.intersectPlane(floorPlane, hitPoint);
      const floorDist = floorHit ? floorHit.distanceTo(camera.position) : Infinity;

      if (hitTableId !== null && nearestTableDist <= floorDist) {
        tablePickCb?.(hitTableId);
        return true;
      }

      // A floor tap ends a walk to a table, also when the tapped point cannot be walked to.
      if (tableWalk) this.clearInput(true);
      return this.walkToClientPoint(clientX, clientY);
    },
    setTables(tablesMap: Record<string, string | null>) {
      if (disposed || !places) return;
      roomAnchors = new Set(Object.keys(tablesMap).filter((id) => tablesMap[id]));
      checkNearestFn?.();
      if (tablesKey(tablesMap) === paintedTables) return;
      paintedTables = tablesKey(tablesMap);
      const rev = ++labelRevision;
      void paintLabels(tablesMap, places).then((nextLabels) => {
        if (disposed || rev !== labelRevision) {
          disposeMeshResources(nextLabels);
          return;
        }
        if (labelsMesh) {
          scene.remove(labelsMesh);
          disposeMeshResources(labelsMesh);
        }
        labelsMesh = nextLabels;
        scene.add(labelsMesh);
        idleSeconds = 0;
        if (phase === 'ready' && !paused && !isContextLostNow()) {
          renderer.info.reset();
          renderer.render(scene, camera);
        }
      });
    },
    setAvatar(appearance: HallAvatarAppearance) {
      if (disposed || !avatarFactory || !movement) return;
      const nextAvatar = avatarFactory.createAvatar(appearance);
      nextAvatar.root.position.set(
        movement.pos[0],
        floorElevation(movement.pos[0]),
        -movement.pos[1],
      );
      nextAvatar.root.rotation.y = movement.heading;
      nextAvatar.play(movement.moving ? 'Walk' : 'Stand', { fade: 0 });
      nextAvatar.mixer.update(0);
      nextAvatar.light();
      if (localAvatar) {
        scene.remove(localAvatar.root);
        disposeAvatar(localAvatar);
      }
      localAvatar = nextAvatar;
      world?.setLiveShadow?.(isHallPhone(width, height) ? null : nextAvatar.mesh);
      scene.add(localAvatar.root);
      idleSeconds = 0;
    },
    setSeated(seated: readonly HallSeatedPerson[]) {
      requestedSeated = seated;
      rebuildSeatedFn?.();
      idleSeconds = 0;
    },
    goToTable(anchorId: string) {
      if (disposed || !places || !movement || !nav) return;
      const coords = places.tables[anchorId];
      if (!coords) return;
      const [tx, ty] = coords;
      const spot = tableApproaches(tableBoxes[anchorId]).find(([cx, cy]) => nav!.free(cx, cy)) ?? movement.pos;
      movement.pos = [spot[0], spot[1]];
      movement.route = [];
      movement.moving = false;
      movement.speed = 0;
      movement.heading = Math.atan2(tx - spot[0], -(ty - spot[1]));
      idleSeconds = 0;
      snapCameraFn?.();
      checkNearestFn?.();
      emitProjectionFn?.(true);
    },
    walkToTable(anchorId: string, done: (arrived: boolean) => void): boolean {
      if (disposed || phase !== 'ready' || isContextLostNow() || !places || !movement || !nav) {
        return false;
      }
      const coords = places.tables[anchorId];
      if (!coords) return false;
      this.clearInput(true);
      const [px, py] = movement.pos;
      if (tableBoxes[anchorId].some((solid) => distanceToSolid(px, py, solid) <= BESIDE_M)) {
        return false;
      }
      const spots = tableApproaches(tableBoxes[anchorId])
        .filter(([x, y]) => nav!.free(x, y))
        .sort((a, b) => Math.hypot(a[0] - px, a[1] - py) - Math.hypot(b[0] - px, b[1] - py));
      for (const spot of spots) {
        const route = setWalkRoute(movement, nav, spot);
        if (route.length === 0) continue;
        tableWalk = { route, done };
        idleSeconds = 0;
        showRing(route);
        return true;
      }
      return false;
    },
    sitDown(anchorId: string, chair: number, done: () => void): boolean {
      const pose = chair >= 0 && chair < DRAWN_CHAIRS ? places?.seats[anchorId]?.[chair] : undefined;
      if (disposed || phase !== 'ready' || isContextLostNow() || !pose || !movement || !localAvatar) {
        return false;
      }
      this.clearInput(true);
      const [x, y] = movement.pos;
      sit = {
        key: `${anchorId}:${chair}`, pose, from: [x, y], heading: movement.heading,
        started: performance.now(), down: false, done,
      };
      localAvatar.play('Stand', { fade: 0 });
      // The join may already show this learner in the chair.
      rebuildSeatedFn?.();
      return true;
    },
    onFrame(cb: ((projection: HallFrameProjection) => void) | null) {
      frameCb = cb;
      if (cb && initialized) {
        emitProjectionFn?.(true);
      }
    },
    onTablePick(cb: ((anchorId: string) => void) | null) {
      tablePickCb = cb;
    },
    onNearestChange(cb: ((anchorId: string | null) => void) | null) {
      nearestChangeCb = cb;
      if (cb && initialized) {
        checkNearestFn?.();
      }
    },
    setReducedMotion(reduced: boolean) {
      reducedMotion = reduced;
    },
    getSnapshot(): HallDebugSnapshot {
      return {
        phase,
        pos: movement ? [movement.pos[0], movement.pos[1]] : [0, 0],
        yaw: movement?.yaw ?? 0,
        speed: movement?.speed ?? 0,
        moving: movement?.moving ?? false,
        activeRouteLength: movement?.route.length ?? 0,
        frameCount,
        running,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        width,
        height,
        reducedMotion,
      };
    },
    simulateContextLoss() {
      if (disposed) return;
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) {
        ext.loseContext();
      } else {
        canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      }
    },
    projectFloorPoint(x: number, y: number) {
      const rect = canvas.getBoundingClientRect();
      const projected = blenderToThree(x, y, floorElevation(x)).project(camera);
      const visible =
        projected.z >= -1 &&
        projected.z <= 1 &&
        Math.abs(projected.x) <= 1 &&
        Math.abs(projected.y) <= 1;
      return {
        x: rect.left + ((projected.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - projected.y) / 2) * rect.height,
        visible,
      };
    },
  });

  const returnLostRuntime = (): HallRuntime => {
    enterContextLost(true);
    return createRuntimeHandle();
  };

  const throwIfAborted = (): void => {
    if (signal?.aborted) {
      cleanupPartial();
      throw new DOMException('Aborted', 'AbortError');
    }
  };

  try {
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();

    // Both download together; the factory waits for the world only to light its avatars.
    const worldPromise = loadHallWorld(renderer, scene, baseUrl, signal);
    const factoryPromise = loadAvatarFactory(worldPromise, baseUrl, signal);
    factoryPromise.then(
      (factory) => {
        if (disposed || signal?.aborted) factory.dispose();
      },
      () => {}, // awaited below; a failed world rejects both
    );
    world = await worldPromise;
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();

    avatarFactory = await factoryPromise;
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();

    const activePlaces = world.places;
    places = activePlaces;
    nav = createHallNavigation(activePlaces);
    tableBoxes = Object.fromEntries(Object.keys(activePlaces.tables).map((id) => [id, tableSolids(activePlaces, id)]));
    movement = createMovementState(places.spawn);

    localAvatar = avatarFactory.createAvatar(avatarAppearance);
    localAvatar.root.position.copy(
      blenderToThree(places.spawn[0], places.spawn[1], floorElevation(places.spawn[0])),
    );
    localAvatar.root.rotation.y = movement.heading;
    localAvatar.play('Stand', { fade: 0 });
    localAvatar.mixer.update(0);
    localAvatar.light();
    scene.add(localAvatar.root);
    world.setLiveShadow?.(isHallPhone(width, height) ? null : localAvatar.mesh);

    contactsMesh = createContactShadow(1);
    scene.add(contactsMesh);

    halosMesh = createLampHalos(places.lamps, 1.5, 0.5);
    scene.add(halosMesh);

    shaftsMesh = createSunShafts(
      [-9, -5.4, -1.8, 1.8, 5.4, 9].map((y) => ({
        x: -4.95,
        z: -y,
        r: 1.3,
        sill: 0.72,
        spring: 3.65,
      })),
      new THREE.Vector3(...places.light.dir),
      0.13,
    );
    scene.add(shaftsMesh);

    labelsMesh = await paintLabels(layout.tables, places);
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();
    scene.add(labelsMesh);

    ringMesh = createTargetRing();
    scene.add(ringMesh);

    const activeNav = nav;
    const activeMovement = movement;
    const spawn2d: Vec2 = [places.spawn[0], places.spawn[1]];
    const currentViewPreset = () => (isHallPhone(width, height) ? activePlaces.views.hero_phone : activePlaces.views.hero);

    let currentCam: CameraPose = computeFollowCamera(
      activeMovement.pos,
      activeMovement.yaw,
      currentViewPreset(),
      spawn2d,
      activeNav,
    );

    const applyCameraPose = (pose: CameraPose): void => {
      camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      camera.fov = pose.fov;
      camera.lookAt(pose.look[0], pose.look[1], pose.look[2]);
      camera.updateProjectionMatrix();
    };

    const syncSize = (): void => {
      width = Math.max(1, stage.clientWidth || window.innerWidth || 1);
      height = Math.max(1, stage.clientHeight || window.innerHeight || 1);
      const phone = isHallPhone(width, height);
      if (localAvatar) world?.setLiveShadow?.(phone ? null : localAvatar.mesh);
      const dpr = slowStep1Applied ? 1 : Math.min(window.devicePixelRatio || 1, phone ? 1.75 : 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    syncSizeFn = syncSize;

    const emitProjection = (cameraMoved: boolean): void => {
      if (!frameCb || !activePlaces) return;
      const anchors: Record<string, HallProjectedAnchor> = {};
      const targetPos = new THREE.Vector3();
      for (const [anchorId, [tx, ty]] of Object.entries(activePlaces.tables)) {
        targetPos.copy(blenderToThree(tx, ty, 1.65));
        const distance = targetPos.distanceTo(camera.position);
        const projected = targetPos.clone().project(camera);
        const visible =
          projected.z >= -1 &&
          projected.z <= 1 &&
          Math.abs(projected.x) <= 1 &&
          Math.abs(projected.y) <= 1;

        let occluded = false;
        if (visible && distance > 0.2) {
          occludeDir.subVectors(targetPos, camera.position).normalize();
          raycaster.set(camera.position, occludeDir);
          const blocksRay = (solid: HallSolid, height: number) => {
            setSolidBox(occluderBox, solid, height);
            const hit = raycaster.ray.intersectBox(occluderBox, hitPoint);
            return Boolean(hit && hit.distanceTo(camera.position) < distance - 0.1);
          };
          occluded = Object.entries(tableBoxes).some(([id, solids]) =>
            id !== anchorId && solids.some((solid) => blocksRay(solid, 0.85)),
          ) || activePlaces.tall.some((solid) => blocksRay(solid, 4));

        }

        anchors[anchorId] = {
          anchorId,
          x: ((projected.x + 1) / 2) * width,
          y: ((1 - projected.y) / 2) * height,
          visible,
          occluded,
          distance,
        };
      }
      camera.updateMatrixWorld();
      for (const { anchorId, avatar } of seatedPeople.values()) {
        if (!avatar.root.visible) continue;
        const anchor = anchors[anchorId];
        const box = anchor && headBox(avatar);
        if (box) anchor.heads = unite(anchor.heads, box);
      }
      let self: HallScreenBox | undefined;
      const selfHead = localAvatar && headBox(localAvatar);
      if (localAvatar && selfHead) {
        const feet = localAvatar.root.position.clone().project(camera);
        self = { ...selfHead, bottom: Math.max(selfHead.bottom, ((1 - feet.y) / 2) * height) };
      }
      frameCb({ anchors, self, cameraMoved });
    };

    // Screen box of a head: the head bone is at the neck, the head reaches about 0.5 m above it.
    const headBox = (avatar: HallAvatarInstance): HallScreenBox | null => {
      const bone = avatar.root.getObjectByName('head');
      if (!bone) return null;
      const neck = bone.getWorldPosition(new THREE.Vector3());
      const side = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(0.28);
      const points = [
        neck.clone().add(side),
        neck.clone().sub(side),
        neck.clone().add(side).setY(neck.y + 0.5),
        neck.clone().sub(side).setY(neck.y + 0.5),
      ].map((p) => p.project(camera));
      if (points.some((p) => p.z < -1 || p.z > 1)) return null;
      const xs = points.map((p) => ((p.x + 1) / 2) * width);
      const ys = points.map((p) => ((1 - p.y) / 2) * height);
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    };
    const unite = (a: HallScreenBox | undefined, b: HallScreenBox): HallScreenBox =>
      a
        ? {
            left: Math.min(a.left, b.left),
            top: Math.min(a.top, b.top),
            right: Math.max(a.right, b.right),
            bottom: Math.max(a.bottom, b.bottom),
          }
        : b;
    emitProjectionFn = emitProjection;

    const checkNearest = (): void => {
      if (!activePlaces || !activeMovement) return;
      const [x, y] = activeMovement.pos;
      let bestId: string | null = null;
      let nearest = 2.25;
      for (const [id, solids] of Object.entries(tableBoxes)) {
        if (roomAnchors && !roomAnchors.has(id)) continue;
        const distance = Math.min(...solids.map((solid) => distanceToSolid(x, y, solid)));
        if (distance <= nearest) {
          nearest = distance;
          bestId = id;
        }
      }
      if (bestId !== currentNearestAnchor) {
        currentNearestAnchor = bestId;
        nearestChangeCb?.(bestId);
      }

    };
    checkNearestFn = checkNearest;

    const seatedFrustum = new THREE.Frustum();
    const seatedMatrix = new THREE.Matrix4();
    const seatedBounds = new THREE.Sphere(new THREE.Vector3(), 0.65);
    type OccupiedSeat = { anchorId: string; pose: Vec3; appearance: HallAvatarAppearance; lookKey: string };
    let occupied = new Map<string, OccupiedSeat>();
    let crowdKey: string | undefined;

    function syncDrawnAvatars(wanted: ReadonlyMap<string, OccupiedSeat>, limit: number) {
      if (!avatarFactory) return;
      for (const [key, { avatar, lookKey }] of seatedPeople) {
        if (wanted.get(key)?.lookKey === lookKey) continue;
        avatar.root.visible = false;
        spareAvatars.push({ avatar, lookKey });
        seatedPeople.delete(key);
      }

      function place(key: string, seat: OccupiedSeat, avatar: HallAvatarInstance) {
        const { anchorId, lookKey, pose: [x, y, yaw] } = seat;
        avatar.root.position.copy(blenderToThree(x, y, floorElevation(x)));
        avatar.root.rotation.y = THREE.MathUtils.degToRad(yaw);
        avatar.light();
        avatar.lod(false);
        seatedPeople.set(key, { anchorId, avatar, detailed: false, lookKey });
      }

      for (const [key, seat] of wanted) {
        if (seatedPeople.has(key)) continue;
        const spare = spareAvatars.findIndex(person => person.lookKey === seat.lookKey);
        if (spare >= 0) place(key, seat, spareAvatars.splice(spare, 1)[0].avatar);
      }

      while (wanted.size + spareAvatars.length > limit) disposeAvatar(spareAvatars.shift()!.avatar);
      for (const [key, seat] of wanted) {
        if (seatedPeople.has(key)) continue;
        const avatar = avatarFactory.createAvatar(seat.appearance);
        avatar.play('SitRead', { fade: 0 });
        avatar.mixer.update(0);
        avatar.mesh.castShadow = false;
        scene.add(avatar.root);
        place(key, seat, avatar);
      }
    }

    const updateDraws = (): void => {
      camera.updateMatrixWorld();
      seatedMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      seatedFrustum.setFromProjectionMatrix(seatedMatrix);
      const phone = isHallPhone(width, height);
      const crowd = world?.crowd;
      const candidates = Array.from(occupied, ([key, { pose: [x, y] }]) => {
        seatedBounds.center.set(x, 0.66, -y);
        return {
          key,
          distance: camera.position.distanceTo(seatedBounds.center),
          visible: seatedFrustum.intersectsSphere(seatedBounds),
        };
      });
      const shortSide = Math.min(width, height);
      const { detailed, simple } = rankSeatedDraws(candidates, shortSide, 'hall', Boolean(crowd));
      const limits = seatedDrawLimits(shortSide, 'hall', Boolean(crowd));
      const limit = Math.min(limits.detail + limits.simple, maxSeated);
      const drawn = new Set([...detailed, ...simple].slice(0, limit));
      const wanted = crowd ? drawn : new Set([...new Set([...drawn, ...occupied.keys()])].slice(0, limit));
      syncDrawnAvatars(new Map([...occupied].filter(([key]) => wanted.has(key))), limit);
      for (const [key, person] of seatedPeople) {
        const near = detailed.includes(key);
        if (person.detailed !== near) {
          person.detailed = near;
          person.avatar.lod(near);
        }
        person.avatar.root.visible = drawn.has(key);
      }
      if (!crowd) return;
      const figures = candidates.filter(({ key, visible }) => visible && !drawn.has(key)).map(({ key, distance }) => {
        const { pose, appearance, lookKey } = occupied.get(key)!;
        return { key, pose, appearance, lookKey, tiny: distance > (phone ? 7 : 12) };
      });
      const nextKey = figures.map(({ key, tiny, lookKey }) => `${key}:${Number(tiny)}:${lookKey}`).join();
      if (nextKey !== crowdKey) {
        crowd.show(figures);
        crowdKey = nextKey;
      }
    };

    const rebuildSeated = (): void => {
      if (disposed || !avatarFactory) return;
      const next = new Map(requestedSeated.flatMap(({ anchorId, chair, look }) => {
        const pose = chair >= 0 && chair < DRAWN_CHAIRS ? activePlaces.seats[anchorId]?.[chair] : undefined;
        const appearance = look ?? DEFAULT_LOCAL_AVATAR;
        return pose && sit?.key !== `${anchorId}:${chair}`
          ? [[`${anchorId}:${chair}`, { anchorId, pose, appearance, lookKey: JSON.stringify(appearance) }] as const] : [];
      }));
      if (next.size !== occupied.size || [...next].some(([key, seat]) => occupied.get(key)?.lookKey !== seat.lookKey)) {
        world?.crowd?.setCasters([...next.values()].map(({ pose, appearance }) => ({ pose, appearance })));
        world?.refreshShadows?.();
      }
      occupied = next;
      updateDraws();
      emitProjection(false);
    };
    rebuildSeatedFn = rebuildSeated;

    const snapCamera = (): void => {
      currentCam = computeFollowCamera(
        activeMovement.pos,
        activeMovement.yaw,
        currentViewPreset(),
        spawn2d,
        activeNav,
      );
      applyCameraPose(currentCam);
      world?.cull(camera, isHallPhone(width, height) ? 0.34 : 0.55);
      updateDraws();
      emitProjection(true);
    };
    snapCameraFn = snapCamera;

    syncSize();
    snapCamera();

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (disposed || paused || isContextLostNow()) return;
        syncSize();
        snapCamera();
        if (phase === 'ready') {
          renderer.info.reset();
          renderer.render(scene, camera);
        }
      });
      resizeObserver.observe(stage);
    }

    if (isContextLostNow()) return returnLostRuntime();
    await renderer.compileAsync(scene, camera);
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();

    if (typeof document !== 'undefined') {
      timer.connect(document);
      timerConnected = true;
    }

    const contactMatrix = new THREE.Matrix4();
    let lastCutKey = '';
    let wasMovingLastFrame = false;

    // Turn to the chair while it slides out, then sit while it slides back in.
    const stepSit = (avatar: HallAvatarInstance): ReturnType<typeof stepMovement> => {
      const { pose: [x, y, yaw], from, done } = sit!;
      const [px, py] = activeMovement.pos;
      const seconds = done ? (performance.now() - sit!.started) / 1000 : Infinity;
      const angle = THREE.MathUtils.degToRad(yaw);
      // Beside the chair, where the clip starts from; a learner across the hall is not slid through it.
      const side: Vec2 = [x + 0.42 * Math.cos(angle), y + 0.42 * Math.sin(angle)];
      const start = Math.hypot(side[0] - from[0], side[1] - from[1]) > 1.5 ? side : from;
      const turn = Math.min(1, seconds / PULL_S);
      let pos: Vec2 = [start[0] + (side[0] - start[0]) * turn, start[1] + (side[1] - start[1]) * turn];
      let heading = sit!.heading + Math.atan2(Math.sin(angle - sit!.heading), Math.cos(angle - sit!.heading)) * turn;
      if (turn < 1) {
        world!.moveChair?.(sit!.pose, PULL_M * turn, 1 - turn);
      } else {
        pos = [x, y];
        heading = angle;
        if (!sit!.down) {
          sit!.down = true;
          avatar.play('SitDown', { fade: 0.12 });
        }
        const q = Math.min(1, (seconds - PULL_S) / SIT_S);
        const u = Math.min(1, Math.max(0, (q - 0.76) / 0.24));
        // Same curve as the clip's authored chair pull.
        world!.moveChair?.(sit!.pose, PULL_M * (1 - u * u * (3 - 2 * u)), 0);
        if (q >= 1) endSit();
      }
      activeMovement.pos = pos;
      activeMovement.heading = heading;
      avatar.light();
      return { pos, heading, moving: false, speed: 0, arrived: false, startedMoving: false, stoppedMoving: false, deltaPos: [pos[0] - px, pos[1] - py] };
    };

    const renderFrame = (dt: number): void => {
      if (!world || !localAvatar || !contactsMesh || !ringMesh) return;

      // Walking input releases the chair once seated; before that it is dropped.
      if (sit && (activeMovement.keys.size > 0 || activeMovement.stick.some(Boolean) || activeMovement.route.length > 0)) {
        if (sit.done) {
          resetMovementInput(activeMovement, { clearRoute: true });
        } else {
          activeMovement.pos = sit.from;
          sit = null;
          wasMovingLastFrame = true;
        }
      }
      const stepResult = sit ? stepSit(localAvatar) : stepMovement(activeMovement, activeNav, dt);
      const [ax, ay] = stepResult.pos;
      localAvatar.root.position.set(ax, floorElevation(ax), -ay);
      localAvatar.root.rotation.y = stepResult.heading;

      if (stepResult.moving) {
        localAvatar.stride(Math.min(Math.max(stepResult.speed, 0.2), PACE.fast));
        localAvatar.light();
        wasMovingLastFrame = true;
      } else if (wasMovingLastFrame || stepResult.stoppedMoving || stepResult.arrived) {
        localAvatar.play('Stand', reducedMotion ? { fade: 0 } : undefined);
        if (stepResult.arrived) localAvatar.light();
        wasMovingLastFrame = false;
      }

      // Reduced motion: no idle animation, the learner stands still until walking.
      localAvatar.mixer.update(reducedMotion && !stepResult.moving && !sit ? 0 : dt);
      ringMesh.visible = activeMovement.route.length > 0;
      settleTableWalk();

      contactMatrix
        .makeScale(0.62, 1, 0.62)
        .setPosition(
          localAvatar.root.position.x,
          localAvatar.root.position.y + 0.004,
          localAvatar.root.position.z,
        );
      contactsMesh.setMatrixAt(0, contactMatrix);
      contactsMesh.instanceMatrix.needsUpdate = true;

      const view = currentViewPreset();
      const targetCam = sit?.done
        ? computeFollowCamera(
            [sit.pose[0], sit.pose[1]],
            THREE.MathUtils.degToRad(sit.pose[2]),
            { eye: [1.35, 1.95, 2.1], look: [0, 0.12, 0.65], fov: view.fov },
            [0, 0],
            activeNav,
          )
        : computeFollowCamera(activeMovement.pos, activeMovement.yaw, view, spawn2d, activeNav);
      currentCam = stepCamera(currentCam, targetCam, stepResult.deltaPos, dt, reducedMotion);
      applyCameraPose(currentCam);

      const camMoved =
        !lastCamPos.equals(camera.position) || !lastCamQuat.equals(camera.quaternion);
      if (camMoved) {
        lastCamPos.copy(camera.position);
        lastCamQuat.copy(camera.quaternion);
      }

      if (
        stepResult.moving ||
        camMoved ||
        activeMovement.keys.size > 0 ||
        activeMovement.stick[0] !== 0 ||
        activeMovement.stick[1] !== 0 ||
        activeMovement.route.length > 0
      ) {
        idleSeconds = 0;
        idleSkipToggle = false;
      } else {
        idleSeconds += dt;
      }

      nearestCheckElapsed += dt;
      if (nearestCheckElapsed >= 0.2) {
        nearestCheckElapsed = 0;
        checkNearest();
      }

      if (camMoved) {
        updateDraws();
        emitProjection(true);
      }

      const cutList = findCutawayPlants(
        [camera.position.x, -camera.position.z],
        activeMovement.pos,
        activePlaces.plants,
      );
      const cutKey = cutList.map(([px, py]) => `${px},${py}`).join(';');
      if (cutKey !== lastCutKey) {
        lastCutKey = cutKey;
        world.hidePlants(cutList);
      }

      world.cull(camera, isHallPhone(width, height) ? 0.34 : 0.55);
      renderer.info.reset();
      renderer.render(scene, camera);
      frameCount += 1;
    };

    tickHandler = (): void => {
      timer.update();
      const rawDt = timer.getDelta();
      if (idleSeconds >= 2.0) {
        idleSkipToggle = !idleSkipToggle;
        if (idleSkipToggle) {
          skippedSeconds += rawDt;
          return;
        }
      }

      if (!paused && rawDt > 1 / 24 && rawDt < 0.5) {
        slowSeconds += rawDt;
        if (!slowStep1Applied && slowSeconds >= 5) {
          slowStep1Applied = true;
          renderer.setPixelRatio(1);
          renderer.shadowMap.enabled = false;
          maxSeated = 8;
          rebuildSeated();
        }
        if (!slowStep2Notified && slowSeconds >= 10) {
          slowStep2Notified = true;
          options.onSlowDevice?.();
        }
      } else {
        slowSeconds = Math.max(0, slowSeconds - rawDt * 0.5);
      }

      const dt = clampFrameDelta(rawDt + skippedSeconds, paused);
      skippedSeconds = 0;
      renderFrame(dt);
    };

    if (isContextLostNow()) return returnLostRuntime();

    // Render initial frame so scene metrics and pixels are ready immediately.
    renderFrame(0);
    if (isContextLostNow()) return returnLostRuntime();

    initialized = true;
    phase = 'ready';

    return createRuntimeHandle();
  } catch (err) {
    cleanupPartial();
    if (!(err instanceof HallUnsupportedError) && !signal?.aborted) {
      const msg = err instanceof Error ? err.message : 'Failed to load reading hall.';
      onPhaseChange('error', msg);
    }
    throw err;
  }
}
