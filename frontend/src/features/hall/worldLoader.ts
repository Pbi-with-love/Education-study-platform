import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

import { createHallCrowd, type HallCrowd } from './crowdLoader';
import { parseHallPlaces } from './places';
import { HALL_ASSET_PATHS } from './sampleLayout';
import type { HallLighting, HallPlaces, Vec2, Vec3 } from './types';

let toneMappingPatched = false;

/**
 * Patches Three.js CustomToneMapping once to match the approved neutral + desaturated look.
 */
export function ensureCustomToneMapping(saturation: number): void {
  if (toneMappingPatched) return;
  const target = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (THREE.ShaderChunk.tonemapping_pars_fragment.includes(target)) {
    THREE.ShaderChunk.tonemapping_pars_fragment =
      THREE.ShaderChunk.tonemapping_pars_fragment.replace(
        target,
        `vec3 CustomToneMapping( vec3 color ) { color = NeutralToneMapping( color ); return mix( vec3( dot( color, vec3( .2126, .7152, .0722 ) ) ), color, ${saturation.toFixed(3)} ); }`,
      );
  }
  toneMappingPatched = true;
}

/**
 * Wraps a shared material with baked probe irradiance scaling and optional avatar rim lighting.
 */
export function createProbedMaterial(mat: THREE.Material, amb: Vec3 | undefined, rim = 0): THREE.Material {
  const cloned = mat.clone();
  const ambient = amb?.map((v) => v.toFixed(3)).join(', ') ?? '1.0';
  const probeUniform = { value: new THREE.Vector3(1, 1, 1) };
  cloned.userData.probe = probeUniform;
  cloned.onBeforeCompile = (shader) => {
    shader.uniforms.uProbe = probeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uProbe;\n#ifdef USE_INSTANCING\nattribute vec3 aProbe;\n#endif\nvarying vec3 vProbe;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvProbe = uProbe;\n#ifdef USE_INSTANCING\nvProbe *= aProbe;\n#endif',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vProbe;')
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>\nirradiance *= vProbe * vec3(${ambient}); radiance *= vProbe${rim ? ' * (gl_FrontFacing ? 1. : 1. - .75 * vCloth)' : ''};`,
      );
    if (rim) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float cloth;\nvarying float vCloth;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth = cloth;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vCloth;')
        .replace(
          '#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\n{ vec3 v = normalize(vViewPosition); normal = normalize(normal - 2. * min(0., dot(normal, v)) * v); }',
        )
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight += (gl_FrontFacing ? 1. : 1. - vCloth) * vProbe * (diffuseColor.rgb * .7 + .06) * vec3(1., .86, .66) * ${rim.toFixed(2)} * pow(1. - saturate(dot(normalize(vViewPosition), normal)), 2.5);\n#include <opaque_fragment>`,
        );
    }
  };
  cloned.customProgramCacheKey = () => `probed${rim}:${ambient}`;
  return cloned;
}

function createLitShellMaterial(
  mat: THREE.Material,
  lightMap: THREE.Texture,
  envMap: THREE.Texture,
  light: HallLighting,
  sheen: number,
): THREE.Material {
  const cloned = mat.clone();
  const ambient = light.amb.map((v) => v.toFixed(3)).join(', ');
  if (cloned instanceof THREE.MeshStandardMaterial) {
    cloned.lightMap = lightMap;
    cloned.lightMapIntensity = light.lmScale * Math.PI;
    cloned.envMap = envMap;
  }
  cloned.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>\nirradiance = lightMapIrradiance * vec3(${ambient}); radiance *= ${sheen.toFixed(2)} * clamp(dot(lightMapIrradiance, vec3(.33)) / 3.0, 0.0, 1.0);`,
    );
  };
  cloned.customProgramCacheKey = () => `lit${sheen}:${ambient}`;
  return cloned;
}

class PlacedInstancedSet {
  readonly name: string;
  readonly casts: boolean;
  readonly count: number;
  readonly farAt: number;
  readonly matrices: THREE.Matrix4[];
  readonly transforms: THREE.Matrix4[][];
  readonly tinyAt: number;
  readonly shadowLevels: THREE.InstancedMesh[] = [];
  readonly spheres: THREE.Sphere[];
  readonly probes: Float32Array;
  readonly levels: THREE.InstancedMesh[];
  readonly ref?: THREE.Matrix4;
  hidden?: Set<number>;

  constructor(
    name: string,
    list: THREE.Mesh[],
    mat: THREE.Material,
    casts: boolean,
    farAt: number,
    tinyAt: number,
    avg: readonly [number, number, number],
    refMesh: THREE.Mesh | undefined,
    farMesh: THREE.Mesh | undefined,
    tinyMesh: THREE.Mesh | undefined,
    root: THREE.Group,
    disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] },
  ) {
    const n = list.length;
    const baseGeom = list[0].geometry;
    baseGeom.computeBoundingSphere();

    this.name = name;
    this.casts = casts;
    this.count = n;
    this.farAt = farMesh && refMesh ? farAt : Infinity;
    this.tinyAt = tinyMesh && farMesh && refMesh ? tinyAt : Infinity;
    this.matrices = list.map((o) => o.matrixWorld.clone());
    this.ref = refMesh?.matrixWorld.clone();
    this.spheres = this.matrices.map((m) => (baseGeom.boundingSphere ?? new THREE.Sphere()).clone().applyMatrix4(m));

    const levels = refMesh && farMesh ? [farMesh, ...(tinyMesh ? [tinyMesh] : [])] : [];
    this.transforms = [this.matrices, ...levels.map((level) => {
      const offset = refMesh!.matrixWorld.clone().invert().multiply(level.matrixWorld);
      return this.matrices.map((matrix) => matrix.clone().multiply(offset));
    })];

    this.probes = new Float32Array(n * 3);
    list.forEach((o, i) => {
      const raw = (o.userData.p ?? o.parent?.userData.p ?? avg) as readonly [number, number, number];
      for (let c = 0; c < 3; c++) {
        this.probes[i * 3 + c] = raw[c] / avg[c];
      }
    });

    const levelGeoms = [baseGeom, ...levels.map((level) => level.geometry)];
    const receivesShadow = mat instanceof THREE.MeshStandardMaterial;

    this.levels = levelGeoms.map((geo, levelIdx) => {
      const clonedGeo = geo.clone();
      disposables.geometries.push(clonedGeo);
      clonedGeo.setAttribute(
        'aProbe',
        new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
      );
      const mesh = new THREE.InstancedMesh(clonedGeo, mat, n);
      mesh.name = `${name}${['', '_Far', '_Tiny'][levelIdx]}`;
      mesh.castShadow = false;
      mesh.receiveShadow = receivesShadow;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      if (casts && mat.side === THREE.DoubleSide) {
        const depthMat = new THREE.MeshDepthMaterial({
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 6,
          polygonOffsetUnits: 12,
        });
        mesh.customDepthMaterial = depthMat;
        disposables.materials.push(depthMat);
      }
      if (casts && levelIdx < 2) {
        const shadow = new THREE.InstancedMesh(clonedGeo, mat, n);
        shadow.name = `${mesh.name}_Shadow`;
        shadow.layers.set(1);
        shadow.frustumCulled = false;
        shadow.castShadow = true;
        shadow.customDepthMaterial = mesh.customDepthMaterial;
        this.transforms[levelIdx].forEach((matrix, i) => shadow.setMatrixAt(i, matrix));
        root.add(shadow);
        this.shadowLevels.push(shadow);
      }
      root.add(mesh);
      return mesh;
    });
  }

  /** Moves one instance, every detail level with it. Its shadow stays where it was. */
  place(i: number, matrix: THREE.Matrix4): void {
    const offset = this.matrices[i].clone().invert();
    this.transforms.slice(1).forEach((level) => level[i].premultiply(matrix.clone().multiply(offset)));
    this.matrices[i].copy(matrix);
  }

  cull(frustum: THREE.Frustum, eye: THREE.Vector3, detail: number): void {
    const counts = [0, 0, 0];
    const phone = detail < 0.5;
    const shadowLevel = phone && this.shadowLevels.length > 1 ? 1 : 0;
    this.shadowLevels.forEach((mesh, i) => { mesh.visible = i === shadowLevel; });
    const dropDistance = /^Prop_(Mug|Book(?!Row)|Laptop|Notebook|Herb|Carafe|Cup|Cake|Koi)/.test(this.name)
      ? (phone ? 9.3 : 15) : Infinity;

    for (let i = 0; i < this.count; i++) {
      if (this.hidden?.has(i)) continue;
      const bounds = this.spheres[i];
      const distance = eye.distanceTo(bounds.center);
      if (!frustum.intersectsSphere(bounds) || distance > dropDistance) continue;

      const edge = distance - bounds.radius * 0.5;
      const levelIdx = edge > this.tinyAt * detail ? 2 : edge > this.farAt * detail ? 1 : 0;
      const mesh = this.levels[levelIdx];
      const slot = counts[levelIdx]++;
      mesh.setMatrixAt(slot, this.transforms[levelIdx][i]);

      const attr = mesh.geometry.attributes.aProbe as THREE.InstancedBufferAttribute;
      const arr = attr.array as Float32Array;
      arr[slot * 3] = this.probes[i * 3];
      arr[slot * 3 + 1] = this.probes[i * 3 + 1];
      arr[slot * 3 + 2] = this.probes[i * 3 + 2];
    }

    this.levels.forEach((mesh, levelIdx) => {
      mesh.count = counts[levelIdx];
      mesh.visible = counts[levelIdx] > 0;
      mesh.instanceMatrix.needsUpdate = true;
      const attr = mesh.geometry.attributes.aProbe as THREE.InstancedBufferAttribute;
      attr.needsUpdate = true;
    });
  }
}

export interface LoadedHallWorld {
  root: THREE.Group;
  sun: THREE.DirectionalLight;
  env: THREE.Texture;
  places: HallPlaces;
  palette: THREE.Material;
  crowd?: HallCrowd;
  probeAt(x: number, z: number, h?: number, out?: THREE.Vector3): THREE.Vector3;
  cull(camera: THREE.Camera, detail?: number): void;
  setLiveShadow(mesh: THREE.Mesh | null): void;
  refreshShadows(): void;
  hidePlants(list: readonly Vec2[]): void;
  /** One chair at a seat: `pull` metres back from it; `free` 1 is where it stood. */
  moveChair?(seat: Vec3, pull: number, free?: number): void;
  dispose(): void;
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.map?.dispose();
            m.normalMap?.dispose();
            m.roughnessMap?.dispose();
            m.metalnessMap?.dispose();
            m.emissiveMap?.dispose();
          }
          m.dispose();
        }
      }
    }
  });
}

function nameOfObject(obj: THREE.Object3D): string {
  const parentName = obj.parent?.name ?? '';
  const raw = /^(Hall|Prop|Table|Plant|Place)_/.test(parentName) ? parentName : obj.name;
  return raw.replace(/\d{3}$/, '');
}

/**
 * Loads the lightmapped hall shell, instanced furniture, sun light, environment, and light probes.
 */
export async function loadHallWorld(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<LoadedHallWorld> {
  const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const hdrLoader = new HDRLoader();

  const response = await fetch(baseUrl + HALL_ASSET_PATHS.probes, { signal });
  if (!response.ok) throw new Error(`Failed to fetch hall probes (${response.status})`);
  const places = parseHallPlaces(await response.json());
  const light = places.light;
  const castPattern = new RegExp(`^(?:${places.casts})`);
  const [gltf, lightMap, hdr, crowdFile, crowdPalette] = await Promise.all([
    gltfLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.hall),
    texLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.lightmap),
    hdrLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.env),
    places.crowd ? gltfLoader.loadAsync(baseUrl + 'crowd.glb') : undefined,
    places.crowd ? fetch(baseUrl + HALL_ASSET_PATHS.palette, { signal }).then(async (res) => {
      if (!res.ok) throw new Error(`Failed to fetch crowd palette (${res.status})`);
      return (await res.json()) as Record<string, number>;
    }) : undefined,
  ]);

  if (signal?.aborted) {
    lightMap.dispose();
    hdr.dispose();
    disposeObjectSubtree(gltf.scene);
    if (crowdFile) disposeObjectSubtree(crowdFile.scene);
    throw new DOMException('Aborted', 'AbortError');
  }

  ensureCustomToneMapping(light.sat);
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = light.exposure;

  lightMap.flipY = false;
  lightMap.colorSpace = THREE.SRGBColorSpace;
  lightMap.channel = 1;
  lightMap.generateMipmaps = false;
  lightMap.minFilter = THREE.LinearFilter;

  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromEquirectangular(hdr);
  const env = envTarget.texture;
  pmrem.dispose();

  const hdrImage = hdr.image as { data: Float32Array | Uint16Array; width: number; height: number };
  const isHalf = hdr.type === THREE.HalfFloatType;
  const avg: [number, number, number] = [0, 0, 0];
  let weightSum = 0;
  for (let y = 0; y < hdrImage.height; y++) {
    const w = Math.sin(((y + 0.5) / hdrImage.height) * Math.PI);
    for (let x = 0; x < hdrImage.width; x++) {
      const idx = (y * hdrImage.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const val = hdrImage.data[idx + c];
        avg[c] += w * (isHalf ? THREE.DataUtils.fromHalfFloat(val) : val);
      }
      weightSum += w;
    }
  }
  for (let c = 0; c < 3; c++) {
    avg[c] /= weightSum || 1;
  }
  hdr.dispose();

  const disposables = {
    geometries: [] as THREE.BufferGeometry[],
    materials: [] as THREE.Material[],
  };
  const mats: Record<string, THREE.Material> = {};
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const matFor = (orig: THREE.Material, isShell: boolean): THREE.Material => {
    const key = `${orig.name}${isShell}`;
    if (mats[key]) return mats[key];

    let created: THREE.Material;
    if (orig instanceof THREE.MeshStandardMaterial) {
      if (orig.map) orig.map.anisotropy = aniso;
      if (orig.name === 'Nexus_Garden') {
        created = new THREE.MeshBasicMaterial({
          map: orig.emissiveMap,
          color: new THREE.Color(1, 0.88, 0.74).multiplyScalar(light.garden),
        });
      } else if (orig.name === 'Nexus_Glow') {
        created = new THREE.MeshBasicMaterial({
          color: new THREE.Color(...light.glow),
        });
      } else if (isShell) {
        created = createLitShellMaterial(orig, lightMap, env, light, orig.name === 'Nexus_Carpet' ? 0 : light.sheen);
      } else {
        const probedMat = createProbedMaterial(orig, light.amb);
        if (probedMat instanceof THREE.MeshStandardMaterial) {
          probedMat.envMap = env;
        }
        created = probedMat;
      }
    } else if (orig.name === 'Nexus_Glow') {
      created = new THREE.MeshBasicMaterial({
        color: new THREE.Color(...light.glow),
      });
    } else {
      created = createProbedMaterial(orig, light.amb);
    }

    mats[key] = created;
    disposables.materials.push(created);
    return created;
  };

  const groups = new Map<string, THREE.Mesh[]>();
  const refs = new Map<string, THREE.Mesh>();
  const root = new THREE.Group();
  root.name = 'HallRoot';
  const sets: PlacedInstancedSet[] = [];

  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!mat) return;
    const name = nameOfObject(obj);
    if (/_(Far|Tiny|Ref)$/.test(name)) {
      refs.set(name + mat.name, obj);
    } else {
      const k = obj.geometry.uuid;
      const bucket = groups.get(k);
      if (bucket) bucket.push(obj);
      else groups.set(k, [obj]);
    }
  });

  for (const list of groups.values()) {
    const first = list[0];
    const origMat = Array.isArray(first.material) ? first.material[0] : first.material;
    if (!origMat) continue;
    const name = nameOfObject(first);
    const glow = origMat.name === 'Nexus_Glow';
    const casts = castPattern.test(name) && !glow;

    if (name === 'Hall_SunBlock') {
      const sunBlockMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        shadowSide: THREE.DoubleSide,
      });
      disposables.materials.push(sunBlockMat);
      const mesh = new THREE.Mesh(first.geometry, sunBlockMat);
      mesh.applyMatrix4(first.matrixWorld);
      mesh.name = name;
      mesh.castShadow = casts;
      mesh.receiveShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      root.add(mesh);
    } else if (name === 'Hall_Shell' || name === 'Hall_Garden') {
      const mesh = new THREE.Mesh(first.geometry, matFor(origMat, name === 'Hall_Shell'));
      mesh.applyMatrix4(first.matrixWorld);
      mesh.name = name;
      mesh.castShadow = casts;
      mesh.receiveShadow = name === 'Hall_Shell';
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      root.add(mesh);
    } else {
      sets.push(
        new PlacedInstancedSet(
          name,
          list,
          matFor(origMat, false),
          casts,
          places.farAt[name] ?? 8,
          places.tinyAt?.[name] ?? 16,
          avg,
          refs.get(`${name}_Ref${origMat.name}`),
          refs.get(`${name}_Far${origMat.name}`),
          refs.get(`${name}_Tiny${origMat.name}`),
          root,
          disposables,
        ),
      );
    }
  }

  scene.add(root);

  const sunDir = new THREE.Vector3(...light.dir).normalize();
  const [left, right, top, bottom] = light.shadow;
  const makeSun = (power: number, size: number) => {
    const source = new THREE.DirectionalLight(new THREE.Color(...light.sunColor), power);
    source.target.position.set(...light.target);
    source.position.copy(source.target.position).addScaledVector(sunDir, -24);
    source.castShadow = true;
    source.shadow.mapSize.set(size, size);
    Object.assign(source.shadow.camera, { left, right, top, bottom, near: 1, far: 52 });
    source.shadow.camera.updateProjectionMatrix();
    source.shadow.bias = -0.0007;
    source.shadow.normalBias = 0.03;
    source.shadow.radius = 1.6;
    scene.add(source, source.target);
    return source;
  };
  const sun = makeSun(light.sun, 2048);
  sun.shadow.camera.layers.set(1);
  root.traverse((object) => { if (!object.name.endsWith('_Shadow')) object.layers.enable(1); });
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;

  let liveSun: THREE.DirectionalLight | undefined;
  let liveMesh: THREE.Mesh | undefined;
  const liveTarget = new THREE.Vector3();
  const setLiveShadow = (mesh: THREE.Mesh | null): void => {
    if (mesh === liveMesh) return;
    if (!mesh) {
      liveMesh?.layers.disable(2);
      liveMesh = undefined;
      if (liveSun) liveSun.visible = false;
      sun.intensity = light.sun;
      return;
    }
    // Layer zero stays visible to the scene camera. The two shadow cameras
    // use separate layers so the live shadow never redraws seated people.
    if (!liveSun) {
      liveSun = makeSun(light.sun * 0.3, 1024);
      liveSun.shadow.camera.layers.set(2);
      Object.assign(liveSun.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2 });
      liveSun.shadow.camera.updateProjectionMatrix();
    }
    liveSun.visible = true;
    sun.intensity = light.sun * 0.7;
    liveMesh?.layers.disable(2);
    liveMesh = mesh;
    mesh.layers.disable(1);
    mesh.layers.enable(2);
    mesh.castShadow = true;
  };

  const refreshShadows = () => { sun.shadow.needsUpdate = true; };

  const frustum = new THREE.Frustum();
  const pvMatrix = new THREE.Matrix4();
  const lastSeenMatrix = new THREE.Matrix4();

  const cull = (camera: THREE.Camera, detail = 1): void => {
    if (liveSun && liveMesh) {
      liveMesh.getWorldPosition(liveTarget);
      liveSun.target.position.copy(liveTarget);
      liveSun.position.copy(liveTarget).addScaledVector(sunDir, -24);
    }
    camera.updateMatrixWorld();
    pvMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (pvMatrix.equals(lastSeenMatrix)) return;
    lastSeenMatrix.copy(pvMatrix);
    frustum.setFromProjectionMatrix(pvMatrix);
    for (const s of sets) {
      s.cull(frustum, camera.position, detail);
    }
  };

  const hidePlants = (list: readonly Vec2[]): void => {
    for (const s of sets) {
      if (/^(?:Prop_Plant|Plant_)/.test(s.name)) {
        const hiddenIndices: number[] = [];
        s.spheres.forEach((sphere, idx) => {
          if (list.some(([x, y]) => Math.hypot(sphere.center.x - x, sphere.center.z + y) < 0.5)) {
            hiddenIndices.push(idx);
          }
        });
        s.hidden = new Set(hiddenIndices);
      }
    }
    lastSeenMatrix.identity();
  };

  const chairs = new Map<string, { set: PlacedInstancedSet; i: number; rest: THREE.Matrix4 }>();
  const moveChair = ([x, y, rz]: Vec3, pull: number, free = 0): void => {
    const key = `${x},${y}`;
    let chair = chairs.get(key);
    if (!chair) {
      let best = 1;
      const at = new THREE.Vector3();
      for (const set of sets) {
        if (set.name !== 'Table_Chair' || !set.ref) continue;
        const unref = set.ref.clone().invert();
        set.matrices.forEach((matrix, i) => {
          const rest = matrix.clone().multiply(unref);
          at.setFromMatrixPosition(rest);
          const distance = Math.hypot(at.x - x, at.z + y);
          if (distance < best) {
            best = distance;
            chair = { set, i, rest };
          }
        });
      }
      if (!chair) return;
      chairs.set(key, chair);
    }
    const angle = THREE.MathUtils.degToRad(rz);
    const position = new THREE.Vector3(x - Math.sin(angle) * pull, 0, -(y + Math.cos(angle) * pull));
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    const restPosition = new THREE.Vector3();
    const restTurn = new THREE.Quaternion();
    chair.rest.decompose(restPosition, restTurn, new THREE.Vector3());
    const placed = new THREE.Matrix4().compose(
      position.lerp(restPosition, free), turn.slerp(restTurn, free), new THREE.Vector3(1, 1, 1),
    );
    chair.set.place(chair.i, placed.multiply(chair.set.ref!));
    lastSeenMatrix.identity();
  };

  const [nx, ny, , gx, gy, gs] = places.grid;
  const probeValues = places.v;
  const tmpProbe = new THREE.Vector3();

  const probeAt = (x: number, z: number, h = 1, out = tmpProbe): THREE.Vector3 => {
    const fx = THREE.MathUtils.clamp((x - gx) / gs, 0, nx - 1.001);
    const fy = THREE.MathUtils.clamp((-z - gy) / gs, 0, ny - 1.001);
    const k = h > 0.9 ? 1 : 0;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const a = fx - ix;
    const b = fy - iy;
    const sample = (i: number, j: number, c: number): number =>
      probeValues[((k * ny + j) * nx + i) * 3 + c] ?? avg[c];
    const interp = (c: number): number =>
      ((sample(ix, iy, c) * (1 - a) + sample(ix + 1, iy, c) * a) * (1 - b) +
        (sample(ix, iy + 1, c) * (1 - a) + sample(ix + 1, iy + 1, c) * a) * b) /
      avg[c];
    return out.set(interp(0), interp(1), interp(2));
  };

  const palette =
    Object.values(mats).find(
      (m) => m instanceof THREE.MeshStandardMaterial && m.map && m.name === 'Nexus_Palette',
    ) ??
    Object.values(mats)[0] ??
    new THREE.MeshStandardMaterial();

  const crowd = crowdFile && crowdPalette
    ? createHallCrowd(
      crowdFile, createProbedMaterial(palette, light.amb), crowdPalette, probeAt,
      Object.values(places.seats).reduce((total, seats) => total + seats.length, 0),
    ) : undefined;
  if (crowd) scene.add(crowd.root);

  const dispose = (): void => {
    root.removeFromParent();
    crowd?.dispose();
    for (const set of sets) for (const mesh of [...set.levels, ...set.shadowLevels]) mesh.dispose();
    for (const source of [sun, liveSun]) {
      source?.removeFromParent();
      source?.target.removeFromParent();
      source?.dispose();
    }
    for (const g of disposables.geometries) g.dispose();
    for (const m of disposables.materials) m.dispose();
    disposeObjectSubtree(gltf.scene);
    lightMap.dispose();
    envTarget.dispose();
  };

  return {
    root,
    sun,
    env,
    places,
    palette,
    crowd,
    probeAt,
    cull,
    hidePlants,
    moveChair,
    setLiveShadow,
    refreshShadows,
    dispose,
  };
}
