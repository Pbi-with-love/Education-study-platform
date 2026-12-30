import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';

import { PACE } from './movement';
import { HALL_ASSET_PATHS } from './sampleLayout';
import type { HallAvatarAppearance } from './types';
import { createProbedMaterial, type LoadedHallWorld } from './worldLoader';

const SHAPES = {
  Slim: { w: -0.07, d: -0.09, arm: -0.09, leg: -0.06, tall: 0.97 },
  Regular: { w: 0, d: 0, arm: 0, leg: 0, tall: 1 },
  Broad: { w: 0.1, d: 0.17, arm: 0.11, leg: 0.09, tall: 1.02 },
} as const;

const SHAPED_PART = /Top_|Bottom_|Skin_|Acc_Backpack/;
const SKIN_TONES = ['', '_s', '_b', '_l'] as const;

const HAIR_BROW: Record<string, string> = {
  hair_black: 'hair_black',
  hair_brown: 'hair_brown',
  hair_chest: 'hair_chest',
  hair_ginger: 'brow_ginger',
  hair_blonde: 'brow_blonde',
  hair_grey: 'hair_grey',
  hair_cherry: 'brow_cherry',
  hair_rose: 'brow_rose',
  hair_violet: 'brow_violet',
  hair_ocean: 'brow_ocean',
  hair_mint: 'brow_mint',
  hair_snow: 'brow_snow',
};

const HAIR_NEAR: Record<string, string> = {
  Ponytail: 'Bun',
  Braids: 'Long',
  Afro: 'Curly',
  TwoBlock: 'Crop',
  Wolf: 'Tousled',
  HalfBun: 'Long',
};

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

function twoSwatch(a: string, b: string): Record<string, string> {
  return { [a]: b, [`${a}_dk`]: `${b}_dk` };
}

function dressAvatar(o: HallAvatarAppearance): {
  parts: string[];
  swap: Record<string, string>;
  body: 'Slim' | 'Regular' | 'Broad';
} {
  const acc = o.acc ?? [];
  const hairCol = o.hairColor ?? 'hair_black';
  const hasBeanie = acc.includes('Beanie');
  const clothes = [`Top_${o.top}`, `Bottom_${o.bottom}`, 'Shoes'];
  const parts = [
    'Head',
    `Face_${o.face ?? 'A'}`,
    `Hair_${o.hair}${hasBeanie ? '_Hat' : ''}`,
    'Hands',
    ...clothes,
    ...acc.map((a) => `Acc_${a}`),
  ].map((p) => `Avatar_${p}`);

  const paint = {
    ...twoSwatch('rust', o.topColor),
    ...twoSwatch('charcoal', o.bottomColor),
    shoe_green: o.shoes ?? 'shoe_green',
  };

  const skinSwaps = Object.fromEntries(
    SKIN_TONES.map((k) => [`skin1${k}`, `skin${o.skin}${k}`]),
  );
  const rawSwap: Record<string, string> = {
    ...paint,
    hair_black: hairCol,
    brow: HAIR_BROW[hairCol] ?? 'hair_black',
    ...skinSwaps,
    ...twoSwatch('pack', o.packColor ?? 'pack'),
    ...twoSwatch('beanie', o.hatColor ?? 'beanie'),
  };

  const swap = Object.fromEntries(
    Object.entries(rawSwap).filter(([a, b]) => a !== b),
  );
  return { parts, swap, body: o.body ?? 'Regular' };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function applyBodyShape(
  p: Float32Array,
  body: 'Slim' | 'Regular' | 'Broad',
  from: number,
  to: number,
): void {
  const k = SHAPES[body];
  for (let i = from; i < to; i += 3) {
    const x = p[i];
    const z = p[i + 1];
    const y = -p[i + 2];
    const sg = Math.sign(x);
    const ax = Math.abs(x);
    const s = (ax - 0.143) * 0.5 - (z - 0.988) * 0.8660254;
    const arm = smoothstep(0.02, 0.08, s) * smoothstep(0.13, 0.17, ax) * smoothstep(0.5, 0.6, z);
    const leg = 1 - smoothstep(0.5, 0.64, z);
    const headKeep = 1 - smoothstep(1.09, 1.15, z);
    const dx =
      headKeep * k.w * Math.min(ax, 0.15) * (1 - leg) * (1 - smoothstep(0.1, 0.34, s) * arm);
    const dy = headKeep * k.d * Math.min(0.12, Math.max(-0.12, y - 0.005)) * (1 - arm) * (1 - leg);
    const cx = 0.143 + 0.5 * s;
    const cz = 0.988 - 0.8660254 * s;
    p[i] = x + sg * (dx + arm * k.arm * (ax - cx) + leg * k.leg * (ax - 0.082) * Math.min(1, ax / 0.05));
    p[i + 2] = -(y + dy + arm * k.arm * (y - 0.01) + leg * k.leg * (y - 0.008));
    p[i + 1] = z + arm * k.arm * (z - cz);
  }
}

function applyHeadphoneGroove(p: Float32Array, from: number, to: number): void {
  for (let i = from; i < to; i += 3) {
    const dx = p[i];
    const dy = p[i + 1] - 1.234;
    const r = Math.hypot(dx / 0.22, dy / 0.246);
    const t = Math.min(1, Math.max(0, (Math.abs(p[i + 2] + 0.018) - 0.034) / 0.032));
    const k = 1 - t * t * (3 - 2 * t);
    if (k > 0 && r > 1) {
      const q = 1 + (1 / r - 1) * k;
      p[i] = dx * q;
      p[i + 1] = 1.234 + dy * q;
    }
  }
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
        m?.dispose();
      }
    }
  });
}

/**
 * Loads the base avatar rig, animation clips, and palette swatch lookup.
 */
export async function loadAvatarFactory(
  world: LoadedHallWorld,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<LoadedAvatarFactory> {
  const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [gltf, paletteIndex] = await Promise.all([
    gltfLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.avatar),
    fetch(baseUrl + HALL_ASSET_PATHS.palette, { signal }).then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch avatar palette (${res.status})`);
      }
      return (await res.json()) as Record<string, number>;
    }),
  ]);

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

  const mergeParts = (
    use: readonly string[],
    swap: Record<string, string>,
    body: 'Slim' | 'Regular' | 'Broad',
  ): THREE.BufferGeometry => {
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
    const swapMap = new Map<number, number>();
    for (const [fromKey, toKey] of Object.entries(swap)) {
      const fromIdx = paletteIndex[fromKey];
      const toIdx = paletteIndex[toKey];
      if (fromIdx !== undefined && toIdx !== undefined) {
        swapMap.set(fromIdx, toIdx);
      }
    }

    let vertIdx = 0;
    list.forEach((part) => {
      const end = vertIdx + part.n;
      for (; vertIdx < end; vertIdx++) {
        const swatch = cellOf(uv[vertIdx * 2], uv[vertIdx * 2 + 1]);
        const nextSwatch = swapMap.get(swatch);
        if (nextSwatch !== undefined) {
          uv[vertIdx * 2] = ((nextSwatch % 32) * 16 + 8) / 512;
          uv[vertIdx * 2 + 1] = (384 + Math.floor(nextSwatch / 32) * 16 + 8) / 512;
        }
      }
    });

    const pos = joinTyped('pos', 3, Float32Array);
    const hasHeadphones = use.some((k) => /Headphones/.test(k));
    let posOffset = 0;
    list.forEach((part, idx) => {
      const end = posOffset + part.n * 3;
      if (body !== 'Regular' && SHAPED_PART.test(use[idx])) {
        applyBodyShape(pos, body, posOffset, end);
      }
      if (hasHeadphones && /Hair_(Afro|TwoBlock)/.test(use[idx])) {
        applyHeadphoneGroove(pos, posOffset, end);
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

  const createAvatar = (appearance: HallAvatarAppearance): HallAvatarInstance => {
    const safeAppearance: HallAvatarAppearance = {
      ...appearance,
      set: undefined,
      hair: HAIR_NEAR[appearance.hair] ?? appearance.hair,
    };
    const root = new THREE.Group();
    root.name = 'LocalAvatar';
    const clonedRig = cloneRig(bareRig);
    root.add(clonedRig);

    const material = createProbedMaterial(world.palette, 0.45);
    material.side = THREE.DoubleSide;

    const dressed = dressAvatar(safeAppearance);
    const nearGeom = mergeParts(dressed.parts, dressed.swap, dressed.body);
    const farGeom = mergeParts(
      dressed.parts.map((p) => `${p}_Far`),
      dressed.swap,
      dressed.body,
    );

    const mesh = new THREE.SkinnedMesh(nearGeom, material);
    mesh.name = 'Avatar';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);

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

    const lod = (detailed: boolean): void => {
      mesh.geometry = detailed ? nearGeom : farGeom;
    };

    const dispose = (): void => {
      mixer.stopAllAction();
      mixer.uncacheRoot(clonedRig);
      nearGeom.dispose();
      farGeom.dispose();
      material.dispose();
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
    disposeSceneMeshes(gltf.scene);
  };

  return { createAvatar, dispose };
}
