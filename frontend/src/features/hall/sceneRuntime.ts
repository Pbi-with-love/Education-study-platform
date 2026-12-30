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
  HallRuntime,
  MoveKey,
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
  const timer = new THREE.Timer();
  let timerConnected = false;

  let disposed = false;
  let phase: HallPhase = 'loading';
  let running = false;
  let paused = false;
  let frameCount = 0;
  let reducedMotion = Boolean(options.reducedMotion);
  let width = Math.max(1, stage.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024));
  let height = Math.max(1, stage.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720));

  const cleanupPartial = (): void => {
    if (disposed) return;
    disposed = true;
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

  const throwIfAborted = (): void => {
    if (signal?.aborted) {
      cleanupPartial();
      throw new DOMException('Aborted', 'AbortError');
    }
  };

  try {
    throwIfAborted();
    world = await loadHallWorld(renderer, scene, baseUrl, signal);
    throwIfAborted();

    avatarFactory = await loadAvatarFactory(world, baseUrl, signal);
    throwIfAborted();

    const places = world.places;
    const nav = createHallNavigation(places);
    const movement = createMovementState(layout.spawn);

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
    scene.add(labelsMesh);

    ringMesh = createTargetRing();
    scene.add(ringMesh);

    const spawn2d: Vec2 = [layout.spawn[0], layout.spawn[1]];
    const currentViewPreset = () => (width < 600 ? layout.views.heroPhone : layout.views.hero);

    let currentCam: CameraPose = computeFollowCamera(
      movement.pos,
      movement.yaw,
      currentViewPreset(),
      spawn2d,
      nav,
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
        movement.pos,
        movement.yaw,
        currentViewPreset(),
        spawn2d,
        nav,
      );
      applyCameraPose(currentCam);
      world?.cull(camera, width < 600 ? 0.5 : 0.55);
    };

    syncSize();
    snapCamera();

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (disposed) return;
        syncSize();
        snapCamera();
        if (!paused && phase === 'ready') {
          renderer.info.reset();
          renderer.render(scene, camera);
        }
      });
      resizeObserver.observe(stage);
    }

    await renderer.compileAsync(scene, camera);
    throwIfAborted();

    if (typeof document !== 'undefined') {
      timer.connect(document);
      timerConnected = true;
    }

    const contactMatrix = new THREE.Matrix4();
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const tableBox = new THREE.Box3();
    const hitPoint = new THREE.Vector3();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let lastCutKey = '';
    let wasMovingLastFrame = false;

    const renderFrame = (dt: number): void => {
      if (!world || !localAvatar || !contactsMesh || !ringMesh) return;

      const stepResult = stepMovement(movement, nav, dt);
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
      ringMesh.visible = movement.route.length > 0;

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
        movement.pos,
        movement.yaw,
        currentViewPreset(),
        spawn2d,
        nav,
      );
      currentCam = stepCamera(currentCam, targetCam, stepResult.deltaPos, dt, reducedMotion);
      applyCameraPose(currentCam);

      const cutList = findCutawayPlants(
        [camera.position.x, -camera.position.z],
        movement.pos,
        places.plants,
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

    const tick = (): void => {
      if (disposed || paused) return;
      timer.update();
      const dt = clampFrameDelta(timer.getDelta(), paused);
      renderFrame(dt);
    };

    // Render initial frame so scene metrics and pixels are ready immediately.
    renderFrame(0);

    const onContextLost = (event: Event): void => {
      event.preventDefault();
      if (disposed) return;
      phase = 'context-lost';
      paused = true;
      running = false;
      renderer.setAnimationLoop(null);
      resetMovementInput(movement, { clearRoute: true });
      onPhaseChange('context-lost', 'WebGL context lost');
    };

    const onContextRestored = (): void => {
      if (disposed) return;
      if (phase === 'context-lost') {
        phase = 'ready';
        paused = false;
        onPhaseChange('ready');
      }
    };

    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    phase = 'ready';

    return {
      start() {
        if (disposed || running || phase === 'context-lost') return;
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
        if (disposed || running || phase === 'context-lost') return;
        paused = false;
        running = true;
        timer.reset();
        renderer.setAnimationLoop(tick);
      },
      dispose() {
        if (disposed) return;
        canvas.removeEventListener('webglcontextlost', onContextLost);
        canvas.removeEventListener('webglcontextrestored', onContextRestored);
        cleanupPartial();
      },
      setKey(key: MoveKey, down: boolean) {
        if (down) movement.keys.add(key);
        else movement.keys.delete(key);
      },
      clearInput(clearRoute = false) {
        resetMovementInput(movement, { clearRoute });
      },
      setJoystick(x: number, y: number) {
        movement.stick = [x, y];
      },
      turn(deltaYaw: number) {
        movement.yaw += deltaYaw;
      },
      recenter() {
        movement.yaw = 0;
      },
      walkToClientPoint(clientX: number, clientY: number): boolean {
        if (disposed || phase !== 'ready') return false;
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
          pos: [movement.pos[0], movement.pos[1]],
          yaw: movement.yaw,
          speed: movement.speed,
          moving: movement.moving,
          activeRouteLength: movement.route.length,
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
    };
  } catch (err) {
    cleanupPartial();
    if (!(err instanceof HallUnsupportedError) && !signal?.aborted) {
      const msg = err instanceof Error ? err.message : 'Failed to load reading hall.';
      onPhaseChange('error', msg);
    }
    throw err;
  }
}
