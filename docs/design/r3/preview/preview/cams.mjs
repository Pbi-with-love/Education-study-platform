// node cams.mjs out.png "query" w h '[[eye,look,fov],...]' : several cameras from one page load, side by side
import { chromium } from 'playwright'; import { server } from './serve.mjs'; import { writeFile } from 'node:fs/promises';
const [out, query = '', w = 1136, h = 900, cams = '[]', pre = ''] = process.argv.slice(2);
await new Promise(r => server.listen(0, '127.0.0.1', r)); const br = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const p = await br.newPage({ viewport: { width: +w, height: +h } }); p.on('pageerror', e => console.log('[error]', e.message.slice(0, 500))); await p.goto(`http://127.0.0.1:${server.address().port}/preview/?${query}`); await p.waitForSelector('body[data-dressed]', { timeout: 60000 });
  if (pre) await p.evaluate(pre); const list = JSON.parse(cams), shots = [];
  for (const [e, l, f] of list) { await p.evaluate(([e, l, f]) => { const S = nexus, v = { pos: new S.THREE.Vector3(e[0], e[2], -e[1]), look: new S.THREE.Vector3(l[0], l[2], -l[1]), fov: f }; S.stop(); S.camera.position.copy(v.pos); S.camera.fov = f; S.camera.lookAt(v.look); S.camera.updateProjectionMatrix(); S.hall.cull(S.camera, S.detail); S.draw(); }, [e, l, f]); shots.push((await p.screenshot()).toString('base64')); }
  const n = Math.min(3, shots.length), q = await br.newPage({ viewport: { width: Math.min(1800, n * 700), height: 100 } }); await q.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${n},1fr);gap:4px">${shots.map(s => `<img style="width:100%" src="data:image/png;base64,${s}">`).join('')}`); await q.waitForTimeout(200); await writeFile(out, await q.screenshot({ fullPage: true }));
} finally { await br.close(); server.close(); }
