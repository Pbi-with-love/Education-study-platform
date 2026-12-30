import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

import { HALL_ASSET_PATHS, HALL_LIGHT } from './sampleLayout';
import type { HallPlaces, Vec2 } from './types';

const FAR_AT: Record<string, number> = {
  Table_Chair: 6,
  Table_6: 8,
  Table_Lamp: 6,
  Hall_Balustrade: 6.5,
  Hall_Window: 8,
  Hall_Shelf: 8,
  Prop_Plant_A: 6,
  Prop_Plant_B: 6,
  Prop_Vine: 8,
  Prop_Globe: 7,
  Prop_BookRow_A: 7.5,
  Prop_BookRow_B: 7.5,
  Prop_BookRow_C: 7.5,
};

const CASTS_PATTERN = /^(Hall_SunBlock|Hall_Window|Table_(?!Nameplate)|Prop_Plant|Hall_Sign)/;
const AMB_VEC3 = HALL_LIGHT.amb.map((v) => v.toFixed(3)).join(', ');

let toneMappingPatched = false;

/**
 * Patches Three.js CustomToneMapping once to match the approved neutral + desaturated look.
 */
export function ensureCustomToneMapping(): void {
  if (toneMappingPatched) return;
  const target = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (THREE.ShaderChunk.tonemapping_pars_fragment.includes(target)) {
    THREE.ShaderChunk.tonemapping_pars_fragment =
      THREE.ShaderChunk.tonemapping_pars_fragment.replace(
        target,
        `vec3 CustomToneMapping( vec3 color ) { color = NeutralToneMapping( color ); return mix( vec3( dot( color, vec3( .2126, .7152, .0722 ) ) ), color, ${HALL_LIGHT.sat.toFixed(2)} ); }`,
      );
  }
  toneMappingPatched = true;
}

/**
 * Wraps a shared material with baked probe irradiance scaling and optional avatar rim lighting.
 */
export function createProbedMaterial(mat: THREE.Material, rim = 0): THREE.Material {
  const cloned = mat.clone();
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
        `#include <lights_fragment_maps>\nirradiance *= vProbe * vec3(${AMB_VEC3}); radiance *= vProbe${rim ? ' * (gl_FrontFacing ? 1. : 1. - .75 * vCloth)' : ''};`,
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
  cloned.customProgramCacheKey = () => `probed${rim}`;
  return cloned;
}

function createLitShellMaterial(
  mat: THREE.Material,
  lightMap: THREE.Texture,
  envMap: THREE.Texture,
  sheen: number,
): THREE.Material {
  const cloned = mat.clone();
  if (cloned instanceof THREE.MeshStandardMaterial) {
    cloned.lightMap = lightMap;
    cloned.lightMapIntensity = HALL_LIGHT.lmScale * Math.PI;
    cloned.envMap = envMap;
  }
  cloned.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>\nirradiance = lightMapIrradiance * vec3(${AMB_VEC3}); radiance *= ${sheen.toFixed(2)} * clamp(dot(lightMapIrradiance, vec3(.33)) / 3.0, 0.0, 1.0);`,
    );
  };
  cloned.customProgramCacheKey = () => `lit${sheen}`;
  return cloned;
}

class PlacedInstancedSet {
  readonly name: string;
  readonly casts: boolean;
  readonly count: number;
  readonly farAt: number;
  readonly matrices: THREE.Matrix4[];
  readonly farMatrices?: THREE.Matrix4[];
  readonly spheres: THREE.Sphere[];
  readonly probes: Float32Array;
  readonly levels: THREE.InstancedMesh[];
  hidden?: Set<number>;

  constructor(
    name: string,
    list: THREE.Mesh[],
    mat: THREE.Material,
    casts: boolean,
    avg: readonly [number, number, number],
    refMesh: THREE.Mesh | undefined,
    farMesh: THREE.Mesh | undefined,
    root: THREE.Group,
    disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] },
  ) {
    const n = list.length;
    const baseGeom = list[0].geometry;
    baseGeom.computeBoundingSphere();

    this.name = name;
    this.casts = casts;
    this.count = n;
    this.farAt = farMesh ? (FAR_AT[name] ?? 8) : Infinity;
    this.matrices = list.map((o) => o.matrixWorld.clone());
    this.spheres = this.matrices.map((m) => (baseGeom.boundingSphere ?? new THREE.Sphere()).clone().applyMatrix4(m));

    if (farMesh && refMesh) {
      const offset = refMesh.matrixWorld.clone().invert().multiply(farMesh.matrixWorld);
      this.farMatrices = this.matrices.map((m) => m.clone().multiply(offset));
    }

    this.probes = new Float32Array(n * 3);
    list.forEach((o, i) => {
      const raw = (o.userData.p ?? o.parent?.userData.p ?? avg) as readonly [number, number, number];
      for (let c = 0; c < 3; c++) {
        this.probes[i * 3 + c] = raw[c] / avg[c];
      }
    });

    const levelGeoms = [baseGeom, farMesh?.geometry].filter(
      (geo): geo is THREE.BufferGeometry => Boolean(geo),
    );
    const receivesShadow = mat instanceof THREE.MeshStandardMaterial;

    this.levels = levelGeoms.map((geo, levelIdx) => {
      const clonedGeo = geo.clone();
      disposables.geometries.push(clonedGeo);
      clonedGeo.setAttribute(
        'aProbe',
        new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
      );
      const mesh = new THREE.InstancedMesh(clonedGeo, mat, n);
      mesh.name = `${name}${levelIdx ? '_Far' : ''}`;
      mesh.castShadow = casts;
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
      root.add(mesh);
      return mesh;
    });
  }

  cull(frustum: THREE.Frustum, eye: THREE.Vector3, detail: number): void {
    const counts = [0, 0];
    const testSphere = new THREE.Sphere();

    for (let i = 0; i < this.count; i++) {
      if (this.hidden?.has(i)) continue;
      testSphere.copy(this.spheres[i]);
      if (this.casts) testSphere.radius += 2.2;
      if (!frustum.intersectsSphere(testSphere)) continue;

      const useFar =
        this.farMatrices &&
        this.levels.length > 1 &&
        eye.distanceTo(this.spheres[i].center) - this.spheres[i].radius * 0.5 > this.farAt * detail;
      const levelIdx = useFar ? 1 : 0;
      const mesh = this.levels[levelIdx];
      const slot = counts[levelIdx]++;
      mesh.setMatrixAt(slot, useFar && this.farMatrices ? this.farMatrices[i] : this.matrices[i]);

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
  probeAt(x: number, z: number, h?: number, out?: THREE.Vector3): THREE.Vector3;
  cull(camera: THREE.Camera, detail?: number): void;
  hidePlants(list: readonly Vec2[]): void;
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
  const raw = /^(Hall|Prop|Table)_/.test(parentName) ? parentName : obj.name;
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

  const [gltf, lightMap, hdr, places] = await Promise.all([
    gltfLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.hall),
    texLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.lightmap),
    hdrLoader.loadAsync(baseUrl + HALL_ASSET_PATHS.env),
    fetch(baseUrl + HALL_ASSET_PATHS.probes, { signal }).then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch hall probes (${res.status})`);
      }
      return (await res.json()) as HallPlaces;
    }),
  ]);

  if (signal?.aborted) {
    lightMap.dispose();
    hdr.dispose();
    disposeObjectSubtree(gltf.scene);
    throw new DOMException('Aborted', 'AbortError');
  }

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
          color: new THREE.Color(1, 0.88, 0.74).multiplyScalar(HALL_LIGHT.garden),
        });
      } else if (orig.name === 'Nexus_Glow') {
        created = new THREE.MeshBasicMaterial({
          color: new THREE.Color(...HALL_LIGHT.glow),
        });
      } else if (isShell) {
        created = createLitShellMaterial(orig, lightMap, env, orig.name === 'Nexus_Carpet' ? 0 : 0.55);
      } else {
        const probedMat = createProbedMaterial(orig);
        if (probedMat instanceof THREE.MeshStandardMaterial) {
          probedMat.envMap = env;
        }
        created = probedMat;
      }
    } else if (orig.name === 'Nexus_Glow') {
      created = new THREE.MeshBasicMaterial({
        color: new THREE.Color(...HALL_LIGHT.glow),
      });
    } else {
      created = createProbedMaterial(orig);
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
    if (/_(Far|Ref)$/.test(name)) {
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
    const casts = CASTS_PATTERN.test(name) && !glow;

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
          avg,
          refs.get(`${name}_Ref${origMat.name}`),
          refs.get(`${name}_Far${origMat.name}`),
          root,
          disposables,
        ),
      );
    }
  }

  scene.add(root);

  const sun = new THREE.DirectionalLight(
    new THREE.Color(...HALL_LIGHT.sunColor),
    HALL_LIGHT.sun,
  );
  const sunDir = new THREE.Vector3(...HALL_LIGHT.dir).normalize();
  sun.target.position.set(-1, 0, 0);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, -20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -12;
  sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 7;
  sun.shadow.camera.bottom = -7;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0007;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 1.6;
  scene.add(sun, sun.target);

  const frustum = new THREE.Frustum();
  const pvMatrix = new THREE.Matrix4();
  const lastSeenMatrix = new THREE.Matrix4();

  const cull = (camera: THREE.Camera, detail = 1): void => {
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
      if (/^Prop_Plant/.test(s.name)) {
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

  const dispose = (): void => {
    root.removeFromParent();
    sun.removeFromParent();
    sun.target.removeFromParent();
    sun.shadow.map?.dispose();
    sun.dispose();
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
    probeAt,
    cull,
    hidePlants,
    dispose,
  };
}
