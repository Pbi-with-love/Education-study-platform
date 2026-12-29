// The Study lamp overlay in plain HTML. Fake data, no network. scene.js knows nothing about it; it only calls hooks.on.
import { icon } from './icons.js';
import { OPTIONS, WARD } from './outfit.js';
const ROOMS = {
  T1: { subject: 'Languages', people: ['Minh', 'Linh', 'Mai'], online: 3, phase: 'Focus', left: '24:38 left', host: 'Minh' }, T2: { subject: 'Languages', people: [], online: 1, phase: 'Focus', left: '12:05 left', host: 'Vy' },
  T3: { subject: 'Languages', people: [], online: 0, phase: 'Not started', left: '', host: 'Ngoc' }, T4: { subject: 'Languages', people: [], online: 1, phase: 'Break', left: '3:40 left', host: 'Tam' },
  T5: { subject: 'Languages', people: [], online: 2, phase: 'Focus', left: '8:12 left', host: 'Hana' }, T6: { subject: 'Languages', people: [], online: 1, phase: 'Focus', left: '31:20 left', host: 'Lan' },
  T7: { subject: 'Languages', people: [], online: 1, phase: 'Focus', left: '17:49 left', host: 'Khoa' }, T8: { subject: 'Any subject', people: [], online: 0, phase: 'Not started', left: '', host: 'Nexus' }
};
const LABEL = { skin: 'Skin tone', face: 'Face', body: 'Body', top: 'Top', topColor: 'Top colour', bottom: 'Bottoms', bottomColor: 'Bottoms colour' }, TABS = { skins: 'Skins', clothes: 'Clothes', hair: 'Hair', body: 'Body' };
const NAME = { A: 'Bright', B: 'Freckles', C: 'Calm', Wide: 'Wide leg', Vest: 'Shirt and vest', rust: 'Rust', sage: 'Sage', forest: 'Forest', ecru: 'Cream', mustard: 'Mustard', blue: 'Blue', berry: 'Berry', charcoal: 'Charcoal', taupe: 'Taupe', denim: 'Denim', olive: 'Olive' };
const HEX = { 1: '#F2C6A0', 2: '#E3AC80', 3: '#C58A5E', 4: '#96603F', 5: '#6B4230', rust: '#A8452C', sage: '#7E9A5B', forest: '#2C5240', ecru: '#E0CDA9', mustard: '#C99530', blue: '#4F7390', berry: '#8E3547', charcoal: '#45414A', taupe: '#A48F73', denim: '#4C6078', olive: '#6F7048' };
for (const [k, [name, hex]] of Object.entries(WARD.hairColor)) { NAME[k] = name; HEX[k] = '#' + hex; }
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const btn = (act, label, { kind = 'secondary', ic, cls = '', attrs = '' } = {}) => `<button type="button" class="btn ${kind} ${cls}" data-act="${act}" ${attrs}>${ic ? icon(ic) : ''}<span>${label}</span></button>`;
const iconBtn = (act, label, ic, cls = '') => `<button type="button" class="btn secondary icon ${cls}" data-act="${act}" aria-label="${label}" title="${label}">${icon(ic)}</button>`;

export const FULL = { w: 208, h: 240, eye: [0, .92, 3.3], look: [0, .755, 0], fov: 30 }; // whole figure, for the outfit cards
export async function start(S, hooks, q) {
  const app = $('#app'), stage = $('#stage'), C = S.C, still = q.has('still'); let mode = 'hall', selected = null, person = null, panel = null, opener = null, draft = null, calm = null, filter = '', subject = 'All', clock = 24 * 60 + 38, joining = false, room = { t: 'T1', call: false, fold: false, focus: false, mic: false, cam: false, pair: 0, tab: 'People' };
  const media = matchMedia('(prefers-reduced-motion: reduce)'); hooks.reduced = () => calm ?? media.matches;
  let mine = structuredClone(S.outfit); const pic = {}, snap = (n, o) => { pic[n] = S.portrait(o); if (!S.ready(o)) S.need(o).then(() => snap(n, o), () => {}); for (const i of document.querySelectorAll(`img[data-face=${n}]`)) i.src = pic[n]; }; for (const n of ['minh', 'linh', 'mai']) snap(n, C.outfits[n]); snap('an', mine);
  const face = (n, s = 40) => `<img class="face" data-face="${pic[n.toLowerCase()] ? n.toLowerCase() : 'an'}" src="${pic[n.toLowerCase()] ?? pic.an}" width="${s}" height="${s}" alt="">`, time = () => `${clock / 60 | 0}:${String(clock % 60).padStart(2, '0')}`, count = t => `${ROOMS[t].online} online · up to 6`;

  stage.insertAdjacentHTML('beforebegin', `
    <div class="hall-ui" id="top">
      <button type="button" class="chip brand" data-act="nav" aria-haspopup="dialog"><span class="mark">${icon('book-open')}</span><b>Nexus</b></button>
      <form class="search" role="search"><label class="sr" for="find">Find a table or friend</label>${icon('search')}<input id="find" type="search" placeholder="Find a table or friend" autocomplete="off" aria-controls="results" aria-expanded="false"><kbd>/</kbd><div id="results" class="card results" hidden></div></form>
      <div class="right">${btn('friends', 'Friends', { ic: 'users' })}<button type="button" class="portrait" data-act="avatar" aria-label="Your avatar" title="Your avatar">${face('an', 44)}</button></div>
      <div class="actions">${btn('quick', 'Quick study', { kind: 'default' })}${btn('plan', 'My study plan')}${btn('list', 'List view', { ic: 'list', cls: 'tolist' })}</div>
    </div>
    <div class="table-ui" id="room-head" hidden><div class="chip title"><h1 tabindex="-1"></h1><p data-bind="count"></p></div>
      <div class="chip timer" role="timer" aria-label="Focus time left"><strong data-bind="clock"></strong><span>Focus · Problem</span><i><b></b></i></div>${btn('2d', '2D', { cls: 'to2d', attrs: 'aria-label="Switch to the 2D room"' })}${btn('leave', 'Leave', { kind: 'destructive', cls: 'leave-top' })}</div>`);
  stage.tabIndex = 0; stage.setAttribute('role', 'application'); stage.setAttribute('aria-label', '3D reading hall. W A S D or arrow keys to walk, hold Shift to go faster, E to preview the nearest table, slash to search, Escape to stop, Tab to leave.');
  stage.insertAdjacentHTML('beforeend', `<div id="tag" class="tag" hidden><b></b><span></span>${btn('preview', 'Preview', { kind: 'soft' })}</div><div id="who" class="who" hidden></div>`);
  stage.insertAdjacentHTML('afterend', `
    <div class="hall-ui" id="bottom">
      <div class="chip place">${icon('map-pin')}<div><b>Reading Hall</b><p id="first">Others see an unnamed avatar when you walk. <button type="button" class="link" data-act="list">Use list instead</button></p></div></div>
      <div class="chip hints"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move</span><span><kbd>Shift</kbd> Faster</span><span><kbd>E</kbd> Preview</span><button type="button" class="btn ghost" data-act="recenter">Recenter</button></div>
      <div class="phonebar">${btn('view', 'View', { ic: 'compass' })}<div id="stick" role="img" aria-label="Walking stick. Drag to walk, all the way to go faster."><i></i></div>${btn('preview', 'Preview', { kind: 'soft', cls: 'pv' })}</div>
    </div>
    <aside class="table-ui call" id="call" aria-label="Study together" hidden></aside>
    <div class="table-ui bar" id="bar" role="toolbar" aria-label="Table controls" hidden></div>
    <main id="flat" class="flat" hidden></main>
    <section id="panel" class="card panel" role="dialog" aria-labelledby="ptitle" hidden></section>
    <div id="ask" class="ask" hidden></div><div id="toast" class="toast" role="status" aria-live="polite"></div>`);

  const say = (t, ms = 4000) => { const e = $('#toast'); e.textContent = t; e.dataset.on = 1; clearTimeout(say.t); if (ms) say.t = setTimeout(() => { delete e.dataset.on; }, ms); };
  const quiet = () => { delete $('#toast').dataset.on; };
  // ---------- modes
  function show(m, focus = true) {
    mode = m; app.dataset.view = m; const three = m === 'hall' || m === 'table'; $$('.hall-ui').forEach(e => { e.hidden = m !== 'hall'; }); $$('.table-ui').forEach(e => { e.hidden = m !== 'table'; }); stage.hidden = !three; $('#flat').hidden = three;
    app.dataset.call = m === 'table' && !room.fold && !room.focus ? 'open' : 'closed'; app.dataset.focus = room.focus ? 1 : 0; if ($('#unfold')) $('#unfold').hidden = true; if (m === 'table' || m === 'room2d') drawRoom(); if (m === 'list') drawList(); three && !q.has('hold') ? S.start() : S.stop(); if (three) S.halt();
    if (!focus) return; if (m === 'hall') stage.focus(); else if (m === 'table') $('#room-head h1').focus({ preventScroll: true }); else $('#flat h1').focus();
  }
  // ---------- panel: one at a time, focus goes in and comes back
  function open(name, from = document.activeElement) {
    if (panel && panel !== name) close(false); if (!opener) opener = from; panel = name; S.halt(); S.keys.clear(); hideResults(); const p = $('#panel'); p.innerHTML = PANELS[name](); p.dataset.name = name; p.hidden = false; app.dataset.panel = name; p.scrollTop = 0; $('#ptitle').focus({ preventScroll: true });
  }
  function close(back = true) {
    if (!panel) return; const was = panel; if (was === 'edit' && draft) { S.wear(mine); draft = null; pose('stand'); S.go('hall'); } panel = null; delete app.dataset.panel; $('#panel').hidden = true; const o = opener; if (back) { opener = null; (o?.isConnected && o.offsetParent ? o : mode === 'hall' ? stage : mode === 'table' ? $('#room-head h1') : $('#flat h1')).focus({ preventScroll: true }); }
  }
  const head = (t, sub = '') => `<header><div><h2 id="ptitle" tabindex="-1">${t}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${btn('close', 'Close', { kind: 'ghost' })}</header>`;
  const PANELS = {
    preview: () => { const t = selected, r = ROOMS[t]; return head(C.tables[t], `${r.subject} · Public`) + `<dl><div><dt>People</dt><dd>${count(t)}</dd></div><div><dt>Now</dt><dd>${r.phase}${r.left ? ' · ' + r.left : ''}</dd></div><div><dt>Host</dt><dd>${r.host}</dd></div><div><dt>Table visibility</dt><dd>Public</dd></div></dl><p>Your name is visible at the table. Mic and camera start off.</p><div class="stack">${btn('sit', 'Sit down', { kind: 'default', cls: 'lg' })}${btn('watch', 'Watch silently', { cls: 'lg' })}</div><p class="meta">If you watch, the host sees your name.</p>`; },
    friends: () => head('Friends') + `<label class="field"><span>Search my friends</span><input type="search" id="ff" placeholder="Name"></label><ul class="rows">${[['Minh', 'English Club', 1], ['Linh', 'English Club', 1], ['Bao', '', 0]].map(([n, t, a]) => `<li data-n="${n.toLowerCase()}">${pic[n.toLowerCase()] ? face(n) : `<span class="face letter">${n[0]}</span>`}<div><b>${n}</b>${t ? `<p>${t}</p>` : ''}</div>${a ? btn('goto', 'Preview', { kind: 'soft', attrs: `data-t="T1" aria-label="Preview ${t} with ${n}"` }) : btn('later', 'Profile', { attrs: `aria-label="Profile of ${n}"` })}</li>`).join('')}</ul><hr><label class="field"><span>My table visibility</span><select id="vis"><option>Public</option><option>Private</option></select></label><p id="visnote">Anyone in Nexus can find my public table.</p>${btn('later', 'Find study buddies')}`,
    plan: () => head('My study plan', 'Private. Only you can see this.') + `<ul class="checks">${['Read unit 4, pages 52 to 58', 'Write ten sentences with new words', 'Review flashcards'].map((t, i) => `<li><label><input type="checkbox" ${i ? '' : 'checked'}><span>${t}</span></label></li>`).join('')}</ul>`,
    nav: () => head('Nexus') + `<nav class="menu">${[['layout-dashboard', 'Dashboard'], ['door-open', 'Rooms'], ['user', 'Profile']].map(([i, t]) => btn('later', t, { kind: 'ghost', ic: i })).join('')}</nav><hr>${motion()}`,
    view: () => head('View') + `<div class="stack">${btn('left', 'Turn left', { ic: 'rotate-ccw' })}${btn('rightturn', 'Turn right', { ic: 'rotate-cw' })}${btn('recenter', 'Reset the view', { ic: 'compass' })}</div><hr>${motion()}`,
    avatar: () => head('Your avatar') + `<div class="me">${face('an', 96)}<p>People in rooms you join see this outfit. In the hall you walk without a name.</p></div>${btn('edit', 'Edit avatar', { kind: 'default', ic: 'pencil', cls: 'lg' })}`,
    chat: () => head('Chat') + `<ul class="msgs"><li>${face('Mai', 32)}<div><p class="meta">Mai · 14:02</p><p>Unit 4 today? I have the audio ready.</p></div></li><li>${face('Minh', 32)}<div><p class="meta">Minh · 14:03</p><p>Yes. Problem first, then we compare.</p></div></li></ul><p class="locked">${icon('message-circle')} Chat opens at the break.</p>`,
    more: () => head('More') + `<nav class="menu">${['People', 'Questions', 'Friends', 'Invite'].map(t => btn('later', t, { kind: 'ghost' })).join('')}</nav><hr>${motion()}`
  };
  const motion = () => `<label class="switch"><input type="checkbox" id="calm" ${hooks.reduced() ? 'checked' : ''}><span>Reduce motion</span></label><p class="meta">Views change at once and other people hold still.</p>`;
  // ---------- avatar editor, live on the avatar in the scene
  let chair = null;
  function pose(p) { chair?.removeFromParent(); chair = null; const me = S.me; if (p === 'sit') { chair = S.hall.chairMesh(); chair.position.copy(me.root.position); chair.rotation.y = me.root.rotation.y; S.scene.add(chair); me.wear({ ...draft, acc: draft.acc.filter(a => a !== 'Backpack') }, ['Prop_Book']); me.play('SitRead', { fade: 0 }); } else { if (draft) me.wear(draft, []); else me.hold([]); if (/^Sit/.test(me.clip)) me.play('Stand', { fade: 0 }); } }
  const nameOf = (k, v) => k === 'skin' ? `Tone ${v}` : NAME[v] ?? v, now = k => draft[k] ?? { body: 'Regular', hairColor: 'hair_black', face: 'A' }[k];
  const choice = (k, v, on, { type = 'radio', off = false, dot = HEX[v] && k !== 'acc', name = nameOf(k, v) } = {}) => `<label class="${dot ? 'swatch' : 'opt'}" ${dot ? `title="${name}"` : ''}><input type="${type}" name="${k}" value="${v}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}><span ${dot ? `style="--c:${HEX[v]}"` : ''}>${dot ? `<span class="sr">${name}</span>` : name}</span></label>`;
  const group = (legend, body, id = '') => `<fieldset ${id ? `data-g="${id}"` : ''}><legend>${legend}</legend>${body}</fieldset>`, chosen = (k, v) => HEX[v] ? ` <span class="is">${nameOf(k, v)}</span>` : '';
  const opts = k => group(LABEL[k] + chosen(k, now(k)), `<div class="opts">${OPTIONS[k].map(v => choice(k, v, now(k) === v)).join('')}</div>`, k);
  const card = (k, v, on, src, name) => `<label class="pick"><input type="radio" name="${k}" value="${v}" ${on ? 'checked' : ''}><span><img src="${src}" width="104" height="${k === 'set' ? 120 : 104}" alt="" loading="lazy">${name}</span></label>`;
  let tab = 'skins', own = '', good = null, turn = 0;
  const tones = (k, none) => ['Natural', 'Bold'].map((g, i) => `${none && !i ? `<div class="opts">${choice(k, '', !draft[k], { name: 'None' })}</div>` : ''}<div class="opts" role="group" aria-label="${g} colours">${OPTIONS.hairColor.filter(v => WARD.hairColor[v][3] === g).map(v => choice(k, v, (k === 'tips' ? draft.tips : now(k)) === v)).join('')}</div>`).join('');
  const TAB = {
    skins: () => { const J = WARD.sets[draft.set]; return group('Full outfits', `<div class="picks">${card('set', '', !J, own, 'My clothes')}${Object.entries(WARD.sets).map(([k, v]) => card('set', k, draft.set === k, `thumbs/skin_${k}_${draft.set === k ? draft.way ?? 0 : 0}.webp`, v.name)).join('')}</div>`)
      + (J ? `<div class="more"><p><b>${J.name}</b> ${J.note}.${J.why ? ' ' + J.why : ''}</p>${J.cuts ? group('Style', `<div class="opts">${J.cuts.map(([n], i) => choice('cut', i, (draft.cut ?? 0) === i, { dot: false, name: n })).join('')}</div>`) : ''}${group('Colour', `<div class="opts">${J.ways.map(([n, , hex], i) => choice('way', i, (draft.way ?? 0) === i, { dot: false, name: `<i style="--c:#${hex}"></i>${n}` })).join('')}</div>`)}</div>` : ''); },
    clothes: () => { const J = WARD.sets[draft.set]; return (J ? `<p class="note">You are wearing ${J.name}. Pick a top or bottoms to go back to your own clothes.</p>` : '') + ['top', 'topColor', 'bottom', 'bottomColor'].map(opts).join('') + group('Extras', `<div class="opts">${OPTIONS.acc.map(v => choice('acc', v, draft.acc.includes(v) && !J?.off.includes(v), { type: 'checkbox', off: J?.off.includes(v) })).join('')}</div>${J?.why ? `<p class="note">${J.why}</p>` : ''}`); },
    hair: () => group('Hairstyle', `<div class="picks">${OPTIONS.hair.map(v => card('hair', v, draft.hair === v, `thumbs/hair_${v}.webp`, WARD.hair[v])).join('')}</div>`) + group('Hair colour' + chosen('hairColor', now('hairColor')), tones('hairColor')) + group('Dyed tips' + (draft.tips ? chosen('tips', draft.tips) : ''), tones('tips', true)),
    body: () => ['skin', 'face', 'body'].map(opts).join('')
  };
  PANELS.edit = () => head('Edit avatar', 'People in rooms you join see this outfit.') + `<div class="edit"><fieldset><legend>Preview</legend><div class="opts"><label class="opt"><input type="radio" name="pose" value="stand" checked><span>Standing</span></label><label class="opt"><input type="radio" name="pose" value="sit"><span>Sitting</span></label></div></fieldset><div class="tabs"><div class="seg" role="group" aria-label="What to change">${Object.entries(TABS).map(([k, n]) => `<button type="button" data-act="edittab" data-s="${k}" aria-pressed="${k === tab}">${n}</button>`).join('')}</div></div><div id="edittab" class="edit">${TAB[tab]()}</div></div><footer>${btn('save', 'Save', { kind: 'default', cls: 'lg' })}${btn('cancel', 'Cancel', { cls: 'lg' })}</footer>`;
  function repaint() { // draws the tab again and keeps focus and scroll where they were
    const f = document.activeElement, key = f?.closest?.('#edittab') && f.name ? `#edittab [name=${f.name}][value="${f.value}"]` : null, p = $('#panel'), y = p.scrollTop; $('#edittab').innerHTML = TAB[tab](); for (const b of $$('[data-act=edittab]')) b.setAttribute('aria-pressed', b.dataset.s === tab); p.scrollTop = y; if (key) $(key)?.focus({ preventScroll: true });
  }
  const sitting = () => $('[name=pose]:checked')?.value === 'sit', shownDraft = () => sitting() ? { ...draft, acc: draft.acc.filter(a => a !== 'Backpack') } : draft;
  async function tryOn() { // the last outfit stays on until the new files are here; if they never come, it stays for good
    const mineTurn = ++turn; clearTimeout(tryOn.slow); tryOn.slow = setTimeout(() => say('Getting that look ready.', 0), 400); const ok = await S.wear(shownDraft()); if (mineTurn !== turn) return ok; clearTimeout(tryOn.slow); if (/^(Getting that|That) look/.test($('#toast').textContent)) quiet(); if (!draft) return ok;
    if (ok) good = structuredClone(draft); else { draft = structuredClone(good); S.wear(shownDraft()); repaint(); say('That look could not be loaded, so you kept the last one. Check your connection and try again.', 7000); } return ok;
  }
  function change(k, v) {
    if (k === 'acc') draft.acc = [...$$('[name=acc]:checked').map(x => x.value), ...draft.acc.filter(a => WARD.sets[draft.set]?.off.includes(a))]; else if (k === 'set') { draft.set = v || undefined; draft.way = draft.cut = 0; } else if (k === 'tips') draft.tips = v || undefined; else draft[k] = ['skin', 'way', 'cut'].includes(k) ? +v : v;
    if (/^(top|bottom)/.test(k)) draft.set = undefined; repaint(); if (k === 'set' && v) $('.more').scrollIntoView({ block: 'nearest' }); return tryOn();
  }
  function edit() { draft = structuredClone(mine); draft.acc ??= []; good = structuredClone(draft); own = S.portrait({ ...draft, set: undefined }, FULL); const o = opener; open('edit'); opener = o; S.go('face'); }
  // ---------- search
  function hideResults() { $('#results').hidden = true; $('#find').setAttribute('aria-expanded', 'false'); }
  function results(v) {
    const n = v.trim().toLowerCase(), box = $('#results'); if (!n) return hideResults(); const T = Object.entries(C.tables).filter(([t, x]) => (x + ROOMS[t].subject).toLowerCase().includes(n)), F = ['Minh', 'Linh'].filter(x => x.toLowerCase().includes(n));
    box.innerHTML = `<h3>Tables</h3>${T.length ? T.map(([t, x]) => `<button type="button" class="hit" data-act="goto" data-t="${t}"><b>${x}</b><span>${count(t)}</span></button>`).join('') : `<p>No matching tables. <button type="button" class="link" data-act="clear">Clear search</button></p>`}${F.length ? `<h3>Friends</h3>${F.map(x => `<button type="button" class="hit" data-act="goto" data-t="T1" data-p="${x}"><b>${x}</b><span>English Club</span></button>`).join('')}` : ''}`;
    box.hidden = false; $('#find').setAttribute('aria-expanded', 'true');
  }
  // ---------- 2D
  function drawList() {
    const subs = ['All', 'Languages', 'Any subject'], L = Object.entries(C.tables).filter(([t, n]) => (subject === 'All' || ROOMS[t].subject === subject) && n.toLowerCase().includes(filter.toLowerCase()));
    const f = $('#flat'), had = document.activeElement?.id === 'lf'; f.innerHTML = `<div class="page"><header class="phead"><div><h1 tabindex="-1">Explore</h1><p>The same tables as the 3D hall, as a list.</p></div>${btn('3d', '3D hall', { ic: 'box' })}</header><div class="tools"><label class="field"><span>Find a table</span><input id="lf" type="search" value="${filter.replace(/"/g, '&quot;')}" placeholder="Name"></label><div class="seg" role="group" aria-label="Subject">${subs.map(s => `<button type="button" data-act="subject" data-s="${s}" aria-pressed="${s === subject}">${s}</button>`).join('')}</div>${btn('quick', 'Quick study', { kind: 'default' })}</div><section class="card list">${L.length ? `<ul class="rows">${L.map(([t, n]) => `<li><div><b>${n}</b><p>${ROOMS[t].subject} · ${count(t)} · ${ROOMS[t].phase === 'Focus' ? 'Focusing' : ROOMS[t].phase}</p></div>${btn('goto', 'Preview', { kind: 'soft', attrs: `data-t="${t}" aria-label="Preview ${n}"` })}</li>`).join('')}</ul>` : `<p class="empty">No matching tables. ${btn('clearlist', 'Clear filters')}</p>`}</section></div>`; if (had) { const i = $('#lf'); i.focus(); i.setSelectionRange(filter.length, filter.length); }
  }
  const mates = () => room.t === 'T1' ? ['Minh', 'Linh', 'Mai'] : ROOMS[room.t].people, online = () => ROOMS[room.t].online + 1;
  function drawRoom() {
    $('#room-head h1').textContent = C.tables[room.t]; $('#room-head [data-bind=count]').innerHTML = `${online()} online · up to 6<span class="pw"> · 1 watching</span>`; tick(0);
    const tools = [btn('focus', room.focus ? 'Exit focus' : 'Deep focus', { kind: 'soft', ic: 'moon', cls: 'df' }), btn('mic', room.mic ? 'Mic on' : 'Mic off', { ic: room.mic ? 'mic' : 'mic-off', cls: 'tool' }), btn('cam', room.cam ? 'Cam on' : 'Cam off', { ic: room.cam ? 'video' : 'video-off', cls: 'tool' }), btn('plan', 'Plan', { ic: 'square-pen', cls: 'tool' }), btn('chat', 'Chat', { ic: 'message-circle', cls: 'tool' }), btn('more', 'More', { ic: 'ellipsis', cls: 'tool' }), btn('leave', 'Leave', { kind: 'destructive', cls: 'lv' })];
    if (room.focus) tools.splice(1, 2), tools.splice(2, 1); $('#bar').innerHTML = tools.join(''); $('#bar').dataset.focus = room.focus ? 1 : 0;
    const all = [...mates(), 'You'], n = all.length; $('#call').innerHTML = `<header><h2>Study together</h2>${iconBtn('fold', 'Fold the video column', 'panel-right-close')}</header>${room.call ? `<div class="incall"><p>${n} in call</p>${btn('endcall', 'Leave call', { ic: 'phone-off' })}</div>` : `<div class="incall"><p>${n - 1} in call</p>${btn('join', 'Join video', { kind: 'default', ic: 'video' })}</div>`}<ul class="tiles">${all.map((x, i) => `<li data-hide="${n > 2 && (i < room.pair * 2 || i >= room.pair * 2 + 2) ? 1 : 0}"><img src="${pic[x === 'You' ? 'an' : x.toLowerCase()]}" alt=""><div><b>${x}</b><span>${icon(x === 'You' && room.mic ? 'mic' : 'mic-off', 16)} ${x === 'You' && room.mic ? 'Mic on' : 'Mic off'}</span></div></li>`).join('')}</ul><div class="under">${n > 2 ? btn('pair', 'More people') : ''}${btn('focus', 'Deep focus', { kind: 'soft', ic: 'moon' })}</div>`;
    let un = $('#unfold'); if (!un) { stage.insertAdjacentHTML('beforeend', btn('fold', 'Study together', { ic: 'users', cls: 'unfold', attrs: 'id="unfold"' })); un = $('#unfold'); } un.hidden = !(mode === 'table' && room.fold && !room.focus);
    if (mode === 'room2d') $('#flat').innerHTML = `<div class="page"><header class="phead"><div><h1 tabindex="-1">${C.tables[room.t]}</h1><p>${online()} online · Focus <span data-bind="clock">${time()}</span></p></div><div class="row">${btn('3dtable', '3D table', { ic: 'box' })}${btn('leave', 'Leave', { kind: 'destructive' })}</div></header><div class="seg" role="group" aria-label="Room section">${['People', 'Video', 'Chat', 'Questions'].map(s => `<button type="button" data-act="tab" data-s="${s}" aria-pressed="${s === room.tab}">${s}</button>`).join('')}</div><section class="card list">${room.tab === 'People' ? `<ul class="rows">${all.map(x => `<li>${face(x)}<div><b>${x}</b><p>Mic ${x === 'You' && room.mic ? 'on' : 'off'}</p></div>${x === 'You' ? btn('plan', 'My study plan') : btn('later', 'Actions', { attrs: `aria-label="Actions for ${x}"` })}</li>`).join('')}</ul>` : `<p class="empty">${{ Video: 'No one is sharing a camera right now.', Chat: 'Chat opens at the break.', Questions: 'No questions yet.' }[room.tab]}</p>`}</section><div class="row">${btn('mic', room.mic ? 'Mic on' : 'Mic off', { ic: room.mic ? 'mic' : 'mic-off' })}${btn('cam', room.cam ? 'Cam on' : 'Cam off', { ic: room.cam ? 'video' : 'video-off' })}${btn('focus', room.focus ? 'Exit focus' : 'Deep focus', { kind: 'soft', ic: 'moon' })}</div></div>`;
  }
  const refresh = () => { const id = document.activeElement?.dataset?.act; show(mode, false); if (id) $$(`[data-act="${id}"]`).find(e => e.offsetParent)?.focus(); };
  function tick(d = 1) { clock = Math.max(0, clock - d); $$('[data-bind=clock]').forEach(e => { e.textContent = time(); }); const b = $('.timer i b'); if (b) b.style.width = `${100 - clock / 15}%`; }
  if (!still) setInterval(tick, 1000);
  // ---------- actions
  async function sit() {
    const t = selected; close(false); opener = null; stage.focus(); joining = true; app.dataset.joining = 1; say(`Joining ${C.tables[t]}…`, 0); if (mode === 'list') { show('hall', false); } const ok = await S.sit(t); joining = false; delete app.dataset.joining;
    if (!ok) { quiet(); return; } room = { ...room, t, call: false, fold: false, focus: false, mic: false, cam: false, pair: 0 }; selected = person = null; show('table'); say(`You are at ${C.tables[t]}. Mic and camera are off.`);
  }
  async function leave() { close(false); opener = null; room.focus = false; $('#toast') && quiet(); if (S.seat) { show('hall'); say(`You left ${C.tables[room.t]}.`); await S.leave(); } else show('hall'); }
  function ask(text, yes, act) { const from = document.activeElement, a = $('#ask'); a.innerHTML = `<div class="card" role="alertdialog" aria-modal="true" aria-labelledby="askt"><h2 id="askt">${text}</h2><p>You stay at the table and the timer keeps running.</p><div class="row">${btn('askyes', yes, { kind: 'default' })}${btn('askno', 'Not now')}</div></div>`; a.hidden = false; $('button', a).focus(); ask.done = ok => { a.hidden = true; ask.done = null; from?.isConnected && from.focus(); if (ok) act(); }; }
  const deep = () => { room.focus = true; room.call = room.mic = room.cam = false; close(false); refresh(); say('Deep focus is on. Mic and camera are off.'); };
  const ACT = {
    nav: () => open('nav'), friends: () => open('friends'), avatar: () => open('avatar'), edit, plan: () => open('plan'), chat: () => open('chat'), more: () => open('more'), view: () => open('view'), close: () => close(), cancel: () => { const d = draft; draft = null; if (d) { pose('stand'); S.wear(mine); } close(); S.go('hall'); },
    save: async () => { if (!S.ready(draft) && !await tryOn()) return; if (!draft) return; mine = structuredClone(draft); pose('stand'); S.me.play('Stand', { fade: 0 }); S.wear(mine); draft = null; snap('an', mine); close(); S.go('hall'); say('Avatar saved.'); },
    edittab: b => { tab = b.dataset.s; repaint(); $('#panel').scrollTop = Math.min($('#panel').scrollTop, $('.tabs').offsetTop); },
    quick: () => { selected = 'T8'; person = null; open('preview'); }, list: () => { close(false); opener = null; show('list'); }, '3d': () => { close(false); opener = null; show('hall'); }, '2d': () => { close(false); show('room2d'); }, '3dtable': () => { close(false); show('table'); },
    preview: () => { if (selected) open('preview'); }, goto: e => { const o = opener; selected = e.dataset.t; person = e.dataset.p ?? null; if (panel) { close(false); opener = o; } $('#find').value = ''; open('preview', $('#find')); }, sit, watch: () => { close(); say('The host can see your name. You can hear audio and see cameras only. Watching is not part of this preview.', 7000); }, later: () => say('This is not part of the preview.'),
    recenter: () => { S.recenter(); if (panel) close(); else stage.focus(); }, left: () => S.turn(.5), rightturn: () => S.turn(-.5), clear: () => { $('#find').value = ''; hideResults(); $('#find').focus(); }, clearlist: () => { filter = ''; subject = 'All'; drawList(); $('#lf').focus(); }, subject: e => { subject = e.dataset.s; drawList(); $(`[data-s="${subject}"]`).focus(); }, tab: e => { room.tab = e.dataset.s; drawRoom(); $(`#flat [data-s="${room.tab}"]`).focus(); },
    leave, fold: () => { room.fold = !room.fold; show('table', false); (room.fold ? $('#unfold') : $('#call [data-act=fold]')).focus(); }, join: () => { room.call = true; refresh(); say('You joined the call. Mic and camera are off.'); }, endcall: () => { room.call = room.mic = room.cam = false; refresh(); }, mic: () => { room.mic = !room.mic; if (room.mic) room.call = true; refresh(); }, cam: () => { room.cam = !room.cam; if (room.cam) room.call = true; refresh(); }, pair: () => { room.pair = room.pair ? 0 : 1; refresh(); },
    focus: () => room.focus ? (room.focus = false, refresh()) : room.call ? ask('Leave the call and focus?', 'Leave call and focus', deep) : deep(), askyes: () => ask.done(true), askno: () => ask.done(false)
  };
  app.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) { e.preventDefault(); ACT[b.dataset.act]?.(b); } else if (!e.target.closest('.search')) hideResults(); });
  app.addEventListener('change', e => { const t = e.target; if (t.id === 'calm') { calm = t.checked; return; } if (t.id === 'vis') { $('#visnote').textContent = t.value === 'Public' ? 'Anyone in Nexus can find my public table.' : 'Only people at my table can see where I am.'; return; } if (panel !== 'edit') return; if (t.name === 'pose') return pose(t.value); change(t.name, t.value); });
  app.addEventListener('input', e => { if (e.target.id === 'find') results(e.target.value); if (e.target.id === 'lf') { filter = e.target.value; drawList(); } if (e.target.id === 'ff') $$('#panel [data-n]').forEach(l => { l.hidden = !l.dataset.n.includes(e.target.value.toLowerCase()); }); });
  $('.search').addEventListener('submit', e => { e.preventDefault(); $('#results .hit')?.click(); });
  // ---------- keyboard
  const KEY = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' }, typing = e => /INPUT|SELECT|TEXTAREA/.test(e.target.tagName);
  const shift = e => { S.keys[e.shiftKey && S.keys.size ? 'add' : 'delete']('fast'); }; // read from every key event, so a missed release cannot leave it on
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (ask.done) return ask.done(false); if (!$('#results').hidden) return ACT.clear(); if (panel) return panel === 'edit' ? ACT.cancel() : close(); S.halt(); S.keys.clear(); return; }
    if (ask.done && e.key === 'Tab') { const b = $$('#ask button'), i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); return; } if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || mode !== 'hall') return;
    if (e.key === '/') { e.preventDefault(); $('#find').focus(); return; } if (document.activeElement.closest('input, textarea, select, #panel, #ask, #results')) return; const k = KEY[e.code]; if (k) { e.preventDefault(); S.keys.add(k); } shift(e); if (!k && e.code === 'KeyE' && selected && !joining) { e.preventDefault(); open('preview', stage); }
  });
  addEventListener('keyup', e => { const k = KEY[e.code]; if (k) S.keys.delete(k); shift(e); }); addEventListener('blur', () => S.keys.clear()); stage.addEventListener('blur', () => S.keys.clear());
  // ---------- pointer: tap walks or picks, drag turns
  let down = null; const cv = $('#c');
  cv.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, last: e.clientX, drag: false }; cv.setPointerCapture(e.pointerId); if (mode === 'hall') stage.focus({ preventScroll: true }); });
  cv.addEventListener('pointermove', e => { if (mode !== 'hall') return; if (!down) { if (e.pointerType === 'mouse') { const h = S.pick(e.clientX, e.clientY); cv.style.cursor = h && !h.floor ? 'pointer' : 'default'; } return; } if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) down.drag = true; if (down.drag && panel !== 'edit') { S.turn((e.clientX - down.last) * .005); down.last = e.clientX; } });
  cv.addEventListener('pointercancel', () => { down = null; });
  cv.addEventListener('pointerup', e => { const d = down; down = null; if (!d || d.drag || mode !== 'hall' || joining || panel === 'edit' || S.busy) return; const h = S.pick(e.clientX, e.clientY); if (!h) return; if (h.floor) { if (panel) close(false), opener = null; S.walkTo(...h.floor); S.mark(...h.floor); return; } selected = h.table; person = h.person ?? null; if (h.person) return; open('preview', stage); });
  const st = $('#stick'), knob = $('i', st), R = 36; const move = e => { const r = st.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, l = Math.hypot(x, y), k = Math.min(1, R / (l || 1)); knob.style.transform = `translate(${x * k}px,${y * k}px)`; S.stick[0] = x * k / R; S.stick[1] = -y * k / R; }, up = () => { S.stick[0] = S.stick[1] = 0; knob.style.transform = ''; st.on = false; };
  st.addEventListener('pointerdown', e => { st.on = true; st.setPointerCapture(e.pointerId); if (panel) close(false); move(e); }); st.addEventListener('pointermove', e => { if (st.on) move(e); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) st.addEventListener(n, up);
  // ---------- labels that follow the scene
  const tag = $('#tag'), who = $('#who'), V = S.THREE.Vector3; let near = null;
  function follow() {
    if (mode !== 'hall') { tag.hidden = who.hidden = true; return; } const n = S.nearest(); if (n && n !== near && (S.moving || !selected)) { selected = n; person = null; } near = n; const t = panel === 'edit' || joining || S.busy || S.view.mode !== 'hall' ? null : selected;
    if (t && !panel) { const [x, y] = S.P.tables[t], p = S.project(new V(x, 1.62, -y)), w = stage.clientWidth, phone = w < 600; tag.hidden = !p.on; if (p.on) { if (tag.dataset.t !== t) { tag.dataset.t = t; $('b', tag).textContent = C.tables[t]; $('span', tag).textContent = count(t); } const hw = tag.offsetWidth / 2; tag.style.transform = `translate(${Math.round(Math.min(w - hw - 12, Math.max(hw + 12, p.x)) - hw)}px,${Math.round(Math.max(phone ? 176 : 136, p.y - tag.offsetHeight - 12))}px)`; } } else tag.hidden = true;
    const a = person && S.people.find(x => x.info.name === person); if (a && t) { const p = S.project(a.root.position.clone().add(new V(0, 1.50, 0))); who.hidden = !p.on; who.textContent = person; who.style.transform = `translate(${Math.round(p.x - who.offsetWidth / 2)}px,${Math.round(p.y - who.offsetHeight - 6)}px)`; } else who.hidden = true; $('.pv').disabled = !selected;
  }
  hooks.on = n => { if (n === 'frame') follow(); if (n === 'move') { $('#first').hidden = true; } };
  window.ui = { show, open, close, act: ACT, set: o => { if (o.selected !== undefined) selected = o.selected; if (o.person !== undefined) person = o.person; Object.assign(room, o.room ?? {}); show(mode, false); }, get state() { return { mode, selected, person, panel, room, joining, clock, mine, draft }; } };
  const v = q.get('view'); if (v === 'table') { room.call = true; show('table', false); } else show(v === 'list' || (!v && hooks.reduced()) ? 'list' : 'hall', false);
}
