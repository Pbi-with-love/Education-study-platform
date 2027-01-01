import { createScene } from './scene.js';
const q = new URLSearchParams(location.search), C = await fetch('src/cast.json').then(r => r.json()), stage = document.getElementById('stage'), canvas = document.getElementById('c');
if (q.has('ui') && q.get('ui') === '0') document.body.dataset.ui = 'off';
const ui = q.get('ui') === '0' ? null : await import('./ui.js').catch(e => { console.error(e); return null; }), hooks = {};
const S = await createScene(canvas, stage, C, { q, reduced: () => hooks.reduced?.() ?? matchMedia('(prefers-reduced-motion: reduce)').matches, on: (...a) => hooks.on?.(...a) }); window.nexus = S;
if (q.get('view') === 'table') S.seatNow('T1'); if (q.has('cam')) { const [eye, look, fov] = JSON.parse(q.get('cam')), v = { pos: new S.THREE.Vector3(eye[0], eye[2], -eye[1]), look: new S.THREE.Vector3(look[0], look[2], -look[1]), fov }; S.want = () => v; S.setCam(v); S.fixed = v; }
await ui?.start(S, hooks, q); if (!q.has('hold')) S.start(); S.frame(); await new Promise(r => setTimeout(r, 300)); document.body.dataset.ready = '1'; S.dressed.then(() => { document.body.dataset.dressed = '1'; });
