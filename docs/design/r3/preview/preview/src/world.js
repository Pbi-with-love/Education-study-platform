// Loads the hall: lightmapped shell, instanced modules, one realtime sun. Blender units carry over 1:1.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const Q = new URLSearchParams(location.search); // look-tuning overrides, e.g. ?amb=1,1,1
export const LIGHT = { sun: 14, sunColor: [1, .79, .49], dir: [.80, -.47, .34], lmScale: 4.0, amb: [1.36, 1.5, 1.9], garden: 1.5, sat: .84, glow: [3.4, 2.5, 1.35], exposure: .64 };
for (const k of ['amb', 'sunColor', 'glow']) if (Q.has(k)) LIGHT[k] = Q.get(k).split(',').map(Number); for (const k of ['sun', 'garden', 'sat']) if (Q.has(k)) LIGHT[k] = +Q.get(k);
LIGHT.amb = LIGHT.amb.map(v => v.toFixed(3));
// metres from the camera at which a module switches to its far version
const FAR_AT = { Table_Chair: 6, Table_6: 8, Table_Lamp: 6, Hall_Balustrade: 6.5, Hall_Window: 8, Hall_Shelf: 8, Prop_Plant_A: 6, Prop_Plant_B: 6, Prop_Vine: 8, Prop_Globe: 7, Prop_BookRow_A: 7.5, Prop_BookRow_B: 7.5, Prop_BookRow_C: 7.5 };
const CASTS = /^(Hall_SunBlock|Hall_Window|Table_(?!Nameplate)|Prop_Plant|Hall_Sign)/;

// Khronos Neutral keeps the wood's hue; then one saturation step, measured against the concept images.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) { color = NeutralToneMapping( color ); return mix( vec3( dot( color, vec3( .2126, .7152, .0722 ) ) ), color, ${LIGHT.sat.toFixed(2)} ); }`);
export function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.toneMapping = THREE.CustomToneMapping; r.toneMappingExposure = LIGHT.exposure;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; return r;
}

// Baked probe light scales only the ambient part of a shared material: per instance, or per avatar through a uniform.
// rim: a soft edge of ambient light that lifts dark hair and cloth off the background (people only).
export function probed(mat, rim = 0) {
  const m = mat.clone(); m.userData.probe = { value: new THREE.Vector3(1, 1, 1) };
  m.onBeforeCompile = s => {
    s.uniforms.uProbe = m.userData.probe;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uProbe;\n#ifdef USE_INSTANCING\nattribute vec3 aProbe;\n#endif\nvarying vec3 vProbe;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvProbe = uProbe;\n#ifdef USE_INSTANCING\nvProbe *= aProbe;\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vProbe;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\nirradiance *= vProbe * vec3(${LIGHT.amb}); radiance *= vProbe${rim ? ' * (gl_FrontFacing ? 1. : 1. - .75 * vCloth)' : ''};`); // the inside of a skirt mirrors little of the room and has no bright edge
    if (rim) { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float cloth;\nvarying float vCloth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth = cloth;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCloth;'); } // 1 on skins, 0 on everything else
    // a smoothed normal may point away from the viewer near an outline; mirrored back, it no longer lights up as a pale patch
    if (rim) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec3 v = normalize(vViewPosition); normal = normalize(normal - 2. * min(0., dot(normal, v)) * v); }');
    if (rim) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight += (gl_FrontFacing ? 1. : 1. - vCloth) * vProbe * (diffuseColor.rgb * .7 + .06) * vec3(1., .86, .66) * ${rim.toFixed(2)} * pow(1. - saturate(dot(normalize(vViewPosition), normal)), 2.5);\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'probed' + rim; return m;
}
// The shell is lit by its lightmap; the environment only adds a soft sheen.
function lit(mat, lm, env, sheen) {
  const m = mat.clone(); m.lightMap = lm; m.lightMapIntensity = LIGHT.lmScale * Math.PI; m.envMap = env;
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\nirradiance = lightMapIrradiance * vec3(${LIGHT.amb}); radiance *= ${sheen.toFixed(2)} * clamp(dot(lightMapIrradiance, vec3(.33)) / 3.0, 0.0, 1.0);`); };
  m.customProgramCacheKey = () => 'lit' + sheen; return m;
}

// All copies of one module: only the ones in view are sent, near ones in full and far ones simplified.
class Placed {
  constructor(name, list, mat, casts, avg, ref, far, root) {
    const n = list.length, g = list[0].geometry; g.computeBoundingSphere(); this.name = name; this.mat = mat.name; this.casts = casts; this.n = n; this.at = far ? FAR_AT[name] ?? 8 : Infinity;
    this.M = list.map(o => o.matrixWorld); this.C = this.M.map(m => g.boundingSphere.clone().applyMatrix4(m));
    if (far) { const k = ref.matrixWorld.clone().invert().multiply(far.matrixWorld); this.F = this.M.map(m => m.clone().multiply(k)); } // compression gives every mesh its own scale
    this.P = new Float32Array(n * 3); list.forEach((o, i) => { const q = o.userData.p ?? o.parent.userData.p ?? avg; for (let c = 0; c < 3; c++) this.P[i * 3 + c] = q[c] / avg[c]; });
    this.level = [g, far?.geometry].filter(Boolean).map((geo, l) => {
      const m = new THREE.InstancedMesh(geo.clone(), mat, n); m.geometry.setAttribute('aProbe', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); m.name = name + (l ? '_Far' : ''); m.castShadow = casts; m.receiveShadow = mat.isMeshStandardMaterial === true; m.frustumCulled = false; m.matrixAutoUpdate = false; root.add(m);
      if (casts && mat.side === THREE.DoubleSide) m.customDepthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 12 }); // a leaf is one sheet: keep it from shading itself
      return m;
    });
  }
  cull(fr, eye, detail, all) { // all: every copy, simplified - for the one-off static shadow map on phones
    const c = [0, 0], s = new THREE.Sphere();
    for (let i = 0; i < this.n; i++) {
      s.copy(this.C[i]); if (this.hidden?.has(i)) continue; if (all) { if (!this.casts) continue; } else { if (this.casts && !this.flat) s.radius += 2.2; if (!fr.intersectsSphere(s)) continue; } // casters just outside the view still throw their shadow in
      const l = this.F && (all || eye.distanceTo(this.C[i].center) - this.C[i].radius * .5 > this.at * detail) ? 1 : 0, m = this.level[l], k = c[l]++; m.setMatrixAt(k, l ? this.F[i] : this.M[i]);
      const p = m.geometry.attributes.aProbe.array; p[k * 3] = this.P[i * 3]; p[k * 3 + 1] = this.P[i * 3 + 1]; p[k * 3 + 2] = this.P[i * 3 + 2];
    }
    this.level.forEach((m, l) => { m.count = c[l]; m.visible = c[l] > 0; m.instanceMatrix.needsUpdate = m.geometry.attributes.aProbe.needsUpdate = true; });
  }
}

export async function loadHall(renderer, scene, base = '../glb/') {
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), tl = new THREE.TextureLoader();
  const [gltf, lm, hdr, probes] = await Promise.all([gl.loadAsync(base + 'hall.glb'), tl.loadAsync(base + 'hall_light.webp'), new HDRLoader().loadAsync(base + 'hall_env.hdr'), fetch(base + 'probes.json').then(r => r.json())]);
  lm.flipY = false; lm.colorSpace = THREE.SRGBColorSpace; lm.channel = 1; lm.generateMipmaps = false; lm.minFilter = THREE.LinearFilter; // smooth light needs no mipmaps, and without them neighbours in the atlas cannot bleed in
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(hdr).texture; pm.dispose();
  // mean radiance of the environment, weighted by solid angle: probes are stored relative to it
  const d = hdr.image.data, half = hdr.type === THREE.HalfFloatType, W = hdr.image.width, H = hdr.image.height, avg = [0, 0, 0]; let sw = 0;
  for (let y = 0; y < H; y++) { const w = Math.sin((y + .5) / H * Math.PI); for (let x = 0; x < W; x++) { for (let c = 0; c < 3; c++) { const v = d[(y * W + x) * 4 + c]; avg[c] += w * (half ? THREE.DataUtils.fromHalfFloat(v) : v); } sw += w; } }
  for (let c = 0; c < 3; c++) avg[c] /= sw;

  const mats = {}, aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const matFor = (m, shell) => mats[m.name + shell] ??= (() => {
    if (m.map) m.map.anisotropy = aniso;
    if (m.name === 'Nexus_Garden') return new THREE.MeshBasicMaterial({ map: m.emissiveMap, color: new THREE.Color(1, .88, .74).multiplyScalar(LIGHT.garden) });
    if (m.name === 'Nexus_Glow') return new THREE.MeshBasicMaterial({ color: new THREE.Color(...LIGHT.glow) });
    if (shell) return lit(m, lm, env, m.name === 'Nexus_Carpet' ? 0 : .55);
    const p = probed(m); p.envMap = env; return p;
  })();
  const groups = new Map(), ref = new Map(), root = new THREE.Group(), sets = []; gltf.scene.updateMatrixWorld(true);
  const nameOf = o => (/^(Hall|Prop|Table)_/.test(o.parent.name) ? o.parent.name : o.name).replace(/\d{3}$/, '');
  gltf.scene.traverse(o => {
    if (!o.isMesh) return; const name = nameOf(o);
    if (/_(Far|Ref)$/.test(name)) ref.set(name + o.material.name, o); else { const k = o.geometry.uuid; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }
  });
  for (const list of groups.values()) {
    const o = list[0], name = nameOf(o), glow = o.material.name === 'Nexus_Glow', casts = CASTS.test(name) && !glow; let mesh;
    if (name === 'Hall_SunBlock') mesh = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }));
    else if (name === 'Hall_Shell' || name === 'Hall_Garden') mesh = new THREE.Mesh(o.geometry, matFor(o.material, name === 'Hall_Shell'));
    else { sets.push(new Placed(name, list, matFor(o.material, false), casts, avg, ref.get(name + '_Ref' + o.material.name), ref.get(name + '_Far' + o.material.name), root)); continue; }
    mesh.applyMatrix4(o.matrixWorld); mesh.name = name; mesh.castShadow = casts; mesh.receiveShadow = name === 'Hall_Shell'; mesh.matrixAutoUpdate = false; mesh.updateMatrix(); root.add(mesh);
  }
  const fr = new THREE.Frustum(), pv4 = new THREE.Matrix4(), seen = new THREE.Matrix4();
  const cull = (camera, detail = 1) => { // call before render; does nothing while the camera stands still
    camera.updateMatrixWorld(); pv4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (pv4.equals(seen)) return; seen.copy(pv4);
    fr.setFromProjectionMatrix(pv4); for (const s of sets) s.cull(fr, camera.position, detail);
  };
  // Phones: draw the sun's shadow map once with every piece of furniture, then keep it. Walkers get a soft contact shadow instead.
  const freezeShadows = (scene, camera) => { for (const s of sets) { s.flat = true; s.cull(fr, camera.position, 1, true); } renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); seen.identity(); };
  // Plants that would stand between the table camera and the table step aside while it looks.
  const hidePlants = list => { for (const s of sets) if (/^Prop_Plant/.test(s.name)) s.hidden = new Set(s.C.flatMap((c, i) => list.some(([x, y]) => Math.hypot(c.center.x - x, c.center.z + y) < .5) ? [i] : [])); seen.identity(); };
  // One chair: slide it back from its seat and in again. pull in metres; free = 1 keeps the careless angle it had.
  const chairs = sets.find(s => s.name === 'Table_Chair'), cref = ref.get('Table_Chair_Ref' + chairs.mat), cfar = ref.get('Table_Chair_Far' + chairs.mat), unq = cref.matrixWorld.clone().invert(), rest = chairs.M.map(m => { const p = new THREE.Vector3(), q = new THREE.Quaternion(); m.clone().multiply(unq).decompose(p, q, new THREE.Vector3()); return { p, q }; });
  const chairAt = (x, y) => rest.reduce((b, r, i) => { const d = Math.hypot(r.p.x - x, r.p.z + y); return d < b[1] ? [i, d] : b; }, [-1, 9])[0];
  const moveChair = ([x, y, rz], pull, free = 0) => {
    const i = chairAt(x, y), a = THREE.MathUtils.degToRad(rz), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), p = new THREE.Vector3(x - Math.sin(a) * pull, 0, -(y + Math.cos(a) * pull)); p.lerp(rest[i].p, free); q.slerp(rest[i].q, free);
    const m = new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)); chairs.M[i] = m.clone().multiply(cref.matrixWorld); chairs.F[i] = m.multiply(cfar.matrixWorld); seen.identity(); return i;
  };
  const chairMesh = () => { const m = new THREE.Mesh(cref.geometry, probed(palette())); m.applyMatrix4(cref.matrixWorld); m.castShadow = m.receiveShadow = true; const g = new THREE.Group(); g.add(m); return g; };
  const propAt = (name, x, y, z, rz) => { const set = sets.find(s => s.name === name); if (!set) return null; const m = new THREE.Mesh(set.level[0].geometry, probed(palette())), src = set.M[0], P0 = probes.props[name], a0 = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(P0[3])).setPosition(P0[0], P0[2], -P0[1]), a1 = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(rz)).setPosition(x, z, -y); m.matrixAutoUpdate = false; m.matrix.copy(a1.multiply(a0.invert()).multiply(src)); probeAt(x, -y, .5, m.material.userData.probe.value); m.receiveShadow = true; return m; };
  const palette = () => Object.values(mats).find(m => m.map && m.name === 'Nexus_Palette');
  scene.add(root);
  const sun = new THREE.DirectionalLight(new THREE.Color(...LIGHT.sunColor), LIGHT.sun), dir = new THREE.Vector3(...LIGHT.dir).normalize();
  sun.target.position.set(-1, 0, 0); sun.position.copy(sun.target.position).addScaledVector(dir, -20); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 7, bottom: -7, near: 1, far: 40 }); sun.shadow.bias = -.0007; sun.shadow.normalBias = .03; sun.shadow.radius = 1.6; scene.add(sun, sun.target);
  // walk-grid probe lookup for people
  const [nx, ny, nz, gx, gy, gs] = probes.grid, pv = probes.v, tmp = new THREE.Vector3();
  const probeAt = (x, z, h = 1, out = tmp) => { // three.js coordinates
    const fx = THREE.MathUtils.clamp((x - gx) / gs, 0, nx - 1.001), fy = THREE.MathUtils.clamp((-z - gy) / gs, 0, ny - 1.001), k = h > .9 ? 1 : 0, ix = fx | 0, iy = fy | 0, a = fx - ix, b = fy - iy;
    const g = (i, j, c) => pv[((k * ny + j) * nx + i) * 3 + c], e = c => ((g(ix, iy, c) * (1 - a) + g(ix + 1, iy, c) * a) * (1 - b) + (g(ix, iy + 1, c) * (1 - a) + g(ix + 1, iy + 1, c) * a) * b) / avg[c];
    return out.set(e(0), e(1), e(2));
  };
  return { root, sun, env, probeAt, gltf, cull, places: probes, palette: palette(), freezeShadows, hidePlants, moveChair, chairMesh, propAt };
}
