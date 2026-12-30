import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import {
  cloneAppearance,
  grooveHeadphoneHair,
  plainFallbackAppearance,
  requiredPackFiles,
  resolveDressPlan,
  shapeVertices,
} from './rules';
import type {
  AvatarAppearance,
  AvatarBody,
  AvatarPose,
  AvatarStageController,
  AvatarStageOptions,
  DressPlan,
} from './types';
import { SHAPED_PART_RE, SHAPES } from './wardrobe';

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

const INITIAL_YAW = -0.32;

function createSoftContactTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / half - 1;
      const dy = (y + 0.5) / half - 1;
      const dist = Math.hypot(dx, dy);
      const alpha = dist >= 1 ? 0 : Math.round(Math.pow(1 - dist, 1.8) * 145);
      const idx = (y * size + x) * 4;
      data[idx] = 28;
      data[idx + 1] = 16;
      data[idx + 2] = 10;
      data[idx + 3] = alpha;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createLibraryChair(disposables: Array<{ dispose: () => void }>): THREE.Group {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7c5438,
    roughness: 0.72,
    metalness: 0.04,
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    color: 0x4e6c52,
    roughness: 0.86,
    metalness: 0.0,
  });
  disposables.push(woodMat, cushionMat);

  const addPart = (
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    disposables.push(geom);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  // Four legs
  const legGeom = new THREE.BoxGeometry(0.036, 0.37, 0.036);
  disposables.push(legGeom);
  for (const lx of [-0.17, 0.17]) {
    for (const lz of [-0.16, 0.16]) {
      const leg = new THREE.Mesh(legGeom, woodMat);
      leg.position.set(lx, 0.185, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      group.add(leg);
    }
  }

  // Seat frame & green cushion (top flush ~0.41m under Avatar_SitRead hips)
  addPart(new THREE.BoxGeometry(0.41, 0.032, 0.39), woodMat, 0, 0.365, 0);
  addPart(new THREE.BoxGeometry(0.39, 0.036, 0.37), cushionMat, 0, 0.392, 0.005);

  // Backrest posts & padded back cushion
  addPart(new THREE.BoxGeometry(0.034, 0.48, 0.034), woodMat, -0.17, 0.62, -0.18);
  addPart(new THREE.BoxGeometry(0.034, 0.48, 0.034), woodMat, 0.17, 0.62, -0.18);
  addPart(new THREE.BoxGeometry(0.38, 0.034, 0.032), woodMat, 0, 0.85, -0.18);
  addPart(new THREE.BoxGeometry(0.34, 0.25, 0.038), cushionMat, 0, 0.68, -0.175);

  return group;
}

function createProbedAvatarMaterial(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const mat = source.clone();
  mat.side = THREE.DoubleSide;
  mat.vertexColors = true;
  mat.userData.probe = { value: new THREE.Vector3(1.45, 1.45, 1.45) };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uProbe = mat.userData.probe as { value: THREE.Vector3 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uProbe;\nattribute float cloth;\nvarying vec3 vProbe;\nvarying float vCloth;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvProbe = uProbe;\nvCloth = cloth;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vProbe;\nvarying float vCloth;',
      )
      .replace(
        '#include <lights_fragment_maps>',
        '#include <lights_fragment_maps>\nirradiance *= vProbe * vec3(1.360, 1.500, 1.900); radiance *= vProbe * (gl_FrontFacing ? 1. : 1. - .75 * vCloth);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n{ vec3 v = normalize(vViewPosition); normal = normalize(normal - 2. * min(0., dot(normal, v)) * v); }',
      )
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight += (gl_FrontFacing ? 1. : 1. - vCloth) * vProbe * (diffuseColor.rgb * .7 + .06) * vec3(1., .86, .66) * 0.45 * pow(1. - saturate(dot(normalize(vViewPosition), normal)), 2.5);\n#include <opaque_fragment>',
      );
  };
  mat.customProgramCacheKey = () => 'probed0.45';
  return mat;
}

function findSkinnedParts(gltf: GLTF): Record<string, THREE.SkinnedMesh> {
  const parts: Record<string, THREE.SkinnedMesh> = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const mesh = obj as THREE.SkinnedMesh;
      const partName = mesh.name.startsWith('Avatar_')
        ? mesh.name
        : mesh.parent?.name || mesh.name;
      parts[partName] = mesh;
    }
  });
  return parts;
}

function cellOf(u: number, v: number): number {
  const r = Math.floor((v * 512 - 384) / 16);
  return r < 0 ? -1 : r * 32 + Math.floor(u * 32);
}

/** Creates and mounts the self-contained Three.js r188 avatar studio stage. */
export async function createAvatarStage(
  options: AvatarStageOptions,
): Promise<AvatarStageController> {
  const { canvas, assetBase, appearance, pose, reducedMotion, signal, onContextLost } = options;

  if (signal?.aborted) {
    throw new Error('Aborted');
  }

  // Probe WebGL on a detached canvas so target canvas attributes stay untouched for WebGLRenderer
  const probeCanvas = document.createElement('canvas');
  const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
  if (!probeGl) {
    throw new Error('WebGL unavailable');
  }

  const base = assetBase.endsWith('/') ? assetBase : `${assetBase}/`;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const hdrLoader = new HDRLoader();

  let disposed = false;
  const disposables: Array<{ dispose: () => void }> = [];

  const [gltf, paletteIdx, envTexture] = await Promise.all([
    loader.loadAsync(`${base}avatar.glb`),
    fetch(`${base}palette.json`).then((res) => {
      if (!res.ok) throw new Error(`Failed to fetch palette.json (${res.status})`);
      return res.json() as Promise<Record<string, number>>;
    }),
    hdrLoader.loadAsync(`${base}hall_env.hdr`).catch(() => null),
  ]);

  if (signal?.aborted || disposed) {
    envTexture?.dispose();
    throw new Error('Aborted');
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    envTexture?.dispose();
    throw err instanceof Error ? err : new Error('Failed to create WebGLRenderer');
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x4a5a4c);
  if (envTexture) {
    envTexture.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = envTexture;
    scene.environmentIntensity = 0.85;
  }

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);

  const rigObj = gltf.scene.getObjectByName('Avatar_Rig');
  const baseParts = findSkinnedParts(gltf);
  const firstPart = Object.values(baseParts)[0];
  if (!rigObj || !firstPart) {
    envTexture?.dispose();
    renderer.dispose();
    throw new Error('Invalid avatar.glb rig');
  }

  const sourceMat = firstPart.material;
  if (!(sourceMat instanceof THREE.MeshStandardMaterial)) {
    envTexture?.dispose();
    renderer.dispose();
    throw new Error('Expected MeshStandardMaterial on avatar.glb');
  }
  const avatarMat = createProbedAvatarMaterial(sourceMat);
  disposables.push(avatarMat);

  const boneNames = firstPart.skeleton.bones.map((bone) => bone.name);
  const invMatrices = boneNames.map((boneName) => {
    const boneNode = gltf.scene.getObjectByName(boneName);
    if (!boneNode) throw new Error(`Missing bone ${boneName}`);
    return boneNode.matrixWorld.clone().invert();
  });

  const flat: Record<string, FlatPart> = {};
  const decodeParts = (parts: Record<string, THREE.SkinnedMesh>) => {
    for (const [partName, mesh] of Object.entries(parts)) {
      const geom = mesh.geometry;
      const posAttr = geom.attributes.position;
      const norAttr = geom.attributes.normal;
      const uvAttr = geom.attributes.uv;
      const colAttr = geom.attributes.color;
      const siAttr = geom.attributes.skinIndex;
      const swAttr = geom.attributes.skinWeight;
      const indexAttr = geom.index;
      if (!posAttr || !norAttr || !uvAttr || !siAttr || !swAttr || !indexAttr) continue;

      const count = posAttr.count;
      const b0 = mesh.skeleton.bones[0];
      const fix = b0.matrixWorld.clone().multiply(mesh.skeleton.boneInverses[0]);
      const v = new THREE.Vector3();
      const nm = new THREE.Matrix3().getNormalMatrix(fix);
      const boneMap = mesh.skeleton.bones.map((bone) => boneNames.indexOf(bone.name));

      const out: FlatPart = {
        n: count,
        pos: new Float32Array(count * 3),
        nor: new Float32Array(count * 3),
        uv: new Float32Array(count * 2),
        col: new Float32Array(count * 3),
        si: new Uint8Array(count * 4),
        sw: new Float32Array(count * 4),
        index: Array.from(indexAttr.array),
      };

      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(fix).toArray(out.pos, i * 3);
        v.fromBufferAttribute(norAttr, i).applyMatrix3(nm).normalize().toArray(out.nor, i * 3);
        out.uv[i * 2] = uvAttr.getX(i);
        out.uv[i * 2 + 1] = uvAttr.getY(i);
        for (let c = 0; c < 3; c++) {
          out.col[i * 3 + c] = colAttr ? colAttr.getComponent(i, c) : 1;
        }
        let weightSum = 0;
        for (let c = 0; c < 4; c++) {
          out.si[i * 4 + c] = Math.max(0, boneMap[siAttr.getComponent(i, c)] ?? 0);
          const w = swAttr.getComponent(i, c);
          out.sw[i * 4 + c] = w;
          weightSum += w;
        }
        const norm = weightSum || 1;
        for (let c = 0; c < 4; c++) {
          out.sw[i * 4 + c] /= norm;
        }
      }

      flat[partName] = out;
    }
  };

  decodeParts(baseParts);

  const packPromises = new Map<string, Promise<void>>();
  const loadedPacks = new Set<string>();

  const loadPack = (packName: string): Promise<void> => {
    if (loadedPacks.has(packName)) return Promise.resolve();
    const existing = packPromises.get(packName);
    if (existing) return existing;

    const promise = loader
      .loadAsync(`${base}${packName}.glb`)
      .then((packGltf) => {
        decodeParts(findSkinnedParts(packGltf));
        loadedPacks.add(packName);
      })
      .catch((err) => {
        packPromises.delete(packName);
        throw err;
      });

    packPromises.set(packName, promise);
    return promise;
  };

  const hairCell = paletteIdx.hair_black ?? 52;

  const mergeParts = (use: string[], plan: DressPlan): THREE.BufferGeometry => {
    const list = use.map((name) => {
      const part = flat[name];
      if (!part) throw new Error(`Missing avatar part ${name}`);
      return part;
    });
    const totalVerts = list.reduce((acc, part) => acc + part.n, 0);
    const geom = new THREE.BufferGeometry();

    const joinFloat = (key: 'pos' | 'nor' | 'uv' | 'col' | 'sw', stride: number) => {
      const out = new Float32Array(totalVerts * stride);
      let offset = 0;
      for (const part of list) {
        out.set(part[key], offset);
        offset += part[key].length;
      }
      return out;
    };

    const joinUint8 = (key: 'si', stride: number) => {
      const out = new Uint8Array(totalVerts * stride);
      let offset = 0;
      for (const part of list) {
        out.set(part[key], offset);
        offset += part[key].length;
      }
      return out;
    };

    const buildSwapTable = (mapObj: Record<string, string>) => {
      const map = new Map<number, number>();
      for (const [fromKey, toKey] of Object.entries(mapObj)) {
        const fromIdx = paletteIdx[fromKey];
        const toIdx = paletteIdx[toKey];
        if (fromIdx !== undefined && toIdx !== undefined) {
          map.set(fromIdx, toIdx);
        }
      }
      return map;
    };

    const uv = joinFloat('uv', 2);
    const col = joinFloat('col', 3);
    const allSwaps = buildSwapTable(plan.swap);
    const gloveSwaps = plan.hands ? buildSwapTable(plan.hands) : null;

    let vertIdx = 0;
    list.forEach((part, partIdx) => {
      const partName = use[partIdx];
      const to = gloveSwaps && /Hands/.test(partName) ? gloveSwaps : allSwaps;
      const dye = Boolean(plan.tips && /_Hair_/.test(partName));
      const end = vertIdx + part.n;
      for (; vertIdx < end; vertIdx++) {
        const u = uv[vertIdx * 2];
        const c = cellOf(u, uv[vertIdx * 2 + 1]);
        if (dye && c === hairCell && plan.tips) {
          const e = Math.min(1, Math.max(0, ((u * 512) % 16 - 8) / 4));
          for (let q = 0; q < 3; q++) {
            col[vertIdx * 3 + q] *= 1 + e * (plan.tips[q] - 1);
          }
        }
        const mapped = to.get(c);
        if (mapped !== undefined) {
          uv[vertIdx * 2] = ((mapped % 32) * 16 + 8) / 512;
          uv[vertIdx * 2 + 1] = (384 + Math.floor(mapped / 32) * 16 + 8) / 512;
        }
      }
    });

    const pos = joinFloat('pos', 3);
    const hasHeadphones = use.some((name) => /Headphones/.test(name));
    let floatOffset = 0;
    list.forEach((part, partIdx) => {
      const to = floatOffset + part.n * 3;
      const partName = use[partIdx];
      if (plan.body !== 'Regular' && SHAPED_PART_RE.test(partName)) {
        shapeVertices(pos, plan.body, floatOffset, to);
      }
      if (hasHeadphones && /Hair_(Afro|TwoBlock)/.test(partName)) {
        grooveHeadphoneHair(pos, floatOffset, to);
      }
      floatOffset = to;
    });

    const cloth = new Float32Array(totalVerts);
    let clothOffset = 0;
    list.forEach((part, partIdx) => {
      if (/Skin_/.test(use[partIdx])) {
        cloth.fill(1, clothOffset, clothOffset + part.n);
      }
      clothOffset += part.n;
    });

    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(joinFloat('nor', 3), 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geom.setAttribute('cloth', new THREE.BufferAttribute(cloth, 1));
    geom.setAttribute('skinIndex', new THREE.BufferAttribute(joinUint8('si', 4), 4));
    geom.setAttribute('skinWeight', new THREE.BufferAttribute(joinFloat('sw', 4), 4));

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

  // Studio environment: warm oak floor disc, subtle green carpet, contact shadow, lights
  const floorGeom = new THREE.CircleGeometry(2.1, 48);
  floorGeom.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x8b6240,
    roughness: 0.78,
    metalness: 0.02,
  });
  const floorMesh = new THREE.Mesh(floorGeom, floorMat);
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);
  disposables.push(floorGeom, floorMat);

  const rugGeom = new THREE.PlaneGeometry(1.45, 1.05);
  rugGeom.rotateX(-Math.PI / 2);
  const rugMat = new THREE.MeshStandardMaterial({
    color: 0x4b6a4e,
    roughness: 0.9,
    metalness: 0.0,
  });
  const rugMesh = new THREE.Mesh(rugGeom, rugMat);
  rugMesh.position.y = 0.002;
  rugMesh.receiveShadow = true;
  scene.add(rugMesh);
  disposables.push(rugGeom, rugMat);

  const contactTexture = createSoftContactTexture();
  const contactGeom = new THREE.PlaneGeometry(0.9, 0.9);
  contactGeom.rotateX(-Math.PI / 2);
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTexture,
    transparent: true,
    depthWrite: false,
  });
  const contactMesh = new THREE.Mesh(contactGeom, contactMat);
  contactMesh.position.y = 0.004;
  scene.add(contactMesh);
  disposables.push(contactTexture, contactGeom, contactMat);

  const keyLight = new THREE.DirectionalLight(0xffe6c2, 2.2);
  keyLight.position.set(2.4, 3.8, 3.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -1.6;
  keyLight.shadow.camera.right = 1.6;
  keyLight.shadow.camera.top = 2.2;
  keyLight.shadow.camera.bottom = -0.4;
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 12;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.radius = 2;
  scene.add(keyLight);

  const hemiLight = new THREE.HemisphereLight(0xf6eedf, 0x3b483d, 0.9);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0xffdfb0, 0.65);
  rimLight.position.set(-2.0, 2.6, -2.5);
  scene.add(rimLight);

  // Turntable + rig + procedural chair
  const turntable = new THREE.Group();
  turntable.rotation.y = INITIAL_YAW;
  scene.add(turntable);

  const chairGroup = createLibraryChair(disposables);
  chairGroup.visible = false;
  turntable.add(chairGroup);

  const avatarRoot = new THREE.Group();
  turntable.add(avatarRoot);

  const bareRig = cloneRig(rigObj);
  for (const child of [...bareRig.children]) {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh || child.type === 'Group') {
      bareRig.remove(child);
    }
  }
  avatarRoot.add(bareRig);

  const skinnedMesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), avatarMat);
  skinnedMesh.name = 'Avatar';
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.frustumCulled = false;
  avatarRoot.add(skinnedMesh);

  const skeletonBones = boneNames.map((name) => {
    const bone = bareRig.getObjectByName(name);
    if (!bone) throw new Error(`Missing cloned bone ${name}`);
    return bone as THREE.Bone;
  });
  skinnedMesh.bind(
    new THREE.Skeleton(skeletonBones, invMatrices.map((mat) => mat.clone())),
    new THREE.Matrix4(),
  );

  const mixer = new THREE.AnimationMixer(bareRig);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const clip of gltf.animations) {
    actions[clip.name.replace('Avatar_', '')] = mixer.clipAction(clip);
  }

  let currentAppearance = cloneAppearance(appearance);
  let lastCompleteAppearance = cloneAppearance(plainFallbackAppearance(appearance));
  let currentPose: AvatarPose = pose;
  let currentGeom: THREE.BufferGeometry | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  let activeRequestId = 0;

  const rebuildMesh = (target: AvatarAppearance, activePose: AvatarPose) => {
    const visibleAppearance =
      activePose === 'sit'
        ? { ...target, acc: (target.acc ?? []).filter((item) => item !== 'Backpack') }
        : target;
    const plan = resolveDressPlan(visibleAppearance);
    const heldParts =
      activePose === 'sit' && flat['Avatar_Prop_Book'] ? ['Avatar_Prop_Book'] : [];
    const nextGeom = mergeParts([...plan.parts, ...heldParts], plan);
    currentGeom?.dispose();
    currentGeom = nextGeom;
    skinnedMesh.geometry = nextGeom;

    const body: AvatarBody = plan.body;
    avatarRoot.scale.setScalar(activePose === 'sit' ? 1 : SHAPES[body].tall);
  };

  const applyPose = (nextPose: AvatarPose) => {
    currentPose = nextPose;
    chairGroup.visible = nextPose === 'sit';

    const clipKey = nextPose === 'sit' ? 'SitRead' : nextPose === 'walk' ? 'Walk' : 'Stand';
    const nextAction = actions[clipKey] ?? actions.Stand;
    if (nextAction) {
      if (activeAction && activeAction !== nextAction) {
        activeAction.stop();
      }
      nextAction.reset().play();
      if (reducedMotion) {
        nextAction.time = nextPose === 'walk' ? nextAction.getClip().duration * 0.25 : 0;
        nextAction.timeScale = 0;
      } else {
        nextAction.timeScale = 1;
      }
      activeAction = nextAction;
      mixer.update(0);
    }

    rebuildMesh(currentAppearance, currentPose);
    updateCameraFraming();
  };

  const updateCameraFraming = () => {
    const parent = canvas.parentElement;
    const width = Math.max(1, parent?.clientWidth ?? canvas.clientWidth ?? 320);
    const height = Math.max(1, parent?.clientHeight ?? canvas.clientHeight ?? 280);
    renderer.setSize(width, height, false);

    const aspect = width / height;
    const fov = 34;
    const halfRad = THREE.MathUtils.degToRad(fov / 2);
    const targetY = currentPose === 'sit' ? 0.58 : 0.72;
    const distHeight = 1.04 / Math.tan(halfRad);
    const distWidth = 0.62 / Math.max(0.18, Math.tan(halfRad) * aspect);
    const dist = Math.max(distHeight, distWidth);

    camera.fov = fov;
    camera.aspect = aspect;
    camera.position.set(0, targetY + 0.16, dist);
    camera.lookAt(0, targetY, 0);
    camera.updateProjectionMatrix();
  };

  // Initial synchronous render with base parts before loading any optional pack
  currentAppearance = cloneAppearance(lastCompleteAppearance);
  applyPose(currentPose);
  updateCameraFraming();

  // Pointer drag turntable
  canvas.style.touchAction = 'none';
  let draggingPointerId: number | null = null;
  let lastPointerX = 0;

  const onPointerDown = (e: PointerEvent) => {
    draggingPointerId = e.pointerId;
    lastPointerX = e.clientX;
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (draggingPointerId !== e.pointerId) return;
    const dx = e.clientX - lastPointerX;
    lastPointerX = e.clientX;
    turntable.rotation.y += dx * 0.01;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (draggingPointerId !== e.pointerId) return;
    draggingPointerId = null;
    if (canvas.hasPointerCapture?.(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    onContextLost();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost);

  const timer = new THREE.Timer();
  timer.connect(document);

  const renderFrame = () => {
    if (disposed || document.hidden) return;
    timer.update();
    const dt = Math.min(0.1, timer.getDelta());
    if (!reducedMotion) {
      mixer.update(dt);
    }
    renderer.render(scene, camera);
  };

  const handleVisibilityChange = () => {
    if (disposed) return;
    if (document.hidden) {
      renderer.setAnimationLoop(null);
    } else {
      timer.reset();
      renderer.setAnimationLoop(renderFrame);
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const resizeTarget = canvas.parentElement ?? canvas;
  const resizeObserver = new ResizeObserver(() => {
    if (!disposed) {
      updateCameraFraming();
      renderer.render(scene, camera);
    }
  });
  resizeObserver.observe(resizeTarget);

  if (!document.hidden) {
    renderer.setAnimationLoop(renderFrame);
  }

  const applyAppearance = async (next: AvatarAppearance): Promise<boolean> => {
    if (disposed) return false;
    const reqId = ++activeRequestId;
    const target = cloneAppearance(next);
    const needed = requiredPackFiles(target);

    if (needed.every((pack) => loadedPacks.has(pack))) {
      currentAppearance = target;
      lastCompleteAppearance = cloneAppearance(target);
      rebuildMesh(currentAppearance, currentPose);
      return true;
    }

    try {
      await Promise.all(needed.map(loadPack));
    } catch {
      if (reqId === activeRequestId && !disposed) {
        currentAppearance = cloneAppearance(lastCompleteAppearance);
        rebuildMesh(currentAppearance, currentPose);
      }
      return false;
    }

    if (disposed || reqId !== activeRequestId) {
      return false;
    }

    currentAppearance = target;
    lastCompleteAppearance = cloneAppearance(target);
    rebuildMesh(currentAppearance, currentPose);
    return true;
  };

  // Load initial optional packs if needed without blocking stage creation
  if (requiredPackFiles(appearance).length > 0) {
    void applyAppearance(appearance);
  } else {
    currentAppearance = cloneAppearance(appearance);
    lastCompleteAppearance = cloneAppearance(appearance);
    rebuildMesh(currentAppearance, currentPose);
  }

  return {
    applyAppearance,
    setPose: (nextPose) => {
      if (!disposed) applyPose(nextPose);
    },
    turnBy: (radians) => {
      if (!disposed) {
        turntable.rotation.y += radians;
        renderer.render(scene, camera);
      }
    },
    resetView: () => {
      if (!disposed) {
        turntable.rotation.y = INITIAL_YAW;
        renderer.render(scene, camera);
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      timer.disconnect();
      timer.dispose();
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);

      mixer.stopAllAction();
      currentGeom?.dispose();
      skinnedMesh.geometry.dispose();
      envTexture?.dispose();
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
