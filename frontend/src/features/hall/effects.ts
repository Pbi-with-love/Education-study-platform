import * as THREE from 'three';

import type { Vec3 } from './types';

export interface SunShaftWindow {
  x: number;
  z: number;
  r: number;
  sill: number;
  spring: number;
}

export interface HallLabelEntry {
  text: string;
  matrix: THREE.Matrix4;
  width: number;
  height?: number;
}

type RadialStop = readonly [number, number, number, number, number];

function createRadialGradientTexture(stops: readonly RadialStop[], size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size / 2;
    for (let py = 0; py < size; py++) {
      const dy = (py + 0.5 - half) / half;
      for (let px = 0; px < size; px++) {
        const dx = (px + 0.5 - half) / half;
        const t = Math.min(1, Math.hypot(dx, dy));

        let s0 = stops[0];
        let s1 = stops[stops.length - 1];
        for (let i = 0; i < stops.length - 1; i++) {
          if (t >= stops[i][0] && t <= stops[i + 1][0]) {
            s0 = stops[i];
            s1 = stops[i + 1];
            break;
          }
        }
        const span = s1[0] - s0[0];
        const u = span > 0 ? (t - s0[0]) / span : 0;
        const offset = (py * size + px) * 4;
        data[offset] = Math.round(s0[1] + (s1[1] - s0[1]) * u);
        data[offset + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * u);
        data[offset + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * u);
        data[offset + 3] = Math.round((s0[4] + (s1[4] - s0[4]) * u) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates additive warm lamp halos in a single Points draw call.
 */
export function createLampHalos(
  points: readonly Vec3[],
  size = 1.5,
  strength = 0.5,
): THREE.Points {
  const vectors = points.map(([x, y, z]) => new THREE.Vector3(x, z, -y));
  const geom = new THREE.BufferGeometry().setFromPoints(vectors);
  const map = createRadialGradientTexture([
    [0, 255, 214, 140, 0.9],
    [0.25, 255, 190, 100, 0.38],
    [0.6, 255, 170, 80, 0.08],
    [1, 255, 160, 70, 0],
  ]);
  const mat = new THREE.PointsMaterial({
    map,
    size,
    sizeAttenuation: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: strength,
  });
  const mesh = new THREE.Points(geom, mat);
  mesh.name = 'halos';
  return mesh;
}

/**
 * Creates warm window sun shafts in a single additive ShaderMaterial mesh.
 */
export function createSunShafts(
  windows: readonly SunShaftWindow[],
  dir: THREE.Vector3,
  strength = 0.13,
): THREE.Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const ix: number[] = [];
  const d = dir.clone().normalize();
  const ks = [-0.72, -0.36, 0, 0.36, 0.72];

  for (const w of windows) {
    for (const k of ks) {
      const z = w.z + k * w.r;
      const top = w.spring + Math.sqrt(w.r * w.r * (1 - k * k));
      const baseIndex = pos.length / 3;
      const maxLen = 7.5;
      for (const [y, v] of [
        [w.sill, 0],
        [top, 1],
      ] as const) {
        const l = Math.min(maxLen, y / -d.y);
        pos.push(w.x, y, z, w.x + d.x * l, y + d.y * l, z + d.z * l);
        uv.push(0, v, l / maxLen, v);
      }
      ix.push(
        baseIndex,
        baseIndex + 1,
        baseIndex + 3,
        baseIndex,
        baseIndex + 3,
        baseIndex + 2,
      );
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(ix);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    uniforms: { k: { value: strength } },
    vertexShader:
      'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: [
      'varying vec2 vUv;',
      'uniform float k;',
      'void main(){',
      '  float e = smoothstep(0., .18, vUv.y) * smoothstep(1., .82, vUv.y);',
      '  float a = k * e * pow(1. - vUv.x, 1.1) * 1.25 * smoothstep(.02, .30, vUv.x);',
      '  gl_FragColor = vec4(vec3(1., .78, .46) * a, a);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'shafts';
  mesh.renderOrder = 5;
  return mesh;
}

/**
 * Creates an instanced soft contact shadow plane for floor-bound avatars.
 */
export function createContactShadow(max = 4): THREE.InstancedMesh {
  const geom = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const map = createRadialGradientTexture([
    [0, 34, 16, 8, 0.62],
    [0.45, 34, 16, 8, 0.34],
    [1, 34, 16, 8, 0],
  ]);
  const mat = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
  });
  const inst = new THREE.InstancedMesh(geom, mat, max);
  inst.name = 'contacts';
  inst.count = 0;
  inst.frustumCulled = false;
  inst.renderOrder = 1;
  return inst;
}

export function formatHallPlateText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 18) return trimmed;
  return `${trimmed.slice(0, 17).trimEnd()}…`;
}

/**
 * Packs the hanging subject sign and table nameplates into one CanvasTexture atlas mesh.
 */
export async function createHallLabels(
  list: readonly HallLabelEntry[],
  options: { cols?: number; rows?: number; w?: number; h?: number; color?: string } = {},
): Promise<THREE.Mesh> {
  const cols = options.cols ?? 2;
  const rows = options.rows ?? Math.max(1, Math.ceil(list.length / cols));
  const w = options.w ?? 512;
  const h = options.h ?? 128;

  const canvas = document.createElement('canvas');
  canvas.width = cols * w;
  canvas.height = rows * h;

  if (typeof document !== 'undefined' && document.fonts?.load) {
    await document.fonts.load('700 84px "Bricolage Grotesque"').catch(() => undefined);
  }

  const ctx = canvas.getContext('2d');
  const pos: number[] = [];
  const uv: number[] = [];
  const ix: number[] = [];
  const v = new THREE.Vector3();

  if (ctx) {
    ctx.fillStyle = options.color ?? new THREE.Color(0xf6e7c4).getStyle();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 84px "Bricolage Grotesque"';
  }

  list.slice(0, cols * rows).forEach((entry, i) => {
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    const halfW = entry.width / 2;
    const halfH = entry.height === undefined ? halfW * h / w : entry.height / 2;
    const baseIndex = pos.length / 3;

    if (ctx) {
      ctx.fillText(formatHallPlateText(entry.text), (cx + 0.5) * w, (cy + 0.54) * h, w * 0.94);
    }

    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      v.set(a * halfW, b * halfH, 0).applyMatrix4(entry.matrix);
      pos.push(v.x, v.y, v.z);
      uv.push((cx + (a + 1) / 2) / cols, 1 - (cy + (1 - b) / 2) / rows);
    }
    ix.push(
      baseIndex,
      baseIndex + 1,
      baseIndex + 2,
      baseIndex,
      baseIndex + 2,
      baseIndex + 3,
    );
  });

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(ix);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    color: new THREE.Color(1, 0.95, 0.85).multiplyScalar(1.5),
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'labels';
  return mesh;
}

/**
 * Creates the golden floor ring marking the active click-to-walk target.
 */
export function createTargetRing(): THREE.Mesh {
  const geom = new THREE.RingGeometry(0.15, 0.2, 32).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xf0dda8,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(geom, mat);
  ring.name = 'target-ring';
  ring.visible = false;
  ring.renderOrder = 2;
  return ring;
}
