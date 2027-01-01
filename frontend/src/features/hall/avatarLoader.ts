import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';

import {
  grooveHeadphoneHair,
  DEFAULT_APPEARANCE,
  plainFallbackAppearance,
  requiredPackFiles,
  resolveDressPlan,
  shapeVertices,
  SHAPED_PART_RE,
  SHAPES,
  type DressPlan,
} from '../hall-avatar';
import { PACE } from './movement';
import { HALL_ASSET_PATHS } from './sampleLayout';
import type { HallAvatarAppearance } from './types';
import { createProbedMaterial, type LoadedHallWorld } from './worldLoader';

interface AvatarRigExtras {
  walk_stride: number;
  jog_stride: number;
  walk_seconds: number;
  jog_seconds: number;
}

interface FlatPart {
  n: number;
  pos: Float32Array;
  nor: Float32Array;
  uv: Float32Array;
  col: Float32Array;
  si: Uint8Array;
  sw: Float32Array;
  index: number[];
}

export interface HallAvatarInstance {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  mixer: THREE.AnimationMixer;
  play(name: string, opts?: { fade?: number; at?: number; speed?: number }): THREE.AnimationAction | undefined;
  stride(velocity: number, fade?: number): void;
  light(): void;
  lod(detailed: boolean): void;
  dispose(): void;
}

export interface LoadedAvatarFactory {
  createAvatar(appearance: HallAvatarAppearance): HallAvatarInstance;
  dispose(): void;
}

function disposeSceneMeshes(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.SkinnedMesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        (m as THREE.MeshStandardMaterial | undefined)?.map?.dispose();
        m?.dispose();
      }
    }
  });
}

/**
 * Loads the base avatar rig, animation clips, and palette swatch lookup.
 */
export async function loadAvatarFactory(
  worldOrPromise: LoadedHallWorld | Promise<LoadedHallWorld>,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<LoadedAvatarFactory> {
  const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const downloads = Promise.all([
    gltfLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.avatar),
    fetch(baseUrl + HALL_ASSET_PATHS.palette, { signal }).then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch avatar palette (${res.status})`);
      }
      return (await res.json()) as Record<string, number>;
    }),
  ]);
  const [[gltf, paletteIndex], world] = await Promise.all([downloads, worldOrPromise]).catch(
    (err: unknown) => {
      // A file that arrives after the failure is still released.
      downloads.then(([late]) => disposeSceneMeshes(late.scene), () => {});
      throw err;
    },
  );

  if (signal?.aborted) {
    disposeSceneMeshes(gltf.scene);
    throw new DOMException('Aborted', 'AbortError');
  }

  const rig = gltf.scene.getObjectByName('Avatar_Rig');
  if (!rig) {
    disposeSceneMeshes(gltf.scene);
    throw new Error('Avatar_Rig missing in avatar.glb');
  }

  const rawExtras = rig.userData as Partial<AvatarRigExtras>;
  const extras: AvatarRigExtras = {
    walk_stride: rawExtras.walk_stride ?? 1.28,
    jog_stride: rawExtras.jog_stride ?? 1.86,
    walk_seconds: rawExtras.walk_seconds ?? 0.8,
    jog_seconds: rawExtras.jog_seconds ?? 0.66,
  };

  const findSkinnedParts = (root: THREE.Object3D): Record<string, THREE.SkinnedMesh> => {
    const parts: Record<string, THREE.SkinnedMesh> = {};
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        const key = obj.name.startsWith('Avatar_') ? obj.name : (obj.parent?.name ?? obj.name);
        parts[key] = obj;
      }
    });
    return parts;
  };

  const baseParts = findSkinnedParts(gltf.scene);
  const firstPart = Object.values(baseParts)[0];
  if (!firstPart) {
    disposeSceneMeshes(gltf.scene);
    throw new Error('No SkinnedMesh parts found in avatar.glb');
  }

  const boneNames = firstPart.skeleton.bones.map((b) => b.name);
  const boneInverses = boneNames.map((n) => {
    const obj = gltf.scene.getObjectByName(n);
    return obj ? obj.matrixWorld.clone().invert() : new THREE.Matrix4();
  });

  const cellOf = (u: number, v: number): number => {
    const r = Math.floor((v * 512 - 384) / 16);
    return r < 0 ? -1 : r * 32 + Math.floor(u * 32);
  };

  const flat: Record<string, FlatPart> = {};
  const decodeParts = (parts: Record<string, THREE.SkinnedMesh>): void => {
    for (const [name, mesh] of Object.entries(parts)) {
      const geom = mesh.geometry;
      const posAttr = geom.attributes.position;
      const norAttr = geom.attributes.normal;
      const uvAttr = geom.attributes.uv;
      const colAttr = geom.attributes.color;
      const siAttr = geom.attributes.skinIndex;
      const swAttr = geom.attributes.skinWeight;
      const n = posAttr.count;
      const b0 = mesh.skeleton.bones[0];
      const fix = b0.matrixWorld.clone().multiply(mesh.skeleton.boneInverses[0]);
      const normalMat = new THREE.Matrix3().getNormalMatrix(fix);
      const boneMap = mesh.skeleton.bones.map((b) => boneNames.indexOf(b.name));
      const vec = new THREE.Vector3();

      const part: FlatPart = {
        n,
        pos: new Float32Array(n * 3),
        nor: new Float32Array(n * 3),
        uv: new Float32Array(n * 2),
        col: new Float32Array(n * 3),
        si: new Uint8Array(n * 4),
        sw: new Float32Array(n * 4),
        index: geom.index ? Array.from(geom.index.array) : [],
      };

      for (let i = 0; i < n; i++) {
        vec.fromBufferAttribute(posAttr, i).applyMatrix4(fix).toArray(part.pos, i * 3);
        vec.fromBufferAttribute(norAttr, i).applyMatrix3(normalMat).normalize().toArray(part.nor, i * 3);
        part.uv[i * 2] = uvAttr.getX(i);
        part.uv[i * 2 + 1] = uvAttr.getY(i);
        for (let c = 0; c < 3; c++) {
          part.col[i * 3 + c] = colAttr ? colAttr.getComponent(i, c) : 1;
        }
        let weightSum = 0;
        for (let c = 0; c < 4; c++) {
          const mappedBone = boneMap[siAttr.getComponent(i, c)];
          part.si[i * 4 + c] = mappedBone >= 0 ? mappedBone : 0;
          const w = swAttr.getComponent(i, c);
          part.sw[i * 4 + c] = w;
          weightSum += w;
        }
        const normFactor = weightSum || 1;
        for (let c = 0; c < 4; c++) {
          part.sw[i * 4 + c] /= normFactor;
        }
      }
      flat[name] = part;
    }
  };

  decodeParts(baseParts);

  const bareRig = cloneRig(rig);
  for (const child of [...bareRig.children]) {
    if (child instanceof THREE.SkinnedMesh || child.type === 'Group') {
      bareRig.remove(child);
    }
  }

  const mergeParts = (use: readonly string[], plan: DressPlan): THREE.BufferGeometry => {
    const list = use.map((key) => {
      const part = flat[key];
      if (!part) throw new Error(`Missing avatar part: ${key}`);
      return part;
    });
    const totalVerts = list.reduce((sum, p) => sum + p.n, 0);

    const joinTyped = <T extends Float32Array | Uint8Array>(
      field: 'pos' | 'nor' | 'uv' | 'col' | 'si' | 'sw',
      stride: number,
      Ctor: new (len: number) => T,
    ): T => {
      const out = new Ctor(totalVerts * stride);
      let offset = 0;
      for (const p of list) {
        out.set(p[field], offset);
        offset += p[field].length;
      }
      return out;
    };

    const uv = joinTyped('uv', 2, Float32Array);
    const col = joinTyped('col', 3, Float32Array);
    const swapTable = (swaps: Record<string, string>): Map<number, number> => {
      const map = new Map<number, number>();
      for (const [fromKey, toKey] of Object.entries(swaps)) {
        const fromIdx = paletteIndex[fromKey];
        const toIdx = paletteIndex[toKey];
        if (fromIdx !== undefined && toIdx !== undefined) map.set(fromIdx, toIdx);
      }
      return map;
    };
    const swaps = swapTable(plan.swap);
    const gloves = plan.hands ? swapTable(plan.hands) : null;
    const hairCell = paletteIndex.hair_black;

    let vertIdx = 0;
    list.forEach((part, idx) => {
      const map = gloves && /Hands/.test(use[idx]) ? gloves : swaps;
      const tips = /_Hair_/.test(use[idx]) ? plan.tips : null;
      const end = vertIdx + part.n;
      for (; vertIdx < end; vertIdx++) {
        const u = uv[vertIdx * 2];
        const swatch = cellOf(u, uv[vertIdx * 2 + 1]);
        if (tips && swatch === hairCell) {
          // The dye fades in along the right half of the hair swatch.
          const e = Math.min(1, Math.max(0, (((u * 512) % 16) - 8) / 4));
          for (let c = 0; c < 3; c++) col[vertIdx * 3 + c] *= 1 + e * (tips[c] - 1);
        }
        const next = map.get(swatch);
        if (next !== undefined) {
          uv[vertIdx * 2] = ((next % 32) * 16 + 8) / 512;
          uv[vertIdx * 2 + 1] = (384 + Math.floor(next / 32) * 16 + 8) / 512;
        }
      }
    });

    const pos = joinTyped('pos', 3, Float32Array);
    const hasHeadphones = use.some((k) => /Headphones/.test(k));
    let posOffset = 0;
    list.forEach((part, idx) => {
      const end = posOffset + part.n * 3;
      if (plan.body !== 'Regular' && SHAPED_PART_RE.test(use[idx])) {
        shapeVertices(pos, plan.body, posOffset, end);
      }
      if (hasHeadphones && /Hair_(Afro|TwoBlock)/.test(use[idx])) {
        grooveHeadphoneHair(pos, posOffset, end);
      }
      posOffset = end;
    });

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(joinTyped('nor', 3, Float32Array), 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));

    const cloth = new Float32Array(totalVerts);
    let clothOffset = 0;
    list.forEach((part, idx) => {
      if (/Skin_/.test(use[idx])) {
        cloth.fill(1, clothOffset, clothOffset + part.n);
      }
      clothOffset += part.n;
    });
    geom.setAttribute('cloth', new THREE.BufferAttribute(cloth, 1));
    geom.setAttribute('skinIndex', new THREE.BufferAttribute(joinTyped('si', 4, Uint8Array), 4));
    geom.setAttribute('skinWeight', new THREE.BufferAttribute(joinTyped('sw', 4, Float32Array), 4));

    const indices: number[] = [];
    let indexOffset = 0;
    for (const part of list) {
      for (const idx of part.index) {
        indices.push(idx + indexOffset);
      }
      indexOffset += part.n;
    }
    geom.setIndex(indices);
    return geom;
  };

  let factoryDisposed = false;
  const packs = new Map<string, Promise<void>>();
  const loadedPacks = new Set<string>();

  // One request per file and factory; a failed one stays failed.
  const loadPack = (name: string): Promise<void> => {
    let pack = packs.get(name);
    if (!pack) {
      pack = gltfLoader.loadAsync(`${baseUrl}${name}.glb`).then((file) => {
        // Parts are copied into `flat`, so the file can be released at once.
        try {
          if (!factoryDisposed) {
            decodeParts(findSkinnedParts(file.scene));
            loadedPacks.add(name);
          }
        } finally {
          disposeSceneMeshes(file.scene);
        }
      });
      packs.set(name, pack);
    }
    return pack;
  };

  const createAvatar = (appearance: HallAvatarAppearance): HallAvatarInstance => {
    const root = new THREE.Group();
    root.name = 'LocalAvatar';
    const clonedRig = cloneRig(bareRig);
    root.add(clonedRig);

    const material = createProbedMaterial(world.palette, world.places?.light.amb, 0.45) as THREE.MeshStandardMaterial;
    material.side = THREE.DoubleSide;
    material.vertexColors = true; // baked shading and dyed hair tips

    const build = (look: HallAvatarAppearance) => {
      const plan = resolveDressPlan(look);
      return {
        body: plan.body,
        near: mergeParts(plan.parts, plan),
        far: mergeParts(plan.parts.map((p) => `${p}_Far`), plan),
      };
    };

    const needed = requiredPackFiles(appearance);
    let ready = needed.every((name) => loadedPacks.has(name));
    let dressed: ReturnType<typeof build>;
    try {
      dressed = build(ready ? appearance : plainFallbackAppearance(appearance));
    } catch {
      // A hair or top this build does not know (newer server): the default look, not a failed hall.
      dressed = build(DEFAULT_APPEARANCE);
      ready = true;
    }
    let detailed = true;
    let disposed = false;

    const mesh = new THREE.SkinnedMesh(dressed.near, material);
    mesh.name = 'Avatar';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);

    if (!ready) {
      Promise.all(needed.map(loadPack))
        .then(() => {
          if (disposed || factoryDisposed) return;
          const full = build(appearance);
          dressed.near.dispose();
          dressed.far.dispose();
          dressed = full;
          mesh.geometry = detailed ? full.near : full.far;
        })
        .catch((err: unknown) => {
          console.warn('Hall avatar keeps the near look', err);
        });
    }

    const bones = boneNames
      .map((n) => clonedRig.getObjectByName(n))
      .filter((b): b is THREE.Bone => b instanceof THREE.Bone);
    mesh.bind(
      new THREE.Skeleton(
        bones,
        boneInverses.map((m) => m.clone()),
      ),
      new THREE.Matrix4(),
    );

    const mixer = new THREE.AnimationMixer(clonedRig);
    const actions: Record<string, THREE.AnimationAction> = Object.fromEntries(
      gltf.animations.map((clip) => [clip.name.replace('Avatar_', ''), mixer.clipAction(clip)]),
    );
    if (actions.SitDown) {
      actions.SitDown.setLoop(THREE.LoopOnce, 1);
      actions.SitDown.clampWhenFinished = true;
    }

    let currentAction: THREE.AnimationAction | undefined;
    const stand = (up: boolean): void => {
      root.scale.setScalar(up ? SHAPES[dressed.body].tall : 1);
    };

    const play = (
      name: string,
      { fade = 0.25, at = 0, speed = 1 }: { fade?: number; at?: number; speed?: number } = {},
    ): THREE.AnimationAction | undefined => {
      const action = actions[name];
      const jog = actions.Jog;
      if (!action) return undefined;
      action.timeScale = speed;
      if (action === currentAction) return action;

      if (currentAction === actions.Walk && jog) {
        if (fade) jog.fadeOut(fade);
        else jog.stop();
      }
      action.reset().play();
      action.time = at;

      if (action === actions.Walk && jog) {
        action.weight = 1;
        jog.reset().play();
        jog.weight = 0;
        if (currentAction && fade) jog.fadeIn(fade);
      }
      if (currentAction && fade) {
        action.crossFadeFrom(currentAction, fade, false);
      } else {
        currentAction?.stop();
      }
      currentAction = action;
      stand(/Stand|Walk/.test(name));
      return action;
    };

    const stride = (velocity: number, fade = 0.15): void => {
      play('Walk', { fade });
      const walk = actions.Walk;
      const jog = actions.Jog;
      if (!walk || !jog) return;
      const k = Math.min(1, Math.max(0, (velocity - PACE.walk) / (PACE.fast - PACE.walk)));
      const len = extras.walk_stride + (extras.jog_stride - extras.walk_stride) * k;
      walk.weight = 1 - k;
      jog.weight = k;
      walk.timeScale = (velocity / len) * extras.walk_seconds;
      jog.timeScale = (velocity / len) * extras.jog_seconds;
      jog.time = ((walk.time / extras.walk_seconds) * extras.jog_seconds) % extras.jog_seconds;
    };

    const light = (): void => {
      const probe = material.userData.probe as { value: THREE.Vector3 } | undefined;
      if (probe) {
        world.probeAt(root.position.x, root.position.z, 1.3, probe.value).multiplyScalar(1.35);
      }
    };

    const lod = (next: boolean): void => {
      detailed = next;
      mesh.geometry = detailed ? dressed.near : dressed.far;
    };

    const dispose = (): void => {
      disposed = true;
      mixer.stopAllAction();
      mixer.uncacheRoot(clonedRig);
      dressed.near.dispose();
      dressed.far.dispose();
      material.dispose();
      mesh.skeleton.dispose(); // frees the bone texture
      root.removeFromParent();
    };

    return {
      root,
      mesh,
      mixer,
      play,
      stride,
      light,
      lod,
      dispose,
    };
  };

  const dispose = (): void => {
    factoryDisposed = true;
    disposeSceneMeshes(gltf.scene);
  };

  return { createAvatar, dispose };
}
