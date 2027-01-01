import * as THREE from 'three';

import { loadAvatarFactory, type HallAvatarInstance, type LoadedAvatarFactory } from '../avatarLoader';
import { createHallLabels } from '../effects';
import { createSceneLifecycle } from '../lifecycle';
import { clampFrameDelta, findCutawayPlants } from '../movement';
import { isHallPhone, rankSeatedDraws } from '../drawnSeats';
import { DRAWN_CHAIRS, seatIndex } from '../seatIndex';
import { tableSignEntries } from '../signs';
import { tableSolids } from '../tableGeometry';
import type { HallAvatarAppearance, Vec3 } from '../types';
import { loadHallWorld, type LoadedHallWorld } from '../worldLoader';
import { acceptSeating, occupantsAtChairs, tableCamera, type HallTableSceneProps } from './tableState';

const ASSET_BASE = '/hall/';

function disposeAvatar(avatar: HallAvatarInstance): void {
  avatar.mesh.skeleton.dispose();
  avatar.dispose();
}

function disposePlate(plate: THREE.Mesh | undefined): void {
  if (!plate) return;
  const material = plate.material as THREE.MeshBasicMaterial;
  plate.removeFromParent();
  plate.geometry.dispose();
  material.map?.dispose();
  material.dispose();
}

function placeAvatar(avatar: HallAvatarInstance, [x, y, yaw]: Vec3): void {
  avatar.root.position.set(x, Math.abs(x) < 1.2 ? 0.014 : 0, -y);
  avatar.root.rotation.y = THREE.MathUtils.degToRad(yaw);
  avatar.light();
}

type SeatedPerson = {
  avatar: HallAvatarInstance;
  chair: Vec3;
  lookRevision: number;
  appearance: HallAvatarAppearance;
  geometry: THREE.BufferGeometry;
  action: THREE.AnimationAction | undefined;
};

export function createTableRuntime(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  readProps: () => HallTableSceneProps,
  report: HallTableSceneProps['onPhaseChange'],
) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch (error) {
    report('unsupported', error instanceof Error ? error.message : 'WebGL is unavailable.');
    return;
  }

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe9d9a8);
  const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 120);
  const people = new Map<string, SeatedPerson>();

  let world: LoadedHallWorld | undefined;
  let factory: LoadedAvatarFactory | undefined;
  let assetsPending = false;
  let anchor: HallTableSceneProps['anchorId'] | undefined;
  let seating: HallTableSceneProps['seating'] = null;
  let title = '';
  let plate: THREE.Mesh | undefined;
  let plateVersion = 0;
  let table: Vec3 | undefined;
  let selfId: string | undefined;
  let occupiedChairs = '';
  let cameraSeat = 0;
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bodyBounds = new THREE.Sphere(new THREE.Vector3(), 0.65);
  let reducedMotion = false;
  let needsRender = true;
  let previousFrame: number | undefined;

  const lifecycle = createSceneLifecycle({
    onStartLoop: () => {
      previousFrame = undefined;
      resize();
      draw(0);
      previousFrame = undefined;
      renderer.setAnimationLoop(draw);
    },
    onStopLoop: () => renderer.setAnimationLoop(null),
    onClearInput: () => {},
  });
  let loadToken = lifecycle.beginLoad();

  function resize() {
    if (!table || !world || !anchor || !lifecycle.getState().running) return;
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    const phone = isHallPhone(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.75 : 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const pose = tableCamera(
      table, tableSolids(world.places, anchor), camera.aspect, world.places.seatViews?.[anchor],
      phone ? 'phone' : 'desktop', cameraSeat,
    );
    camera.position.set(...pose.pos);
    camera.lookAt(...pose.look);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    world.hidePlants?.(findCutawayPlants([pose.pos[0], -pose.pos[2]], [table[0], table[1]], world.places.plants));
    world.cull(camera, phone ? 0.34 : 0.55);
    updateDraws();
    needsRender = true;
  }

  function draw(time: number) {
    if (renderer.getContext().isContextLost()) return;
    const dt = clampFrameDelta(previousFrame === undefined ? 0 : (time - previousFrame) / 1000, false);
    previousFrame = time;
    for (const person of people.values()) {
      if (person.avatar.root.visible && !reducedMotion) {
        person.avatar.mixer.update(dt);
        needsRender = true;
      }
      // The shared loader swaps in the saved hair and outfit when their packs arrive.
      if (person.geometry !== person.avatar.mesh.geometry) {
        person.geometry = person.avatar.mesh.geometry;
        needsRender = true;
      }
    }
    if (needsRender) {
      world?.cull(camera, isHallPhone(window.innerWidth, window.innerHeight) ? 0.34 : 0.55);
      renderer.render(scene, camera);
      needsRender = false;
    }
  }

  function repaintPlate() {
    const version = ++plateVersion;
    disposePlate(plate);
    plate = undefined;
    needsRender = true;
    if (!title || !world || !anchor) return;

    const entries = tableSignEntries(world.places, { [anchor]: title });
    void createHallLabels(entries, { color: world.places.light.sign }).then((mesh) => {
      if (version !== plateVersion || !lifecycle.isCurrent(loadToken)) {
        disposePlate(mesh);
        return;
      }
      plate = mesh;
      scene.add(mesh);
      needsRender = true;
    }).catch(() => {
      // The table's physical plate remains blank if its lettering cannot be painted.
    });
  }

  function syncPeople(avatarFactory: LoadedAvatarFactory, chairs: readonly Vec3[]) {
    const wanted = occupantsAtChairs(seating, chairs);
    for (const [userId, person] of people) {
      if (wanted.get(userId)?.look.revision === person.lookRevision) continue;
      disposeAvatar(person.avatar);
      people.delete(userId);
      needsRender = true;
    }
    for (const [userId, { chair, look }] of wanted) {
      const current = people.get(userId);
      if (current) {
        if (current.chair !== chair) {
          placeAvatar(current.avatar, chair);
          current.chair = chair;
          needsRender = true;
        }
        continue;
      }
      const avatar = avatarFactory.createAvatar(look.appearance);
      placeAvatar(avatar, chair);
      const action = avatar.play('SitRead', { fade: 0 });
      avatar.mixer.update(0);
      scene.add(avatar.root);
      avatar.mesh.castShadow = false;
      people.set(userId, { avatar, chair, lookRevision: look.revision, appearance: look.appearance, geometry: avatar.mesh.geometry, action });
      needsRender = true;
    }
  }

  function updateDraws() {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const candidates = Array.from(people, ([key, { avatar }]) => {
      bodyBounds.center.copy(avatar.root.position);
      bodyBounds.center.y += 0.66;
      return {
        key,
        distance: key === selfId ? 0 : camera.position.distanceTo(avatar.root.position),
        visible: frustum.intersectsSphere(bodyBounds),
      };
    });
    const shortSide = Math.min(window.innerWidth, window.innerHeight);
    const { detailed, simple, crowd } = rankSeatedDraws(candidates, shortSide, 'seated', Boolean(world?.crowd));
    const visible = new Set([...detailed, ...simple]);
    for (const [key, { avatar }] of people) {
      const near = detailed.includes(key);
      avatar.root.visible = visible.has(key);
      avatar.lod?.(near);
    }
    world?.crowd?.show(crowd.flatMap((id) => {
      const person = people.get(id);
      return person ? [{ pose: person.chair, appearance: person.appearance, tiny: false }] : [];
    }));
  }

  function applyUpdate(props: HallTableSceneProps) {
    if (!world || !factory || !lifecycle.isCurrent(loadToken)) return;
    const nextTable = world.places.tables[props.anchorId];
    if (!nextTable) {
      fail(new Error('The table is missing from the hall layout.'));
      return;
    }
    const movedTable = props.anchorId !== anchor;
    const nextSeating = acceptSeating(seating, props.seating);
    const nextTitle = props.title.trim();
    const freezePose = props.reducedMotion && !reducedMotion;
    table = nextTable;
    anchor = props.anchorId;
    reducedMotion = props.reducedMotion;
    selfId = props.selfId;
    const self = nextSeating?.seats.find(({ userId, connected }) => userId === selfId && connected);
    const ownChair = self ? seatIndex(self.seatId) : 0;
    const nextCameraSeat = ownChair < DRAWN_CHAIRS ? ownChair : 0;
    const cameraChanged = movedTable || cameraSeat !== nextCameraSeat;
    cameraSeat = nextCameraSeat;
    if (movedTable || title !== nextTitle) {
      title = nextTitle;
      repaintPlate();
    }
    if (movedTable || seating !== nextSeating) {
      seating = nextSeating;
      syncPeople(factory, world.places.seats[anchor] ?? []);
      const casters = [...people].map(([id, { chair }]) => `${id}:${chair.join()}`).sort().join();
      if (casters !== occupiedChairs) {
        occupiedChairs = casters;
        world.crowd?.setCasters([...people.values()].map(({ chair, appearance }) => ({ pose: chair, appearance })));
        world.refreshShadows?.();
      }
      if (!cameraChanged && lifecycle.getState().running) updateDraws();
    }
    if (cameraChanged) resize();
    if (freezePose) {
      for (const { action, avatar } of people.values()) {
        if (action) action.time = 0;
        avatar.mixer.update(0);
      }
      needsRender = true;
    }
  }

  function onVisibilityChange() {
    lifecycle.setHidden(document.hidden);
  }

  function onContextLost(event: Event) {
    event.preventDefault();
    lifecycle.setContextLost(true);
    // The world loader's environment map is generated on the GPU and is lost with the context.
    if (renderer.getContext().isContextLost()) {
      loadToken = lifecycle.beginLoad();
      if (!assetsPending) releaseSceneResources();
    }
    report('context-lost', 'WebGL context lost.');
  }

  function onContextRestored() {
    lifecycle.setContextLost(false);
    if (lifecycle.getState().ready) report('ready');
    else if (!assetsPending) startLoad();
  }

  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize);
  if (observer) observer.observe(stage);
  else window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibilityChange);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  onVisibilityChange();

  function releaseSceneResources() {
    plateVersion += 1;
    disposePlate(plate);
    plate = undefined;
    for (const { avatar } of people.values()) disposeAvatar(avatar);
    people.clear();
    occupiedChairs = '';
    factory?.dispose();
    factory = undefined;
    world?.dispose();
    world = undefined;
    anchor = undefined;
    scene.clear();
  }

  function releaseResources() {
    releaseSceneResources();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
  }

  function dispose() {
    if (lifecycle.getState().disposed) return;
    lifecycle.dispose();
    if (observer) observer.disconnect();
    else window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    // The world loader uses this renderer to build its environment map before returning.
    if (!assetsPending) releaseResources();
  }

  function fail(error: unknown) {
    if (!lifecycle.isCurrent(loadToken)) return;
    dispose();
    report('error', error instanceof Error ? error.message : 'Unable to load the table scene.');
  }

  async function load(token: number) {
    assetsPending = true;
    const loadingWorld = loadHallWorld(renderer, scene, ASSET_BASE);
    const [loadedWorld, loadedFactory] = await Promise.allSettled([
      loadingWorld,
      loadAvatarFactory(loadingWorld, ASSET_BASE),
    ]);
    if (loadedWorld.status === 'fulfilled') world = loadedWorld.value;
    if (loadedFactory.status === 'fulfilled') factory = loadedFactory.value;
    assetsPending = false;
    if (lifecycle.getState().disposed) {
      releaseResources();
      return;
    }
    if (!lifecycle.isCurrent(token)) {
      releaseSceneResources();
      if (!lifecycle.getState().contextLost) startLoad();
      return;
    }
    if (loadedWorld.status === 'rejected') throw loadedWorld.reason;
    if (loadedFactory.status === 'rejected') throw loadedFactory.reason;

    applyUpdate(readProps());
    if (!lifecycle.markReady(token)) return;
    lifecycle.startLoop();
    if (!lifecycle.getState().contextLost) report('ready');
  }

  function startLoad() {
    const token = loadToken;
    void load(token).catch((error: unknown) => {
      if (lifecycle.isCurrent(token)) fail(error);
    });
  }

  startLoad();
  return {
    update(props: HallTableSceneProps) {
      try {
        applyUpdate(props);
      } catch (error) {
        fail(error);
      }
    },
    dispose,
  };
}
