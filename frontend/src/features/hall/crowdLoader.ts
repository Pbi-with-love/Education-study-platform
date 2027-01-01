import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { HallAvatarAppearance, Vec3 } from './types';

const hairKinds: Record<string, string> = {
  Bob: 'Long', Long: 'Long', Braids: 'Long', Wolf: 'Long',
  Bun: 'Up', HalfBun: 'Up', Ponytail: 'Up', Afro: 'Up',
};
const baseSwatches = ['skin1', 'hair_black', 'rust', 'charcoal'];

type CrowdEntry = {
  pose: Vec3;
  appearance: HallAvatarAppearance;
  tiny?: boolean;
};

export function createHallCrowd(
  gltf: GLTF,
  material: THREE.Material,
  palette: Record<string, number>,
  probeAt: (x: number, z: number, height: number) => THREE.Vector3,
  capacity: number,
) {
  gltf.scene.updateMatrixWorld(true);
  material.side = THREE.DoubleSide;
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute float zone;\nattribute vec4 aSwatch;',
    ).replace('#include <uv_vertex>', `#include <uv_vertex>
      if (zone > 0.5) {
        float swatch = zone < 1.5 ? aSwatch.x : zone < 2.5 ? aSwatch.y : zone < 3.5 ? aSwatch.z : aSwatch.w;
        vec2 at = vec2(mod(swatch, 32.) * 16. + 8., 392. + floor(swatch / 32.) * 16.) / 512.;
        #ifdef USE_MAP
          vMapUv = at;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = at;
        #endif
        #ifdef USE_METALNESSMAP
          vMetalnessMapUv = at;
        #endif
      }`);
  };
  material.customProgramCacheKey = () => 'hallCrowd';

  const root = new THREE.Group();
  root.name = 'Crowd';
  const kinds = new Map<string, { mesh: THREE.InstancedMesh; shadow: THREE.InstancedMesh; transform: THREE.Matrix4 }>();
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const name = (object.name.startsWith('Crowd_') ? object.name : object.parent?.name ?? '').slice(6);
    if (!name) return;
    const geometry = object.geometry;
    const uv = geometry.attributes.uv;
    const zones = Float32Array.from({ length: uv.count }, (_, i) => {
      const index = Math.floor((uv.getY(i) * 512 - 384) / 16) * 32 + Math.floor(uv.getX(i) * 32);
      return baseSwatches.findIndex((key) => palette[key] === index) + 1;
    });
    geometry.setAttribute('zone', new THREE.BufferAttribute(zones, 1));
    geometry.setAttribute('aProbe', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
    geometry.setAttribute('aSwatch', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = `Crowd_${name}`;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    const shadow = new THREE.InstancedMesh(geometry, material, capacity);
    shadow.name = `${mesh.name}_Shadow`;
    shadow.layers.set(1);
    shadow.frustumCulled = false;
    shadow.castShadow = true;
    shadow.count = 0;
    root.add(mesh, shadow);
    kinds.set(name, { mesh, shadow, transform: object.matrixWorld.clone() });
  });
  const matrix = new THREE.Matrix4();

  function update(entries: readonly CrowdEntry[], layer: 'mesh' | 'shadow') {
    for (const kind of kinds.values()) kind[layer].count = 0;
    for (const { pose: [x, y, yaw], appearance, tiny } of entries) {
      const name = tiny ? 'Tiny' : hairKinds[appearance.hair] ?? 'Short';
      const kind = kinds.get(name);
      if (!kind) continue;
      const mesh = kind[layer];
      const i = mesh.count++;
      matrix.makeRotationY(THREE.MathUtils.degToRad(yaw)).setPosition(x, 0, -y).multiply(kind.transform);
      mesh.setMatrixAt(i, matrix);
      if (layer === 'mesh') {
        const probe = probeAt(x, -y, 1.3);
        mesh.geometry.attributes.aProbe.setXYZ(i, probe.x * 1.35, probe.y * 1.35, probe.z * 1.35);
        const swatches = [
          `skin${appearance.skin}`, appearance.hairColor ?? 'hair_black', appearance.topColor, appearance.bottomColor,
        ].map((key) => palette[key] ?? palette.rust);
        mesh.geometry.attributes.aSwatch.setXYZW(i, swatches[0], swatches[1], swatches[2], swatches[3]);
      }
    }
    for (const kind of kinds.values()) {
      const mesh = kind[layer];
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (layer === 'mesh') {
        mesh.geometry.attributes.aProbe.needsUpdate = true;
        mesh.geometry.attributes.aSwatch.needsUpdate = true;
      }
    }
  }

  return {
    root,
    show: (entries: readonly CrowdEntry[]) => update(entries, 'mesh'),
    setCasters: (entries: readonly CrowdEntry[]) => update(entries, 'shadow'),
    dispose() {
      root.removeFromParent();
      for (const { mesh, shadow } of kinds.values()) {
        mesh.dispose();
        shadow.dispose();
      }
      material.dispose();
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      gltf.scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        geometries.add(object.geometry);
        for (const mat of Array.isArray(object.material) ? object.material : [object.material]) materials.add(mat);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const mat of materials) mat.dispose();
    },
  };
}

export type HallCrowd = ReturnType<typeof createHallCrowd>;
