// One avatar = one SkinnedMesh = one draw call: chosen parts are merged, colours are swatch shifts in the shared palette.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { probed } from './world.js';
import { dress, shape, SHAPES, SHAPED } from './outfit.js';

export const PACE = { walk: 1.6, fast: 2.8 }; // metres per second; the server will allow 3
export async function loadAvatars(hall, base = '../glb/') {
  const [gltf, idx] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(base + 'avatar.glb'), fetch(base + 'palette.json').then(r => r.json())]);
  const parts = {}, rig = gltf.scene.getObjectByName('Avatar_Rig'), extras = rig.userData; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (o.isSkinnedMesh) parts[o.name.startsWith('Avatar_') ? o.name : o.parent.name] = o; });
  const names = Object.values(parts)[0].skeleton.bones.map(b => b.name), inv = names.map(n => gltf.scene.getObjectByName(n).matrixWorld.clone().invert());
  const cell = (u, v) => { const r = Math.floor((v * 512 - 384) / 16); return r < 0 ? -1 : r * 32 + Math.floor(u * 32); };
  const flat = {}; for (const [name, m] of Object.entries(parts)) { // decode quantised attributes to one common layout
    const g = m.geometry, n = g.attributes.position.count, b0 = m.skeleton.bones[0], fix = b0.matrixWorld.clone().multiply(m.skeleton.boneInverses[0]), v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(fix);
    const map = m.skeleton.bones.map(b => names.indexOf(b.name)), o = { n, pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: new Float32Array(n * 3), si: new Uint8Array(n * 4), sw: new Float32Array(n * 4), index: Array.from(g.index.array) }, a = g.attributes;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(a.position, i).applyMatrix4(fix).toArray(o.pos, i * 3); v.fromBufferAttribute(a.normal, i).applyMatrix3(nm).normalize().toArray(o.nor, i * 3);
      o.uv[i * 2] = a.uv.getX(i); o.uv[i * 2 + 1] = a.uv.getY(i); for (let c = 0; c < 3; c++) o.col[i * 3 + c] = a.color ? a.color.getComponent(i, c) : 1;
      let s = 0; for (let c = 0; c < 4; c++) { o.si[i * 4 + c] = map[a.skinIndex.getComponent(i, c)]; s += o.sw[i * 4 + c] = a.skinWeight.getComponent(i, c); } for (let c = 0; c < 4; c++) o.sw[i * 4 + c] /= s || 1;
    }
    flat[name] = o;
  }
  const bare = cloneRig(rig); [...bare.children].forEach(c => { if (c.isSkinnedMesh || c.type === 'Group') bare.remove(c); });
  function merge(use, swap, body) {
    const list = use.map(k => { if (!flat[k]) throw new Error('no part ' + k); return flat[k]; }), n = list.reduce((a, p) => a + p.n, 0), g = new THREE.BufferGeometry(), j = (k, s, T) => { const out = new T(n * s); let o = 0; for (const p of list) { out.set(p[k], o); o += p[k].length; } return out; };
    const uv = j('uv', 2, Float32Array), to = new Map(Object.entries(swap).map(([a, b]) => { if (!(a in idx && b in idx)) throw new Error(`no swatch ${a} or ${b}`); return [idx[a], idx[b]]; }));
    for (let i = 0; i < n; i++) { const t = to.get(cell(uv[i * 2], uv[i * 2 + 1])); if (t !== undefined) { uv[i * 2] = (t % 32 * 16 + 8) / 512; uv[i * 2 + 1] = (384 + (t / 32 | 0) * 16 + 8) / 512; } }
    const pos = j('pos', 3, Float32Array); if (body !== 'Regular') { let o = 0; list.forEach((p, i) => { if (SHAPED.test(use[i])) shape(pos, body, o, o + p.n * 3); o += p.n * 3; }); } g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(j('nor', 3, Float32Array), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(j('col', 3, Float32Array), 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(j('si', 4, Uint8Array), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(j('sw', 4, Float32Array), 4));
    const ix = []; let o = 0; for (const p of list) { for (const i of p.index) ix.push(i + o); o += p.n; } g.setIndex(ix);
    return g;
  }
  // what: an outfit, or { parts: [...] } for a lone prop such as a bag; extra: props that belong to a pose (book, pen)
  function make(what, extra = []) {
    const root = new THREE.Group(), r = cloneRig(bare); root.add(r); const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), probed(hall.palette, .45)); mesh.material.side = THREE.DoubleSide; // hair locks are open underneath
    mesh.name = 'Avatar'; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    let near, far, body = 'Regular', cur, outfit = what, held = extra; const bones = names.map(x => r.getObjectByName(x));
    const build = () => { const d = outfit.hair ? dress(outfit) : { parts: outfit.parts.map(p => 'Avatar_' + p), swap: outfit.swap ?? {}, body: 'Regular' }, use = [...d.parts, ...held.map(p => 'Avatar_' + p)]; near?.dispose(); far?.dispose(); body = d.body; near = merge(use, d.swap, body); far = merge(use.map(k => k + '_Far'), d.swap, body); mesh.geometry = near; };
    build(); root.add(mesh); mesh.bind(new THREE.Skeleton(bones, inv.map(m => m.clone())), new THREE.Matrix4());
    const mixer = new THREE.AnimationMixer(r), actions = Object.fromEntries(gltf.animations.map(c => [c.name.replace('Avatar_', ''), mixer.clipAction(c)])); actions.SitDown.setLoop(THREE.LoopOnce).clampWhenFinished = true;
    const me = {
      root, mesh, mixer, actions, bones: r, get tris() { return near.index.count / 3; }, get farTris() { return far.index.count / 3; }, get outfit() { return outfit; },
      wear(o, more = held) { outfit = o; held = more; build(); me.stand(me.up); }, hold(more) { if (more.join() !== held.join()) { held = more; build(); } },
      stand(up) { me.up = up; root.scale.setScalar(up ? SHAPES[body].tall : 1); }, // seated people keep one size, so hands meet the table
      lod(detailed) { mesh.geometry = detailed ? near : far; },
      play(name, { fade = .25, at = 0, speed = 1 } = {}) {
        const a = actions[name], J = actions.Jog; a.timeScale = speed; if (a === cur) return a; if (cur === actions.Walk) fade ? J.fadeOut(fade) : J.stop(); a.reset().play(); a.time = at; if (a === actions.Walk) { a.weight = 1; J.reset().play(); J.weight = 0; if (cur && fade) J.fadeIn(fade); }
        if (cur && fade) a.crossFadeFrom(cur, fade); else cur?.stop(); cur = a; me.clip = name; me.stand(/Stand|Walk/.test(name)); return a;
      },
      // Walk at v metres per second. Above walking pace the jog mixes in; both clips share one phase and one stride, so the feet keep up with the ground.
      stride(v, fade = .15) { me.play('Walk', { fade }); const W = actions.Walk, J = actions.Jog, k = Math.min(1, Math.max(0, (v - PACE.walk) / (PACE.fast - PACE.walk))), len = extras.walk_stride + (extras.jog_stride - extras.walk_stride) * k; W.weight = 1 - k; J.weight = k; W.timeScale = v / len * extras.walk_seconds; J.timeScale = v / len * extras.jog_seconds; J.time = W.time / extras.walk_seconds * extras.jog_seconds % extras.jog_seconds; },
      light() { hall.probeAt(root.position.x, root.position.z, 1.3, mesh.material.userData.probe.value).multiplyScalar(1.35); }, // people are the subject: a little more fill than the furniture
      dispose() { mixer.stopAllAction(); near.dispose(); far.dispose(); mesh.material.dispose(); root.removeFromParent(); }
    };
    return me;
  }
  return { make, extras, clips: gltf.animations, partNames: Object.keys(parts), tris: Object.fromEntries(Object.entries(flat).map(([k, o]) => [k, o.index.length / 3])) };
}
