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
import { createHallNavigation } from './navigation';
import { DEFAULT_HALL_LAYOUT, DEFAULT_LOCAL_AVATAR, HALL_LIGHT } from './sampleLayout';
import type {
  CameraPose,
  CreateHallRuntimeOptions,
  HallDebugSnapshot,
  HallPhase,
  HallPlaces,
  HallRuntime,
  MoveKey,
  MovementState,
  Vec2,
} from './types';
import { ensureCustomToneMapping, loadHallWorld, type LoadedHallWorld } from './worldLoader';

class HallUnsupportedError extends Error {
  readonly code = 'UNSUPPORTED';

  constructor(message: string) {
    super(message);
    this.name = 'HallUnsupportedError';
  }
}

function normalizeBaseUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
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

  ensureCustomToneMapping();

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

  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = HALL_LIGHT.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe9d9a8);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);

  let world: LoadedHallWorld | null = null;
  let avatarFactory: LoadedAvatarFactory | null = null;
  let localAvatar: HallAvatarInstance | null = null;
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
  let phase: HallPhase = 'loading';
  let running = false;
  let paused = false;
  let frameCount = 0;
  let reducedMotion = Boolean(options.reducedMotion);
  let width = Math.max(1, stage.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024));
  let height = Math.max(1, stage.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720));

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const tableBox = new THREE.Box3();
  const hitPoint = new THREE.Vector3();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let tickHandler: (() => void) | null = null;

  const isContextLostNow = (): boolean =>
    contextLost || Boolean(renderer.getContext?.()?.isContextLost?.());

  const enterContextLost = (notifyIfNeeded: boolean): void => {
    contextLost = true;
    phase = 'context-lost';
    paused = true;
    running = false;
    renderer.setAnimationLoop(null);
    if (movement) {
      resetMovementInput(movement, { clearRoute: true });
    }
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
    localAvatar?.dispose();
    avatarFactory?.dispose();
    world?.dispose();
    scene.clear();
    renderer.dispose();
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
      for (const [tx, ty] of Object.values(places.tables)) {
        tableBox.min.set(tx - 1.25, 0, -ty - 0.95);
        tableBox.max.set(tx + 1.25, 0.8, -ty + 0.95);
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

      const dest = route[route.length - 1];
      if (ringMesh) {
        ringMesh.position.copy(blenderToThree(dest[0], dest[1], floorElevation(dest[0]) + 0.012));
        ringMesh.visible = true;
      }
      return true;
    },
    setReducedMotion(reduced: boolean) {
      reducedMotion = reduced;
    },
    getSnapshot(): HallDebugSnapshot {
      return {
        phase,
        pos: movement ? [movement.pos[0], movement.pos[1]] : [layout.spawn[0], layout.spawn[1]],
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

    world = await loadHallWorld(renderer, scene, baseUrl, signal);
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();

    avatarFactory = await loadAvatarFactory(world, baseUrl, signal);
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();

    places = world.places;
    nav = createHallNavigation(places);
    movement = createMovementState(layout.spawn);

    localAvatar = avatarFactory.createAvatar(avatarAppearance);
    localAvatar.root.position.copy(
      blenderToThree(layout.spawn[0], layout.spawn[1], floorElevation(layout.spawn[0])),
    );
    localAvatar.root.rotation.y = movement.heading;
    localAvatar.play('Stand', { fade: 0 });
    localAvatar.mixer.update(0);
    localAvatar.light();
    scene.add(localAvatar.root);

    contactsMesh = createContactShadow(4);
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
      new THREE.Vector3(...HALL_LIGHT.dir),
      0.13,
    );
    scene.add(shaftsMesh);

    const [sx, sy, sz, sk] = places.sign[0] ?? [-4.81, 0, 3.3, 1.3];
    const labelEntries: HallLabelEntry[] = [
      {
        text: layout.subject,
        width: 0.86 * sk,
        matrix: new THREE.Matrix4().setPosition(
          blenderToThree(sx + 0.62 * sk, sy - 0.034 * sk, sz - 0.14 * sk),
        ),
      },
    ];
    for (const [tableId, tableName] of Object.entries(layout.tables)) {
      const coords = places.tables[tableId];
      if (!coords) continue;
      const [tx, ty] = coords;
      const sideSign = tx < 0 ? 1 : -1;
      const mat = new THREE.Matrix4()
        .makeRotationY((sideSign * Math.PI) / 2)
        .setPosition(blenderToThree(tx + sideSign * 1.1, ty, 0.64))
        .multiply(new THREE.Matrix4().makeTranslation(0, 0.044, 0))
        .multiply(new THREE.Matrix4().makeRotationX(-0.21))
        .multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.0052));
      labelEntries.push({ text: tableName, width: 0.165, matrix: mat });
    }

    labelsMesh = await createHallLabels(labelEntries);
    throwIfAborted();
    if (isContextLostNow()) return returnLostRuntime();
    scene.add(labelsMesh);

    ringMesh = createTargetRing();
    scene.add(ringMesh);

    const activeNav = nav;
    const activePlaces = places;
    const activeMovement = movement;
    const spawn2d: Vec2 = [layout.spawn[0], layout.spawn[1]];
    const currentViewPreset = () => (width < 600 ? layout.views.heroPhone : layout.views.hero);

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
      const phone = width < 600;
      const dpr = Math.min(window.devicePixelRatio || 1, phone ? 1.75 : 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };

    const snapCamera = (): void => {
      currentCam = computeFollowCamera(
        activeMovement.pos,
        activeMovement.yaw,
        currentViewPreset(),
        spawn2d,
        activeNav,
      );
      applyCameraPose(currentCam);
      world?.cull(camera, width < 600 ? 0.5 : 0.55);
    };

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

    const renderFrame = (dt: number): void => {
      if (!world || !localAvatar || !contactsMesh || !ringMesh) return;

      const stepResult = stepMovement(activeMovement, activeNav, dt);
      const [ax, ay] = stepResult.pos;
      localAvatar.root.position.set(ax, floorElevation(ax), -ay);
      localAvatar.root.rotation.y = stepResult.heading;

      if (stepResult.moving) {
        localAvatar.stride(Math.min(Math.max(stepResult.speed, 0.2), PACE.fast));
        localAvatar.light();
        wasMovingLastFrame = true;
      } else if (wasMovingLastFrame || stepResult.stoppedMoving || stepResult.arrived) {
        localAvatar.play('Stand');
        if (stepResult.arrived) localAvatar.light();
        wasMovingLastFrame = false;
      }

      localAvatar.mixer.update(dt);
      ringMesh.visible = activeMovement.route.length > 0;

      contactMatrix
        .makeScale(0.62, 1, 0.62)
        .setPosition(
          localAvatar.root.position.x,
          localAvatar.root.position.y + 0.004,
          localAvatar.root.position.z,
        );
      contactsMesh.setMatrixAt(0, contactMatrix);
      contactsMesh.count = 1;
      contactsMesh.instanceMatrix.needsUpdate = true;

      const targetCam = computeFollowCamera(
        activeMovement.pos,
        activeMovement.yaw,
        currentViewPreset(),
        spawn2d,
        activeNav,
      );
      currentCam = stepCamera(currentCam, targetCam, stepResult.deltaPos, dt, reducedMotion);
      applyCameraPose(currentCam);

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

      world.cull(camera, width < 600 ? 0.5 : 0.55);
      renderer.info.reset();
      renderer.render(scene, camera);
      frameCount += 1;
    };

    tickHandler = (): void => {
      timer.update();
      const dt = clampFrameDelta(timer.getDelta(), paused);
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
