// Cheap atmosphere: one draw call each for lamp halos, sun shafts and contact shadows.
import * as THREE from 'three';
const soft = (stops, w = 128, h = 128, radial = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), g = radial ? x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2) : x.createLinearGradient(0, 0, w, 0); stops.forEach(([t, s]) => g.addColorStop(t, s)); x.fillStyle = g; x.fillRect(0, 0, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
export function halos(points, size = 1.5, strength = .5) {
  const g = new THREE.BufferGeometry().setFromPoints(points), m = new THREE.PointsMaterial({ map: soft([[0, 'rgba(255,214,140,.9)'], [.25, 'rgba(255,190,100,.38)'], [.6, 'rgba(255,170,80,.08)'], [1, 'rgba(255,160,70,0)']]), size, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: strength });
  const p = new THREE.Points(g, m); p.name = 'halos'; return p;
}
export function shafts(windows, dir, strength = .16) { // windows: {x, y, z} centre on the wall, r, sill, spring
  const pos = [], uv = [], ix = [], d = dir.clone().normalize();
  for (const w of windows) for (const k of [-.72, -.36, 0, .36, .72]) {
    const z = w.z + k * w.r, top = w.spring + Math.sqrt(w.r * w.r * (1 - k * k)), n = pos.length / 3, L = 7.5;
    for (const [y, v] of [[w.sill, 0], [top, 1]]) { const l = Math.min(L, y / -d.y); pos.push(w.x, y, z, w.x + d.x * l, y + d.y * l, z + d.z * l); uv.push(0, v, l / L, v); }
    ix.push(n, n + 1, n + 3, n, n + 3, n + 2);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, uniforms: { k: { value: strength } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 vUv; uniform float k; void main(){ float e = smoothstep(0., .18, vUv.y) * smoothstep(1., .82, vUv.y); float a = k * e * pow(1. - vUv.x, 1.1) * 1.25 * smoothstep(.02, .30, vUv.x); gl_FragColor = vec4(vec3(1., .78, .46) * a, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  const s = new THREE.Mesh(g, m); s.name = 'shafts'; s.renderOrder = 5; return s;
}
export function contacts(max = 32) {
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m = new THREE.MeshBasicMaterial({ map: soft([[0, 'rgba(34,16,8,.62)'], [.45, 'rgba(34,16,8,.34)'], [1, 'rgba(34,16,8,0)']]), transparent: true, depthWrite: false }), i = new THREE.InstancedMesh(g, m, max); i.name = 'contacts'; i.count = 0; i.frustumCulled = false; i.renderOrder = 1; return i;
}
// Every written name in the scene (hanging sign, table plates) in one atlas and one draw call; the texts are live data.
export async function labels(list, { cols = 2, rows = 8, w = 512, h = 128 } = {}) { // list: {text, matrix, width}
  const c = document.createElement('canvas'); c.width = cols * w; c.height = rows * h; await document.fonts.load('700 84px "Bricolage Grotesque"'); const x = c.getContext('2d'); x.fillStyle = '#F6E7C4'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 84px "Bricolage Grotesque"';
  const pos = [], uv = [], ix = [], v = new THREE.Vector3();
  list.slice(0, cols * rows).forEach((l, i) => {
    const cx = i % cols, cy = i / cols | 0, W = l.width / 2, H = W * h / w, n = pos.length / 3; x.fillText(l.text, (cx + .5) * w, (cy + .54) * h, w * .94);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { v.set(a * W, b * H, 0).applyMatrix4(l.matrix); pos.push(v.x, v.y, v.z); uv.push((cx + (a + 1) / 2) / cols, 1 - (cy + (1 - b) / 2) / rows); }
    ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color: new THREE.Color(1, .95, .85).multiplyScalar(1.5) })); m.name = 'labels'; return m;
}
