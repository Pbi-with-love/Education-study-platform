// The living scene: hall, people, cameras, walking, sitting. No DOM knowledge beyond the canvas it is given.
import * as THREE from 'three';
import { makeRenderer, loadHall, LIGHT } from './world.js';
import { loadAvatars, PACE } from './avatar.js';
import { halos, shafts, contacts, labels } from './effects.js';
import { makeNav } from './nav.js';
import { worn } from './outfit.js';
export const b = (x, y, z = 0) => new THREE.Vector3(x, z, -y); // Blender -> three
const rad = THREE.MathUtils.degToRad, clamp = THREE.MathUtils.clamp, ease = t => t < .5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
export async function createScene(canvas, stage, C, { q = new URLSearchParams(), reduced = () => false, on = () => {} } = {}) {
  const num = (k, d) => q.has(k) ? +q.get(k) : d, still = q.has('still'), renderer = makeRenderer(canvas), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, .1, 120); scene.background = new THREE.Color('#e9d9a8'); renderer.toneMappingExposure = num('exp', LIGHT.exposure);
  const hall = await loadHall(renderer, scene), A = await loadAvatars(hall), P = hall.places, floorZ = x => Math.abs(x) < 1.2 ? .014 : 0, small = () => Math.min(stage.clientWidth, innerWidth) < 600, phone = num('phone', Math.min(innerWidth, innerHeight) < 600 ? 1 : 0) === 1;
  const detail = num('detail', phone ? .5 : .55), who = num('who', 5); // how early furniture switches to its far version, and how many people in view stay detailed; set by budget.mjs, worst frame anywhere in the hall
  const NEAR = num('near', 10); // metres; nobody past it is detailed, about a fifth of the triangles are left
  // ---- people
  const people = [], bags = []; let me = null; const outfitOf = c => ({ ...C.outfits[c.who], ...c.swap });
  function put(a, x, y, rz, z = floorZ(x)) { a.root.position.copy(b(x, y, z)); a.root.rotation.y = rad(rz); a.light(); }
  for (const c of C.people.filter(c => c.main ? c.only === 'hero' : true)) {
    const o = outfitOf(c); if (c.bag) o.acc = [...o.acc, 'Backpack']; const a = A.make(o, c.add), at = c.at ?? P.seats[c.seat[0]][c.seat[1]]; a.main = !!c.main; a.info = c; put(a, ...at); a.play(c.clip, { at: c.t, fade: 0 }); scene.add(a.root); people.push(a); if (c.main) me = a; if (c.path) a.walk = { path: c.path, i: 0 };
  }
  for (const h of C.hung) { const a = A.make({ parts: [h.part], swap: h.swap }); a.info = h; if (h.at) { put(a, h.at[0], h.at[1], h.at[3], -.665); a.root.rotation.order = 'YXZ'; a.root.rotation.x = -.10; } a.root.visible = h.only !== 'table'; scene.add(a.root); bags.push(a); }
  const spots = contacts(); scene.add(spots); const M = new THREE.Matrix4(), HID = new THREE.Matrix4().makeScale(0, 0, 0);
  // ---- atmosphere and writing
  if (!q.has('nofx')) { scene.add(halos(P.lamps.map(p => b(...p)), 1.5, .5)); scene.add(shafts([-9, -5.4, -1.8, 1.8, 5.4, 9].map(y => ({ x: -4.95, z: -y, r: 1.3, sill: .72, spring: 3.65 })), new THREE.Vector3(...LIGHT.dir), num('shaft', .13))); }
  { const [x, y, z, k] = P.sign[0], M4 = THREE.Matrix4, list = [{ text: C.subject, width: .86 * k, matrix: new M4().setPosition(b(x + .62 * k, y - .034 * k, z - .14 * k)) }];
    for (const [t, name] of Object.entries(C.tables)) { const [tx, ty] = P.tables[t], s = tx < 0 ? 1 : -1, m = new M4().makeRotationY(s * Math.PI / 2).setPosition(b(tx + s * 1.10, ty, .64)); list.push({ text: name, width: .165, matrix: m.multiply(new M4().makeTranslation(0, .044, 0)).multiply(new M4().makeRotationX(-.21)).multiply(new M4().makeTranslation(0, 0, .0052)) }); }
    scene.add(await labels(list)); }
  // ---- cameras
  const plants = P.plants ?? [], nav = makeNav(P, plants), cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 43, fly: null }, view = { mode: 'hall', yaw: 0, table: 'T1' };
  const vkey = n => small() ? n + '_phone' : n, size = () => { const w = stage.clientWidth || innerWidth, h = stage.clientHeight || innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.75 : 2)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  const BOOM = () => { const v = C.views[vkey('hero')], p = C.people[0].at; return { back: p[1] - v.eye[1], up: v.eye[2], side: v.eye[0] - p[0], fwd: v.look[1] - p[1], lx: v.look[0] - p[0], lz: v.look[2], fov: v.fov }; };
  const tall = (x, y) => nav.free(x, y, .02) || Object.values(P.tables).some(([tx, ty]) => Math.abs(x - tx) < 1.3 && Math.abs(y - ty) < 1.05); // the camera may pass over tables, not through walls, columns or plants
  function follow() {
    const [x, y] = [me.root.position.x, -me.root.position.z], B = BOOM(), c = Math.cos(view.yaw), s = Math.sin(view.yaw), turn = (dx, dy) => [x + dx * c - dy * s, y + dx * s + dy * c], [ex, ey] = turn(B.side, -B.back); let k = 1; // pull in when a wall is behind
    for (let i = 1; i <= 24; i++) { const t = i / 24; if (!tall(x + (ex - x) * t, clamp(y + (ey - y) * t, -10.44, 99)) || y + (ey - y) * t < -10.66) { k = Math.max(.24, (i - 1) / 24); break; } }
    if (Math.abs(ey + 10.62) < .02 && Math.abs(view.yaw) < .01) k = 1; const [lx, ly] = turn(B.lx, B.fwd); return { pos: b(x + (ex - x) * k, y + (ey - y) * k, 1.45 + (B.up - 1.45) * k), look: b(lx, ly, B.lz), fov: B.fov };
  }
  function tableCam(t) { // the approved angle on T1, carried to every other table; mirrored on the right side of the hall
    const v = C.views[vkey('table')], [x0, y0] = P.tables.T1, [x, y] = P.tables[t], s = x < 0 ? 1 : -1, o = p => b(x + s * (p[0] - x0), y + p[1] - y0, p[2]); const h = Math.tan(v.fov * Math.PI / 360) * Math.max(1, v.aspect / camera.aspect); return { pos: o(v.eye), look: o(v.look), fov: Math.atan(h) * 360 / Math.PI }; // a narrower picture keeps the table's width
  }
  let facing = 0; function faceDir() { // the avatar turns to a side with open floor in front, so nothing stands between it and the camera
    const [x, y] = pos(), h0 = me.root.rotation.y, open = (a, w) => { const s = Math.sin(a), c = Math.cos(a); for (let d = .4, D = small() ? 3.4 : 3; d <= D; d += .2) for (const o of [-w, 0, w]) if (!tall(x + s * d + c * o, y - c * d + s * o)) return false; return true; }, turns = Array.from({ length: 16 }, (_, i) => h0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 8);
    facing = turns.find(a => open(a, .4)) ?? turns.find(a => open(a, 0)) ?? h0; me.root.rotation.y = facing - .3; // as wide as a person, or at least a clear line
  }
  function faceCam() { const p = me.root.position, s = small(), d = s ? 3.3 : 2.9, f = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing)), r = new THREE.Vector3(f.z, 0, -f.x); return { pos: p.clone().addScaledVector(f, d).add(new THREE.Vector3(0, 1.25, 0)), look: p.clone().addScaledVector(r, s ? 0 : .42).add(new THREE.Vector3(0, s ? -.02 : .80, 0)), fov: s ? 62 : 38 }; }
  const want = () => view.mode === 'table' ? tableCam(view.table) : view.mode === 'face' ? faceCam() : follow();
  const setCam = v => { cam.pos.copy(v.pos); cam.look.copy(v.look); cam.fov = v.fov; };
  function go(mode, table) { if (mode === 'face') faceDir(); view.mode = mode; if (table) view.table = table; cut = ''; hall.hidePlants(mode === 'table' ? C.hidePlants.table.concat(plants.filter(([x, y]) => { const c = tableCam(view.table).pos; return Math.hypot(c.x - x, c.z + y) < 1.6; })) : []); if (reduced() || still) { cam.fly = null; setCam(want()); } else cam.fly = { t: 0, pos: cam.pos.clone(), look: cam.look.clone(), fov: cam.fov }; }
  // plants between the camera and the avatar step aside
  let cut = ''; function cutaway() { if (view.mode === 'table') return; const c = [camera.position.x, -camera.position.z], p = pos(), dx = p[0] - c[0], dy = p[1] - c[1], L = dx * dx + dy * dy, list = plants.filter(([x, y]) => { const t = clamp(((x - c[0]) * dx + (y - c[1]) * dy) / L, 0, 1); return t > .04 && t < .97 && Math.hypot(c[0] + dx * t - x, c[1] + dy * t - y) < .55; }), k = list.join(';'); if (k !== cut) { cut = k; hall.hidePlants(list); } }
  // ---- walking
  const WALK = PACE.walk, FAST = PACE.fast, EASE = (FAST - WALK) / .2, keys = new Set(), stick = [0, 0]; let route = [], arrived = null, hurry = false, rim = false, sp = 0, dir = [0, 0], seat = null, busy = false; const seated = () => !!seat;
  const pos = () => [me.root.position.x, -me.root.position.z];
  const turnTo = (a, h, dt) => { const d = ((h - a.root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI; a.root.rotation.y += d * Math.min(1, dt * 10); };
  const headingOf = (dx, dy) => Math.atan2(dx, -dy); // three.js angle for a floor direction
  const halt = () => { route = []; arrived?.(false); arrived = null; };
  const left = () => { let L = 0, p = pos(); for (const g of route) { L += Math.hypot(g[0] - p[0], g[1] - p[1]); p = g; } return L; };
  const walkTo = (x, y, then) => { halt(); route = nav.path(pos(), [x, y]); arrived = then ?? null; hurry = left() > 3.5; return route; }; // long ways are taken fast, the last metre is always walked
  const wait = ms => new Promise(r => setTimeout(r, reduced() ? 0 : ms));
  const seatFrame = ([x, y, rz], u, v) => { const a = rad(rz); return [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]; };
  const tween = (ms, f) => new Promise(r => { if (reduced()) { f(1); return r(); } const t0 = performance.now(), run = () => { const t = Math.min(1, (performance.now() - t0) / ms); f(t); t < 1 ? requestAnimationFrame(run) : r(); }; run(); });
  const place = (x, y) => { me.root.position.set(x, floorZ(x), -y); };
  async function glide(to, rz, speed = WALK) { // straight last steps between the chairs
    const from = pos(), L = Math.hypot(to[0] - from[0], to[1] - from[1]), h0 = headingOf(to[0] - from[0], to[1] - from[1]); if (L > .02 && !reduced()) { me.stride(speed, .25); let t1 = performance.now(); await tween(L / speed * 1000, t => { place(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t); const n = performance.now(); turnTo(me, h0, (n - t1) / 1000); t1 = n; }); } place(...to);
    me.play('Stand'); const a = rad(rz); let t1 = performance.now(); await tween(260, t => { const n = performance.now(); turnTo(me, a, (n - t1) / 1000 * 1.6); t1 = n; }); me.root.rotation.y = a;
  }
  const chairIn = q => .24 * (1 - (t => t * t * (3 - 2 * t))(clamp((q - .76) / .24, 0, 1))); // same curve as anim.chair_pull
  const freeSeat = t => (P.tables[t][0] < 0 ? [5, 4, 3, 1, 0, 2] : [3, 4, 5, 1, 2, 0]).find(i => !C.people.some(c => !c.main && c.seat?.[0] === t && c.seat[1] === i));
  const hasBag = o => worn(o).includes('Backpack'), noBag = o => hasBag(o) ? { ...o, acc: o.acc.filter(a => a !== 'Backpack') } : o;
  async function sit(t) {
    const i = freeSeat(t), s = P.seats[t][i]; busy = true; keys.clear(); const back = seatFrame(s, .42, .98), side = seatFrame(s, .42, 0);
    if (!reduced()) { const r = nav.path(pos(), back); let L = 0; for (let k = r.length - 1; k > 0; k--) { const d = Math.hypot(r[k][0] - r[k-1][0], r[k][1] - r[k-1][1]); if (L + d > 5) { const f = (5 - L) / d; place(r[k][0] + (r[k-1][0] - r[k][0]) * f, r[k][1] + (r[k-1][1] - r[k][1]) * f); break; } L += d; } const ok = await new Promise(d => { const w = walkTo(...back, d); if (!w.length) d(true); }); if (!ok) { busy = false; return false; } }
    seat = { t, i, s, bag: hasBag(me.outfit) }; go('table', t); await tween(320, f => hall.moveChair(s, .24 * f, 1 - f)); if (!reduced()) await glide(side, s[2]);
    me.wear(noBag(me.outfit), ['Prop_Pen']); me.hold([]); put(me, s[0], s[1], s[2]);
    if (reduced()) hall.moveChair(s, 0); else { me.play('SitDown', { fade: .12 }); const a = me.actions.SitDown, T = a.getClip().duration; await tween(T * 1000, f => hall.moveChair(s, chairIn(f))); }
    bagAt(seat.bag ? s : null); me.hold(['Prop_Pen']); me.play('SitWrite', { fade: reduced() ? 0 : .3 }); notebook(s); refreshShadows(); busy = false; return true;
  }
  const bag = bags.find(x => x.info.only === 'table'); bag.root.userData.ownBag = true; function bagAt(s) { bag.root.visible = !!s; if (s) { const w = rad(s[2]); bag.root.position.copy(b(s[0] - .16 * Math.sin(w), s[1] + .16 * Math.cos(w), -.30)); bag.root.rotation.y = w; bag.light(); } }
  let nb = null; function notebook(s) { nb?.removeFromParent(); nb = null; if (!s || (seat?.t === 'T1' && seat.i === 5)) return; const src = hall.root.getObjectByName('Prop_NotebookOpen'); if (!src) return; const [x, y] = seatFrame(s, .02, -.375); nb = hall.propAt('Prop_NotebookOpen', x, y, .643, s[2] - 6); if (nb) scene.add(nb); }
  async function leave() {
    if (!seat) return; busy = true; const { s, t } = seat, side = seatFrame(s, .42, 0), back = seatFrame(s, .42, .98); notebook(null); bagAt(null); me.hold([]);
    if (!reduced()) { const a = me.play('SitDown', { fade: .2 }), T = a.getClip().duration; a.time = T; a.timeScale = -1; a.paused = false; go('hall'); await tween(T * 1000, f => hall.moveChair(s, chairIn(1 - f))); } else go('hall');
    me.play('Stand', { fade: 0 }); put(me, ...side, s[2]); if (!reduced()) await glide(back, s[2] + 180); else put(me, ...back, s[2] + 180); hall.moveChair(s, 0); if (seat.bag) me.wear({ ...me.outfit, acc: [...me.outfit.acc, 'Backpack'] }, []); seat = null; view.yaw = 0; refreshShadows(); busy = false; const out = [P.tables[t][0] < 0 ? -.35 : .35, clamp(s[1], -7, 9)]; if (reduced()) { put(me, ...out, 180); setCam(want()); } else await new Promise(r => { if (!walkTo(...out, r).length) r(); }); on('left', t);
  }
  const frozen = phone && !q.has('liveshadow'); function refreshShadows() { if (!frozen) return; const walkers = people.filter(a => !(a.info.seat || (a.main && seat))); for (const a of walkers) a.mesh.castShadow = false; for (const a of people) if (!walkers.includes(a)) a.mesh.castShadow = true; hall.freezeShadows(scene, camera); }
  // ---- picking against simple boxes, not triangles
  const ray = new THREE.Raycaster(), box = new THREE.Box3(), v3 = new THREE.Vector3(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function pick(cx, cy) {
    const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((cx - r.left) / r.width * 2 - 1, 1 - (cy - r.top) / r.height * 2), camera); let best = null, d = 1e9; const test = (lo, hi, hit) => { box.min.set(...lo); box.max.set(...hi); const p = ray.ray.intersectBox(box, v3); if (p) { const e = p.distanceTo(camera.position); if (e < d) d = e, best = hit; } };
    for (const a of people) if (a.info.name) { const p = a.root.position; test([p.x - .24, .5, p.z - .24], [p.x + .24, 1.5, p.z + .24], { person: a.info.name, table: a.info.seat[0] }); }
    for (const [t, [x, y]] of Object.entries(P.tables)) test([x - 1.25, 0, -y - .95], [x + 1.25, .8, -y + .95], { table: t }); const f = ray.ray.intersectPlane(floor, v3); if (f && f.distanceTo(camera.position) < d && nav.free(f.x, -f.z, .05)) return { floor: [f.x, -f.z] }; return best;
  }
  function project(p) { v3.copy(p).project(camera); return { x: (v3.x + 1) / 2 * stage.clientWidth, y: (1 - v3.y) / 2 * stage.clientHeight, on: v3.z < 1 && Math.abs(v3.x) < (small() ? 1.7 : 1.05) && Math.abs(v3.y) < 1.05 }; }
  const nearest = () => { const [x, y] = pos(); let r = null, d = 2.35; for (const [t, [tx, ty]] of Object.entries(P.tables)) { const e = Math.hypot(Math.max(0, Math.abs(x - tx) - 1.2), Math.max(0, Math.abs(y - ty) - .95)); if (e < d) d = e, r = t; } return r; };
  // a flat ring where the avatar is heading
  const ring = new THREE.Mesh(new THREE.RingGeometry(.15, .20, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#F0DDA8', transparent: true, opacity: .9, depthWrite: false })); ring.visible = false; ring.renderOrder = 2; scene.add(ring);
  const mark = (x, y) => { ring.position.copy(b(x, y, floorZ(x) + .012)); ring.visible = true; };
  // ---- frame
  let moving = false; const timer = new THREE.Timer(); timer.connect(document);
  function walkers(dt) {
    for (const a of people) { if (!a.walk) continue; const idle = still || reduced(); if (idle) continue; const [x, y] = [a.root.position.x, -a.root.position.z], g = a.walk.path[a.walk.i], dx = g[0] - x, dy = g[1] - y, L = Math.hypot(dx, dy), [mx, my] = pos(), ahead = !seat && Math.hypot(mx - x, my - y) < .8 && (mx - x) * dx + (my - y) * dy > 0; if (L < .1) { a.walk.i = 1 - a.walk.i; continue; }
      const side = ahead ? (x > mx ? .5 : -.5) : (g[0] - x) * .8, vy = Math.sign(dy) * WALK * .8, k = Math.min(1, dt); turnTo(a, headingOf(side, vy), dt * .5); a.root.position.x += side * k; a.root.position.z -= vy * k; a.root.position.y = floorZ(a.root.position.x); a.stride(Math.hypot(side, vy)); a.light(); }
  }
  const toward = (a, b, d) => a < b ? Math.min(b, a + d) : Math.max(b, a - d);
  function drive(dt) {
    if (seat || busy && !route.length) { sp = 0; moving = false; return; }
    let dx = 0, dy = 0; if (!busy) { if (keys.has('up')) dy++; if (keys.has('down')) dy--; if (keys.has('left')) dx--; if (keys.has('right')) dx++; }
    const typed = Math.hypot(dx, dy) > 0, push = Math.hypot(...stick); rim = push > (rim ? .90 : .97); if (!typed && !busy) { dx = stick[0]; dy = stick[1]; } const L = Math.hypot(dx, dy); let goal = 0;
    if (L > .12) { if (route.length) halt(); const c = Math.cos(view.yaw), s = Math.sin(view.yaw); dir = [(dx * c - dy * s) / L, (dx * s + dy * c) / L]; goal = typed ? (keys.has('fast') ? FAST : WALK) : rim ? FAST : Math.min(1, push / .9) * WALK; }
    else if (route.length) goal = hurry && left() > 1.3 ? FAST : WALK;
    sp = sp < WALK || goal < .1 && sp <= WALK ? Math.min(goal, WALK) : toward(sp, goal, EASE * dt * (goal ? 1 : 2)); // starts and stops at once at walking pace, eases above it
    if (sp < .05) { if (moving) { me.play('Stand'); moving = false; on('stop'); } return; }
    const p = pos(); let n = p, d = sp * dt, done = false;
    if (route.length) { while (route.length && d > 0) { const [gx, gy] = route[0], e = Math.hypot(gx - n[0], gy - n[1]); if (e > 1e-4) dir = [(gx - n[0]) / e, (gy - n[1]) / e]; if (e <= d) { n = route.shift(); d -= e; } else { n = [n[0] + dir[0] * d, n[1] + dir[1] * d]; d = 0; } } done = !route.length; } else n = nav.step(p, dir[0] * d, dir[1] * d);
    place(...n); turnTo(me, headingOf(...dir), dt); const real = Math.hypot(n[0] - p[0], n[1] - p[1]) / Math.max(dt, 1e-4); if (done || real > .1) me.stride(done ? sp : Math.min(real, FAST)); else { me.play('Stand'); sp = Math.min(sp, WALK); } me.light(); if (!moving) on('move'); moving = true;
    cam.pos.x += n[0] - p[0]; cam.look.x += n[0] - p[0]; cam.pos.z -= n[1] - p[1]; cam.look.z -= n[1] - p[1]; // the camera goes with the avatar; only its own swings are smoothed
    if (done) { const f = arrived; arrived = null; f?.(true); on('arrived'); }
  }
  let paused = false; function frame() {
    timer.update(); const dt = still ? 0 : Math.min(.1, timer.getDelta()); walkers(dt); drive(dt); const calm = reduced(); for (const a of people) if (!calm || a.main) a.mixer.update(dt);
    const w = want(); if (cam.fly) { cam.fly.t = Math.min(1, cam.fly.t + dt / 1.1); const k = ease(cam.fly.t); cam.pos.lerpVectors(cam.fly.pos, w.pos, k); cam.look.lerpVectors(cam.fly.look, w.look, k); cam.fov = cam.fly.fov + (w.fov - cam.fly.fov) * k; if (cam.fly.t === 1) cam.fly = null; } else { const k = still || calm ? 1 : 1 - Math.exp(-dt * 9); cam.pos.lerp(w.pos, k); cam.look.lerp(w.look, k); cam.fov += (w.fov - cam.fov) * k; }
    camera.position.copy(cam.pos); camera.fov = cam.fov; camera.lookAt(cam.look); camera.updateProjectionMatrix(); cutaway(); hall.cull(camera, detail); draw(); on('frame');
  }
  const pv = new THREE.Matrix4(), fr = new THREE.Frustum(), ball = new THREE.Sphere(new THREE.Vector3(), .8), axis = new THREE.Vector3();
  function detailed() { // the nearest people in view, the middle of the picture first; someone who only throws a shadow into the picture does not need a face
    camera.updateMatrixWorld(); camera.getWorldDirection(axis); fr.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return new Set(people.filter(a => { a.d = camera.position.distanceTo(a.root.position); ball.center.copy(a.root.position).y += .75; const seen = a.root.visible && a.d < NEAR && fr.intersectsSphere(ball); a.rank = a.d / Math.max(.1, ball.center.sub(camera.position).normalize().dot(axis)) ** 2; return seen; }).sort((a, b) => a.rank - b.rank).slice(0, view.mode === 'table' ? 99 : who));
  }
  function draw() { const flat = a => Math.hypot(a.root.position.x - camera.position.x, a.root.position.z - camera.position.z); for (const a of people) a.root.visible = view.mode === 'table' ? !a.walk || Math.hypot(a.root.position.x - P.tables[view.table][0], a.root.position.z + P.tables[view.table][1]) > 4.2 : view.mode !== 'face' || a === me || flat(a) > .9 * flat(me); // passers-by stay out of the table's picture, and nobody sits in front of you while you change clothes
    ring.visible = ring.visible && route.length > 0; for (const a of bags) if (a.info.only === 'hero') a.root.visible = view.mode !== 'table'; const close = detailed(); people.forEach((a, i) => { a.lod(close.has(a)); if (!frozen) a.mesh.castShadow = a.d < (a.main ? 99 : 8); const sit = /^Sit/.test(a.clip), s = sit || !a.root.visible ? 0 : .62; if (s) M.makeScale(s, 1, s).setPosition(a.root.position.x, a.root.position.y + .004, a.root.position.z); spots.setMatrixAt(i, s ? M : HID); }); spots.count = people.length; spots.instanceMatrix.needsUpdate = true; for (const a of bags) a.lod(camera.position.distanceTo(a.root.position) < NEAR); renderer.info.reset(); renderer.render(scene, camera); }
  // ---- portraits: the same avatar, drawn once into a small picture
  // People on their own in front of a plain wall: portraits, the editor's cards and the sheets (sheets.mjs).
  function photo(list, { w: W = 176, h: H = W, eye = [0, 1.34, 1.72], look = [0, 1.17, 0], fov = 24, bg = '#4a5a4c', probe = 1.5, sun = 5, add } = {}) {
    const s = new THREE.Scene(), c = new THREE.PerspectiveCamera(fov, W / H, .1, 60), l = new THREE.DirectionalLight('#ffe3b8', sun); s.background = new THREE.Color(bg); l.position.set(-2, 3, 4); s.add(l); c.position.set(...eye); c.lookAt(...look);
    const all = list.map(({ o, x = 0, y = 0, turn = -.35, clip = 'Stand', t = 0, props = [], chair, tilt = 0 }) => { const g = new THREE.Group(), a = A.make(o, props); a.play(clip, { fade: 0, at: t }); a.mixer.update(0); a.mesh.material.userData.probe.value.setScalar(probe); g.add(a.root); if (chair) { const k = hall.chairMesh(); k.traverse(m => m.material?.userData.probe?.value.setScalar(probe)); g.add(k); } g.position.set(x, y, 0); g.rotation.set(tilt, turn, 0); s.add(g); g.updateMatrixWorld(true); return a; }); add?.(s);
    const pr = renderer.getPixelRatio(), w = renderer.domElement.width, h = renderer.domElement.height, sh = renderer.shadowMap.enabled, out = document.createElement('canvas'); out.width = W; out.height = H; renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.shadowMap.enabled = false; renderer.render(s, c); out.getContext('2d').drawImage(renderer.domElement, 0, 0); renderer.shadowMap.enabled = sh; renderer.setPixelRatio(pr); renderer.setSize(w / pr, h / pr, false); for (const a of all) a.dispose(); return out;
  }
  const portrait = (o, view) => photo([{ o: { ...o, acc: (o.acc ?? []).filter(x => x !== 'Backpack') } }], view).toDataURL('image/webp', .9);
  new ResizeObserver(() => { size(); if (!cam.fly) setCam(want()); }).observe(stage); size();
  const api = { THREE, renderer, scene, camera, hall, A, people, bags, nav, view, cam, C, P, keys, stick, LIGHT, get me() { return me; }, get seat() { return seat; }, get outfit() { return seat?.bag ? { ...me.outfit, acc: [...me.outfit.acc, 'Backpack'] } : me.outfit; }, get busy() { return busy; }, get moving() { return moving; }, pos, go, follow, tableCam, sit, leave, walkTo, halt, pick, project, nearest, mark, portrait, frame, draw, setCam, want, refreshShadows, phone, detail,
    recenter() { view.yaw = 0; }, turn(d) { view.yaw += d; }, get speed() { return sp; }, wear(o) { if (seat) { seat.bag = hasBag(o); bagAt(seat.bag ? seat.s : null); o = noBag(o); } return me.wear(o); }, need: A.need, ready: A.ready, make: A.make, get tris() { return A.tris; }, photo, WALK, FAST, drive, stop() { renderer.setAnimationLoop(null); }, start() { renderer.setAnimationLoop(frame); }, bagAt };
  // direct entry into the table view, used by captures and by ?view=table
  api.seatNow = t => { const i = freeSeat(t), s = P.seats[t][i]; seat = { t, i, s, bag: hasBag(me.outfit) || !!seat?.bag }; me.wear(noBag(me.outfit), ['Prop_Pen']); put(me, s[0], s[1], s[2]); hall.moveChair(s, 0); me.play('SitWrite', { fade: 0, at: .9 }); bagAt(seat.bag ? s : null); notebook(s); view.mode = 'table'; view.table = t; go('table', t); cam.fly = null; setCam(want()); refreshShadows(); };
  setCam(want()); hall.cull(camera, detail); await renderer.compileAsync(scene, camera); for (const a of people) a.mixer.update(0); refreshShadows();
  api.dressed = Promise.all(people.map(a => a.dressed)).then(() => { refreshShadows(); on('dressed'); }); return api; // skins of other people arrive after the first picture; until then they wear ordinary clothes
}
